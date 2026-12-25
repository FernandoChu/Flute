import { and, asc, desc, eq, getTableColumns, gte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import {
  CHAT_LIMITS,
  extractSentence,
  mapWordsToSentences,
  readChatSettings,
  type Chat,
  type ChatKind,
  type ChatRecap,
  type ChatSettings,
  type ChatSummary,
  type ChatTurn,
} from "shared";
import { db, transaction } from "../../db.js";
import { chats, chatTurns, collections, languages, lessons, users, words } from "../../schema.js";
import { AppError } from "../../middleware/errorHandler.js";
import { assertOwnership, NotFoundError } from "../authorization.js";
import { addLesson } from "../lesson.service.js";
import { chatPictureUrl, removeChatPictures } from "../uploads.js";
import { wordsToPractise } from "./level.js";

const nativeLanguages = alias(languages, "native_languages");

export type TurnRow = typeof chatTurns.$inferSelect;
export type ChatRow = NonNullable<ReturnType<typeof findChat>>;

const PREVIEW = 140;
const lastText = sql<string>`coalesce((
  SELECT substr(coalesce(nullif(${chatTurns.reply}, ''), ${chatTurns.text}), 1, ${sql.raw(`${PREVIEW}`)})
  FROM ${chatTurns} WHERE ${chatTurns.chatId} = ${chats.id}
  ORDER BY ${chatTurns.position} DESC LIMIT 1
), '')`;

const selectChats = () =>
  db
    .select({
      ...getTableColumns(chats),
      preview: lastText,
      language: languages,
      nativeLanguage: nativeLanguages,
      lesson: { id: lessons.id, title: lessons.title },
    })
    .from(chats)
    .innerJoin(languages, eq(languages.id, chats.languageId))
    .innerJoin(nativeLanguages, eq(nativeLanguages.id, chats.nativeLanguageId))
    .leftJoin(lessons, eq(lessons.id, chats.lessonId));

function findChat(userId: string, id: string) {
  const chat = selectChats()
    .where(and(eq(chats.id, id), eq(chats.userId, userId)))
    .get();
  // Older chats don't have all settings
  return chat && { ...chat, settings: readChatSettings(chat.settings) };
}

/** Throws unless the chat exists and belongs to the user. */
export function getChat(userId: string, id: string): ChatRow {
  const chat = findChat(userId, id);
  if (!chat) throw new NotFoundError("Chat not found");
  return chat;
}

export function getTurns(chatId: string): TurnRow[] {
  return db
    .select()
    .from(chatTurns)
    .where(eq(chatTurns.chatId, chatId))
    .orderBy(asc(chatTurns.position))
    .all();
}

export function getTurn(chatId: string, id: string): TurnRow {
  const turn = db
    .select()
    .from(chatTurns)
    .where(and(eq(chatTurns.chatId, chatId), eq(chatTurns.id, id)))
    .get();
  if (!turn) throw new NotFoundError("Message not found");
  return turn;
}

export function toTurn(turn: TurnRow): ChatTurn {
  const { id, text, reply, correction, simpler, state, error, createdAt } = turn;
  return {
    id,
    text,
    imageUrl: turn.image && chatPictureUrl(turn.chatId, turn.image),
    reply,
    correction,
    simpler,
    state,
    error,
    createdAt: createdAt.toISOString(),
  };
}

const toSummary = (chat: ChatRow): ChatSummary => ({
  id: chat.id,
  title: chat.title,
  kind: chat.kind,
  language: chat.language,
  preview: chat.preview,
  finished: chat.finishedAt !== null,
  updatedAt: chat.updatedAt.toISOString(),
});

/** The user's chats, latest first. Only those about one lesson, if given. */
export function listChats(userId: string, lessonId?: string): ChatSummary[] {
  return selectChats()
    .where(and(eq(chats.userId, userId), lessonId ? eq(chats.lessonId, lessonId) : undefined))
    .orderBy(desc(chats.updatedAt))
    .all()
    .map(toSummary);
}

export function readChat(userId: string, id: string): Chat {
  return transaction(() => {
    const chat = getChat(userId, id);
    const turns = getTurns(id).map(toTurn);
    return {
      ...toSummary(chat),
      nativeLanguage: chat.nativeLanguage,
      scenario: chat.scenario,
      lesson: chat.lesson,
      settings: chat.settings,
      words: chat.settings.practise ? (chat.words ?? []) : [],
      turns,
    };
  });
}

export const findLanguage = (id: number | null) =>
  (id && db.select().from(languages).where(eq(languages.id, id)).get()) || null;

const getSaved = (userId: string) =>
  db
    .select({ settings: users.chatSettings })
    .from(users)
    .where(eq(users.id, userId))
    .get()?.settings;

/** The settings of new chats. Each language has its own level. */
export function getDefaults(userId: string, languageId: number | null): ChatSettings {
  const saved = getSaved(userId);
  return readChatSettings({ ...saved, level: saved?.levels?.[languageId ?? 0] ?? "auto" });
}

export function setDefaults(
  userId: string,
  languageId: number | null,
  changes: unknown,
): ChatSettings {
  return transaction(() => {
    const settings = readChatSettings(changes, getDefaults(userId, languageId));
    const { level, ...others } = settings;
    const levels = { ...getSaved(userId)?.levels, ...(languageId && { [languageId]: level }) };
    db.update(users)
      .set({ chatSettings: { ...others, levels } })
      .where(eq(users.id, userId))
      .run();
    return settings;
  });
}

const TITLES: Record<ChatKind, string> = {
  chat: "New chat",
  roleplay: "Role-play",
  lesson: "About a lesson",
  words: "Words to practise",
};

const shorten = (text: string, length: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= length ? line : `${line.slice(0, length - 1).replace(/\s\S*$/, "")}…`;
};

export function createChat(
  user: { id: string; studyLanguageId: number | null; nativeLanguageId: number | null },
  {
    kind,
    scenario,
    title,
    lessonId,
    settings: changes,
  }: {
    kind: ChatKind;
    scenario?: string;
    title?: string;
    lessonId?: string;
    /** What should be different from the user's defaults */
    settings?: Record<string, unknown>;
  },
): Chat {
  const id = transaction(() => {
    let languageId = user.studyLanguageId;
    let nativeLanguageId = user.nativeLanguageId;
    let lessonTitle: string | undefined;
    if (kind === "lesson") {
      if (!lessonId) throw new AppError("Choose a lesson", 400);
      assertOwnership(user.id, "lesson", lessonId);
      const lesson = db
        .select({
          title: lessons.title,
          sourceLanguageId: collections.sourceLanguageId,
          targetLanguageId: collections.targetLanguageId,
        })
        .from(lessons)
        .innerJoin(collections, eq(collections.id, lessons.collectionId))
        .where(eq(lessons.id, lessonId))
        .get()!;
      lessonTitle = lesson.title;
      languageId = lesson.sourceLanguageId;
      nativeLanguageId ??= lesson.targetLanguageId;
    }
    if (kind === "roleplay" && !scenario) throw new AppError("Describe the situation", 400);
    if (!languageId || !nativeLanguageId)
      throw new AppError("First choose your languages, in Settings → Languages.", 400);

    const defaults = getDefaults(user.id, languageId);
    const settings = readChatSettings(changes, defaults);
    // The level was chosen for the language that they're studying
    if (languageId !== user.studyLanguageId) settings.level = defaults.level;
    if (kind === "words") settings.practise = true;
    const practised = settings.practise ? wordsToPractise(user.id, languageId) : null;
    if (kind === "words" && practised!.length === 0)
      throw new AppError("You aren't learning any words in this language yet.", 400);

    return db
      .insert(chats)
      .values({
        userId: user.id,
        languageId,
        nativeLanguageId,
        kind,
        scenario: kind === "roleplay" ? scenario : null,
        lessonId: kind === "lesson" ? lessonId : null,
        title: shorten(title || lessonTitle || scenario || TITLES[kind], 60),
        settings,
        words: practised,
      })
      .returning({ id: chats.id })
      .get().id;
  });
  return readChat(user.id, id);
}

/** Call this when a message is added, to name the chat after the first one */
export const getTitle = (chatId: string): string =>
  db.select({ title: chats.title }).from(chats).where(eq(chats.id, chatId)).get()!.title;

export function titleFor(chat: ChatRow, text: string): string {
  return chat.kind === "chat" && chat.title === TITLES.chat && text ? shorten(text, 60) : chat.title;
}

export function updateChat(
  userId: string,
  id: string,
  { title, settings }: { title?: string; settings?: unknown },
): Chat {
  transaction(() => {
    const chat = getChat(userId, id);
    const next = readChatSettings(settings, chat.settings);
    db.update(chats)
      .set({
        title: title?.trim().slice(0, CHAT_LIMITS.title) || chat.title,
        settings: next,
        // Chosen once, or they would change halfway
        words:
          next.practise && !chat.words?.length
            ? wordsToPractise(userId, chat.languageId)
            : chat.words,
        // It keeps its place in the list
        updatedAt: chat.updatedAt,
      })
      .where(eq(chats.id, id))
      .run();
  });
  return readChat(userId, id);
}

/** Stop answers in it first */
export async function deleteChat(userId: string, id: string): Promise<void> {
  getChat(userId, id);
  db.delete(chats).where(eq(chats.id, id)).run();
  await removeChatPictures(id);
}

export function finishChat(userId: string, id: string): ChatRecap {
  const chat = getChat(userId, id);
  if (!chat.finishedAt)
    db.update(chats)
      .set({ finishedAt: new Date(), updatedAt: chat.updatedAt })
      .where(eq(chats.id, id))
      .run();
  return getRecap(userId, id);
}

export function getRecap(userId: string, id: string): ChatRecap {
  const chat = getChat(userId, id);
  const turns = getTurns(id);
  const terms = new Set(
    turns.flatMap((t) => [...mapWordsToSentences(`${t.text}\n${t.reply}\n${t.simpler ?? ""}`).keys()]),
  );
  const everything = turns.map((t) => `${t.text}\n${t.reply}`).join("\n");
  const cameUp = (term: string) =>
    terms.has(term) || (term.includes(" ") && extractSentence(everything, term) !== null);

  return {
    saved: db
      .select({ term: words.term, translation: words.translation })
      .from(words)
      .where(
        and(
          eq(words.userId, userId),
          eq(words.languageId, chat.languageId),
          gte(words.createdAt, chat.createdAt),
        ),
      )
      .orderBy(asc(words.createdAt))
      .all()
      .filter((w) => cameUp(w.term)),
    corrections: turns.flatMap((t) => t.correction?.notes ?? []),
    practised: chat.settings.practise ? (chat.words ?? []).filter((w) => cameUp(w.term)) : [],
    messages: turns.filter((t) => t.text || t.image).length,
  };
}

/** The conversation as a text to read. With the user's mistakes corrected. */
export function chatAsText(turns: TurnRow[], onlyReplies: boolean): string {
  return turns
    .flatMap((t) =>
      onlyReplies
        ? [t.reply]
        : [t.correction?.corrected ?? t.text, t.reply].map((text) => text && `– ${text}`),
    )
    .filter(Boolean)
    .join("\n\n");
}

export function saveAsLesson(
  userId: string,
  id: string,
  { collectionId, title, onlyReplies }: { collectionId: string; title: string; onlyReplies: boolean },
) {
  return transaction(() => {
    const chat = getChat(userId, id);
    assertOwnership(userId, "collection", collectionId);
    const collection = db
      .select({ languageId: collections.sourceLanguageId })
      .from(collections)
      .where(eq(collections.id, collectionId))
      .get()!;
    if (collection.languageId !== chat.languageId)
      throw new AppError("That collection is in another language.", 400);
    const textContent = chatAsText(getTurns(id), onlyReplies);
    if (!textContent) throw new AppError("There's nothing to save yet.", 400);
    return addLesson(collectionId, title.trim() || chat.title, textContent);
  });
}
