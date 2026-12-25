import { and, desc, eq, max, notInArray } from "drizzle-orm";
import { z } from "zod";
import { suggestedNewWords, type ChatEvent, type ChatTurn, type TurnState } from "shared";
import { db, transaction } from "../../db.js";
import { chats, chatTurns, lessonProgress, lessons } from "../../schema.js";
import { AppError } from "../../middleware/errorHandler.js";
import { readChatPicture, saveChatPicture } from "../uploads.js";
import { correct, saveCorrection } from "./assist.js";
import { getChat, getTurn, getTitle, getTurns, titleFor, toTurn, type ChatRow, type TurnRow } from "./chat.service.js";
import { findWords, getVocabulary, wordsKnownFromReviews } from "./level.js";
import { tooManyNewWords } from "./new-words.js";
import { conversationInstructions, messageText } from "./prompts.js";
import { ChatFailure, getProvider, type ChatTool, type PastTurn, type Picture } from "./provider.js";

/**
 * An answer that Claude is giving. It goes on when the browser disconnects, for
 * example because a phone was locked, and the browser can join it again.
 */
class Answer {
  reply = "";
  readonly #stop = new AbortController();
  readonly #listeners = new Set<(event: ChatEvent) => void>();
  /** Settles when there is nothing more to send. Never fails. */
  ended: Promise<void> = Promise.resolve();

  constructor(
    readonly chatId: string,
    readonly turnId: string,
  ) {}

  get signal() {
    return this.#stop.signal;
  }

  stop() {
    this.#stop.abort(new Error("Stopped"));
  }

  /** Wait for `promise`, or throw as soon as the answer is stopped */
  async unlessStopped(promise: Promise<unknown>): Promise<void> {
    await new Promise<unknown>((resolve, reject) => {
      this.signal.addEventListener("abort", () => reject(this.signal.reason), { once: true });
      if (this.signal.aborted) reject(this.signal.reason);
      promise.then(resolve, reject);
    });
  }

