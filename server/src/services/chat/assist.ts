import { and, eq } from "drizzle-orm";
import { z } from "zod";
import type { Correction, SuggestedReply } from "shared";
import { db } from "../../db.js";
import { chatTurns, collections, languages, lessons } from "../../schema.js";
import { AppError } from "../../middleware/errorHandler.js";
import { getChat, getTurn, getTurns, type ChatRow, type TurnRow } from "./chat.service.js";
import {
  correctionInstructions,
  explanationInstructions,
  simplerInstructions,
  suggestionInstructions,
} from "./prompts.js";
import { getProvider } from "./provider.js";

/**
 * Questions about a conversation. They aren't part of it, so that Claude stays
 * in its role there.
 */

const correctionAnswer = z.object({
  corrected: z.string(),
  notes: z.array(
    z.object({
      before: z.string(),
      after: z.string(),
      why: z.string(),
      kind: z.enum(["mistake", "better"]),
    }),
  ),
});

/** `previous` is Claude's message that the user answered */
export async function correct(chat: ChatRow, text: string, previous: string): Promise<Correction> {
  const { corrected, notes } = await getProvider(chat.userId).ask({
    model: chat.settings.model,
    instructions: correctionInstructions(chat.language.name, chat.nativeLanguage.name),
    text: `${previous ? `<answers-to>${previous}</answers-to>\n` : ""}<message>${text}</message>`,
    answer: correctionAnswer,
  });
  const changed = notes.filter((n) => n.before.trim() !== n.after.trim());
  return corrected.trim() === text.trim() || changed.length === 0 || !corrected.trim()
    ? { corrected: text, notes: [] }
    : { corrected: corrected.trim(), notes: changed };
}

export const saveCorrection = (turn: TurnRow, correction: Correction) => updateTurn(turn, { correction });

function updateTurn(turn: TurnRow, values: Partial<Pick<TurnRow, "correction" | "simpler">>) {
  db.update(chatTurns)
    .set(values)
    .where(and(eq(chatTurns.chatId, turn.chatId), eq(chatTurns.id, turn.id)))
    .run();
}

export async function checkTurn(chat: ChatRow, turnId: string): Promise<Correction> {
  const turn = getTurn(chat.id, turnId);
  if (turn.correction) return turn.correction;
  if (!turn.text) throw new AppError("There's nothing to check.", 400);
  const previous = getTurns(chat.id).filter((t) => t.position < turn.position).at(-1);
  const correction = await correct(chat, turn.text, previous?.reply ?? "");
  saveCorrection(turn, correction);
  return correction;
}

export async function simplify(chat: ChatRow, turnId: string): Promise<string> {
  const turn = getTurn(chat.id, turnId);
  if (turn.simpler) return turn.simpler;
  if (!turn.reply) throw new AppError("There's nothing to simplify.", 400);
  const { text } = await getProvider(chat.userId).ask({
    model: chat.settings.model,
    instructions: simplerInstructions(chat.language.name),
    text: `<message>${turn.reply}</message>`,
    answer: z.object({ text: z.string().min(1) }),
  });
  updateTurn(turn, { simpler: text });
  return text;
}

const CONTEXT_TURNS = 8;

const asDialogue = (turn: TurnRow, text: string) =>
  [text && `Learner: ${text}`, turn.reply && `Partner: ${turn.reply}`].filter(Boolean).join("\n");

export async function suggestReplies(chat: ChatRow): Promise<SuggestedReply[]> {
  const turns = getTurns(chat.id).slice(-CONTEXT_TURNS);
  if (!turns.at(-1)?.reply) throw new AppError("There's nothing to answer yet.", 400);
  // Without the user's mistakes, or the suggestions would repeat them
  const conversation = turns
    .map((t) => asDialogue(t, t.correction?.corrected ?? t.text))
    .join("\n");
  const { replies } = await getProvider(chat.userId).ask({
    model: chat.settings.model,
    instructions: suggestionInstructions(
      chat.language.name,
      chat.nativeLanguage.name,
      chat.settings.level,
    ),
    text: `${chat.scenario ? `<situation>${chat.scenario}</situation>\n` : ""}<conversation>\n${conversation}\n</conversation>`,
    answer: z.object({
      replies: z.array(z.object({ text: z.string().min(1), translation: z.string() })).min(1),
    }),
  });
  return replies.slice(0, 2);
}

