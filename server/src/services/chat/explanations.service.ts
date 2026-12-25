import { and, desc, eq, isNotNull, isNull, lt, or, type SQL } from "drizzle-orm";
import { CHAT_LIMITS, type Explanation } from "shared";
import { db, transaction } from "../../db.js";
import { chats, collections, explanations, lessons } from "../../schema.js";
import { assertOwnership, NotFoundError } from "../authorization.js";
import { explain, type Place } from "./assist.js";
import { getChat, getTurn } from "./chat.service.js";

/** What Claude explained about lessons and chats, and what was asked about it after that */

type User = Parameters<typeof explain>[0];
type ExplanationRow = typeof explanations.$inferSelect;

/** How long deleting one can be undone */
const UNDO_MS = 24 * 60 * 60 * 1000;

const toExplanation = ({
  id,
  selection,
  turnId,
  position,
  exchanges,
  createdAt,
}: ExplanationRow): Explanation => ({
  id,
  selection,
  turnId,
  position,
  exchanges,
  createdAt: createdAt.toISOString(),
});

/** All those about the same lesson or chat */
const isAbout = (about: { lessonId: string } | { chatId: string }) =>
  "chatId" in about
    ? eq(explanations.chatId, about.chatId)
    : eq(explanations.lessonId, about.lessonId);

/** Throws unless it exists and belongs to the user */
function assertPlace(userId: string, place: Place): void {
  if ("chatId" in place) {
    getChat(userId, place.chatId);
    getTurn(place.chatId, place.turnId);
  } else assertOwnership(userId, "lesson", place.lessonId);
}

/** The newest first */
export function listExplanations(
  userId: string,
  about: { lessonId: string } | { chatId: string },
): Explanation[] {
  if ("chatId" in about) getChat(userId, about.chatId);
  else assertOwnership(userId, "lesson", about.lessonId);
  db.delete(explanations)
    .where(
      and(isNotNull(explanations.deletedAt), lt(explanations.deletedAt, new Date(Date.now() - UNDO_MS))),
    )
    .run();
  return db
    .select()
    .from(explanations)
    .where(and(isAbout(about), isNull(explanations.deletedAt)))
    .orderBy(desc(explanations.createdAt))
    .all()
    .map(toExplanation);
}

function getExplanation(userId: string, id: string): ExplanationRow {
  const found = db
    .select({ explanation: explanations })
    .from(explanations)
    .leftJoin(lessons, eq(lessons.id, explanations.lessonId))
    .leftJoin(collections, eq(collections.id, lessons.collectionId))
    .leftJoin(chats, eq(chats.id, explanations.chatId))
    .where(
      and(eq(explanations.id, id), or(eq(collections.userId, userId), eq(chats.userId, userId))),
    )
    .get();
  if (!found) throw new NotFoundError("Explanation not found");
  return found.explanation;
}

/** Explain a selected text, or answer a question about the lesson or chat */
export async function startExplanation(
  user: User,
  place: Place,
  about: { id: string; selection: string; question: string; position: number },
): Promise<Explanation> {
  const { id, selection, question, position } = about;
  assertPlace(user.id, place);
  const find = (which: SQL) =>
    db
      .select()
      .from(explanations)
      .where(and(isAbout(place), isNull(explanations.deletedAt), which))
      .get();
  // It was explained before, maybe on another device, or the browser didn't get
  // the answer
  const known =
    find(eq(explanations.id, id)) ??
    (selection && !question
      ? find(
          and(
            eq(explanations.selection, selection),
            // The same words can mean something else in another message
            "chatId" in place ? eq(explanations.turnId, place.turnId) : undefined,
          )!,
        )
      : undefined);
  if (known) return toExplanation(known);

  const explanation = await explain(user, place, { ...about, earlier: [] });
  return transaction(() => {
    // It can be gone by now
    assertPlace(user.id, place);
    return toExplanation(
      db
        .insert(explanations)
        .values({ id, ...place, selection, position, exchanges: [{ question, explanation }] })
        .returning()
        .get(),
    );
  });
}

export async function askMore(user: User, id: string, question: string): Promise<Explanation> {
  const { lessonId, chatId, turnId, selection, position, exchanges } = getExplanation(user.id, id);
  const place = chatId ? { chatId, turnId: turnId! } : { lessonId: lessonId! };
  const explanation = await explain(user, place, {
    selection,
    position,
    question,
    earlier: exchanges.slice(-CHAT_LIMITS.followUps),
  });
  return transaction(() =>
    toExplanation(
      db
        .update(explanations)
        // Something else can have been asked in the meantime
        .set({ exchanges: [...getExplanation(user.id, id).exchanges, { question, explanation }] })
        .where(eq(explanations.id, id))
        .returning()
        .get(),
    ),
  );
}

export function setExplanationDeleted(userId: string, id: string, deleted: boolean): void {
  getExplanation(userId, id);
  db.update(explanations)
    .set({ deletedAt: deleted ? new Date() : null })
    .where(eq(explanations.id, id))
    .run();
}