  send(event: ChatEvent) {
    for (const listener of this.#listeners) listener(event);
  }

  /** Get what happens from now on. Returns a function to stop that. */
  listen(listener: (event: ChatEvent) => void): () => void {
    listener({
      type: "start",
      title: getTitle(this.chatId),
      turn: { ...toTurn(getTurn(this.chatId, this.turnId)), reply: this.reply },
    });
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}

const answers = new Map<string, Answer>();
/** One conversation at a time, of all users, so answers wait for each other */
let queue: Promise<unknown> = Promise.resolve();

/** After a restart, nobody is answering these anymore */
export function failInterruptedTurns(): void {
  db.update(chatTurns)
    .set({
      state: "failed",
      error: new ChatFailure(
        "INTERRUPTED",
        "Flute was restarted while Claude was answering.",
      ).toJSON(),
    })
    .where(eq(chatTurns.state, "running"))
    .run();
}

export interface NewTurn {
  id: string;
  text: string;
  picture?: Picture;
}

const EXTENSIONS: Record<Picture["type"], string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Add a message and have Claude answer it. The same message sent again gets the
 * same answer, or a new try if there isn't one. Returns the turn when it's over
 * already.
 */
export function startTurn(userId: string, chatId: string, turn: NewTurn): Answer | ChatTurn {
  const over = transaction((): TurnRow | null => {
    const chat = getChat(userId, chatId);
    const turns = getTurns(chatId);
    const existing = turns.find((t) => t.id === turn.id);
    const last = turns.at(-1);
    if (existing?.state === "running") return null;
    if (existing?.reply || (existing && existing !== last)) return existing;
    if (last?.state === "running") throw new AppError("Claude is still answering.", 409);

    if (existing) {
      db.update(chatTurns)
        .set({ state: "running", error: null })
        .where(and(eq(chatTurns.chatId, chatId), eq(chatTurns.id, turn.id)))
        .run();
    } else {
      // Claude can start a conversation, but not answer nothing
      if (!turn.text && !turn.picture && last) throw new AppError("Write a message first.", 400);
      const image = turn.picture ? `${turn.id}.${EXTENSIONS[turn.picture.type]}` : null;
      if (image) saveChatPicture(chatId, image, turn.picture!.data);
      const position = db
        .select({ last: max(chatTurns.position) })
        .from(chatTurns)
        .where(eq(chatTurns.chatId, chatId))
        .get()!.last;
      db.insert(chatTurns)
        .values({
          chatId,
          id: turn.id,
          position: (position ?? -1) + 1,
          text: turn.text,
          image,
          state: "running",
        })
        .run();
    }
    db.update(chats)
      .set({ title: titleFor(chat, turn.text), finishedAt: null })
      .where(eq(chats.id, chatId))
      .run();
    return null;
  });
  if (over) return toTurn(over);

  const running = answers.get(chatId);
  if (running) return running;
  const answer = new Answer(chatId, turn.id);
  answers.set(chatId, answer);
  answer.ended = run(userId, answer).finally(() => {
    if (answers.get(chatId) === answer) answers.delete(chatId);
  });
  return answer;
}

/** The answer that's being given in a chat. Not once the reply is complete. */
export function findAnswer(chatId: string, turnId?: string): Answer | undefined {
  const answer = answers.get(chatId);
  return turnId === undefined || answer?.turnId === turnId ? answer : undefined;
}

/** Stop what Claude is doing in a chat, and forget it */
export async function leaveChat(userId: string, chatId: string): Promise<void> {
  const answer = answers.get(chatId);
  answer?.stop();
  getProvider(userId).close(chatId);
  await answer?.ended;
}

async function run(userId: string, answer: Answer): Promise<void> {
  const chat = getChat(userId, answer.chatId);
  const turns = getTurns(chat.id);
  const turn = turns.at(-1)!;
  const earlier = turns.slice(0, -1);

  const { practise, level, model } = chat.settings;
  const correcting = checkAlongside(chat, turn, earlier.at(-1)?.reply ?? "", answer);

  const before = queue;
  let release = () => {};
  queue = Promise.all([before, new Promise<void>((resolve) => (release = resolve))]);
  const finish = (state: TurnState, reply: string, failure?: ChatFailure) => {
    db.update(chatTurns)
      .set({ state, reply, error: failure?.toJSON() ?? null })
      .where(and(eq(chatTurns.chatId, chat.id), eq(chatTurns.id, turn.id)))
      .run();
    // The next message can be sent, even if this one is still being checked
    answers.delete(chat.id);
  };
  try {
    await answer.unlessStopped(before);
    const reply = await getProvider(userId).reply(
      {
        chatId: chat.id,
        turnId: turn.id,
        previousTurnId: earlier.at(-1)?.id ?? null,
        // What the instructions depend on, apart from random words
        key: JSON.stringify([practise, level, model, chat.words]),
        model: chat.settings.model,
        text: messageText(chat.kind, turn.text, turn.image !== null, chat.settings.level, tooHard(chat, earlier)),
        picture: findPicture(turn),
        context: () => contextOf(chat, earlier),
      },
      (text) => {
        answer.reply += text;
        answer.send({ type: "delta", text });
      },
      answer.signal,
    );
    finish("done", reply.trim());
  } catch (err) {
    if (answer.signal.aborted) finish("stopped", answer.reply.trim());
    else finish("failed", "", ChatFailure.from(err));
  } finally {
    release();
  }

  const usage = getProvider(userId).usage();
  if (usage) answer.send({ type: "usage", usage });
  // Not if the chat was deleted
  const saved = getTurns(chat.id).find((t) => t.id === turn.id);
  if (saved) answer.send({ type: "done", turn: toTurn(saved) });
  await correcting;
}

/** Check the user's message while Claude answers it */
async function checkAlongside(chat: ChatRow, turn: TurnRow, previous: string, answer: Answer) {
  if (chat.settings.corrections !== "always" || !turn.text || turn.correction) return;
  try {
    const correction = await correct(chat, turn.text, previous);
    saveCorrection(turn, correction);
    answer.send({ type: "correction", correction });
  } catch (err) {
    // The reply is what matters. The user can still ask to have it checked.
    console.error("[CHAT] Couldn't check a message:", (err as Error).message);
  }
}

const LATEST = 3;
const EARLIER = 500;

/** What Claude wrote to the user in this language before, in all chats */
const getEarlierReplies = (chat: ChatRow, except: string[]) =>
  db
    .select({ reply: chatTurns.reply })
    .from(chatTurns)
    .innerJoin(chats, eq(chats.id, chatTurns.chatId))
    .where(
      and(
        eq(chats.userId, chat.userId),
        eq(chats.languageId, chat.languageId),
        notInArray(chatTurns.id, except),
      ),
    )
    .orderBy(desc(chatTurns.createdAt))
    .limit(EARLIER)
    .all()
    .map((t) => t.reply);

function tooHard(chat: ChatRow, turns: TurnRow[]): string[] | null {
  const latest = turns.filter((t) => t.reply).slice(-LATEST);
  if (latest.length < LATEST) return null;
  const { level, newWords } = chat.settings;
  return tooManyNewWords({
    replies: latest.map((t) => t.reply),
    earlier: getEarlierReplies(chat, latest.map((t) => t.id)),
    written: turns.map((t) => t.text),
    vocabulary: getVocabulary(chat.userId, chat.languageId),
    language: chat.language.code,
    limit: newWords ?? suggestedNewWords(level),
  });
}

function findPicture(turn: TurnRow): Picture | undefined {
  const data = turn.image && readChatPicture(turn.chatId, turn.image);
  if (!turn.image || !data) return undefined;
  const type = (Object.keys(EXTENSIONS) as Picture["type"][]).find((type) =>
    turn.image!.endsWith(`.${EXTENSIONS[type]}`),
  );
  return type && { data, type };
}

/** How much of a conversation Claude gets when it has to read it again */
const HISTORY = { turns: 40, characters: 24_000, pictures: 2 };

export function recentTurns(turns: TurnRow[]): PastTurn[] {
  let characters = 0;
  let pictures = 0;
  const recent: PastTurn[] = [];
  for (const turn of [...turns].reverse()) {
    characters += turn.text.length + turn.reply.length;
    if (recent.length >= HISTORY.turns || characters > HISTORY.characters) break;
    const picture = pictures < HISTORY.pictures ? findPicture(turn) : undefined;
    if (picture) pictures++;
    recent.unshift({
      text: turn.text || (turn.image && !picture ? "(a picture)" : ""),
      reply: turn.reply,
      picture,
    });
  }
  return recent;
}

const EXCERPT = 6_000;

function contextOf(chat: ChatRow, turns: TurnRow[]) {
  const { userId, languageId, settings } = chat;
  const lesson = findLesson(chat);
  // Mostly what they have read, and a little of what comes next
  const from = lesson ? Math.max(0, lesson.position - EXCERPT * 0.75) : 0;
  const practise = settings.practise ? (chat.words ?? []) : [];

  const tools: ChatTool[] = [];
  if (lesson) tools.push(readLesson(chat));
  if (settings.practise)
    tools.push({
      name: "find_words",
      description:
        "Finds words that the learner has saved, with their translations. Status 1 to 4 are being learned, and 5 is known.",
      input: {
        containing: z.string().optional().describe("Only words that contain these letters"),
        status: z.enum(["learning", "known"]).optional(),
      },
      run: (input) => JSON.stringify(findWords(userId, languageId, input)),
    });

  return {
    instructions: conversationInstructions({
      language: chat.language.name,
      nativeLanguage: chat.nativeLanguage.name,
      kind: chat.kind,
      scenario: chat.scenario,
      settings,
      practise,
      known: wordsKnownFromReviews(userId, languageId),
      lesson: lesson && { title: lesson.title, excerpt: lesson.text.slice(from, from + EXCERPT) },
    }),
    tools,
    history: recentTurns(turns),
  };
}

function findLesson(chat: ChatRow) {
  if (!chat.lessonId) return null;
  const lesson = db
    .select({
      title: lessons.title,
      text: lessons.textContent,
      position: lessonProgress.position,
    })
    .from(lessons)
    .leftJoin(
      lessonProgress,
      and(eq(lessonProgress.lessonId, lessons.id), eq(lessonProgress.userId, chat.userId)),
    )
    .where(eq(lessons.id, chat.lessonId))
    .get();
  return lesson ? { ...lesson, position: lesson.position ?? 0 } : null;
}

/** It can only read the lesson that the chat is about */
const readLesson = (chat: ChatRow): ChatTool => ({
  name: "read_lesson",
  description: "Reads a part of the text that this conversation is about.",
  input: { part: z.number().int().min(1).describe("1 is the start of the text") },
  run: ({ part }) => {
    const text = findLesson(chat)?.text ?? "";
    const parts = Math.ceil(text.length / EXCERPT);
    const n = Math.min(Number(part), Math.max(parts, 1));
    return `Part ${n} of ${parts}:\n${text.slice((n - 1) * EXCERPT, n * EXCERPT)}`;
  },
});