/** What an explanation is about */
export type Place = { lessonId: string } | { chatId: string; turnId: string };

type Reader = {
  id: string;
  nativeLanguageId: number | null;
  model: ChatRow["settings"]["model"];
};

/** How much of the lesson around the selection Claude gets */
const AROUND = 1_500;

/** The part of a lesson that they are reading */
function readLesson(user: Reader, lessonId: string, selection: string, position: number) {
  const lesson = db
    .select({
      title: lessons.title,
      text: lessons.textContent,
      language: languages.name,
      targetLanguageId: collections.targetLanguageId,
    })
    .from(lessons)
    .innerJoin(collections, eq(collections.id, lessons.collectionId))
    .innerJoin(languages, eq(languages.id, collections.sourceLanguageId))
    .where(eq(lessons.id, lessonId))
    .get()!;
  const native = db
    .select({ name: languages.name })
    .from(languages)
    .where(eq(languages.id, user.nativeLanguageId ?? lesson.targetLanguageId))
    .get()!;

  // The place where they are reading, or the selection if it's near that
  const found = selection ? lesson.text.indexOf(selection, Math.max(0, position - AROUND)) : -1;
  const middle = found >= 0 ? found : position;
  const excerpt = lesson.text.slice(Math.max(0, middle - AROUND), middle + AROUND);
  return {
    model: user.model,
    instructions: explanationInstructions(lesson.language, native.name, "text"),
    text: `<text title="${lesson.title}">\n${excerpt}\n</text>`,
  };
}

/** A message in a chat, and what was said before it */
function readMessage(user: Reader, chatId: string, turnId: string) {
  const chat = getChat(user.id, chatId);
  const turn = getTurn(chatId, turnId);
  const turns = getTurns(chatId).filter((t) => t.position <= turn.position);
  const conversation = turns
    .slice(-CONTEXT_TURNS)
    .map((t) => asDialogue(t, t.text))
    .join("\n");
  return {
    model: chat.settings.model,
    instructions: explanationInstructions(chat.language.name, chat.nativeLanguage.name, "chat"),
    text: [
      chat.scenario && `<situation>${chat.scenario}</situation>`,
      `<conversation>\n${conversation}\n</conversation>`,
      turn.simpler && `<last-message-in-simpler-words>${turn.simpler}</last-message-in-simpler-words>`,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

/** Explain a part of a lesson or chat, answer a question about it, or both */
export async function explain(
  user: Reader,
  place: Place,
  {
    selection,
    question,
    position,
    earlier,
  }: {
    selection: string;
    question: string;
    position: number;
    /** Set when they ask more about an explanation */
    earlier: { question: string; explanation: string }[];
  },
): Promise<string> {
  const { model, instructions, text } =
    "chatId" in place
      ? readMessage(user, place.chatId, place.turnId)
      : readLesson(user, place.lessonId, selection, position);
  const { explanation } = await getProvider(user.id).ask({
    model,
    instructions,
    text: [
      text,
      selection && `<selected>${selection}</selected>`,
      earlier.length > 0 &&
        `<earlier>\n${earlier
          .map((e) => `${e.question ? `They asked: ${e.question}\n` : ""}You explained: ${e.explanation}`)
          .join("\n")}\n</earlier>`,
      question ? `<question>${question}</question>` : "Explain what they selected.",
    ]
      .filter(Boolean)
      .join("\n"),
    answer: z.object({ explanation: z.string().min(1) }),
  });
  return explanation;
}
