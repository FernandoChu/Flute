import { and, desc, eq, isNotNull, isNull, lt, type SQL } from "drizzle-orm";
import { CHAT_LIMITS, type Explanation } from "shared";
import { db, transaction } from "../../db.js";
import { collections, explanations, lessons } from "../../schema.js";
import { assertOwnership, NotFoundError } from "../authorization.js";
import { explain } from "./assist.js";

/** What Claude explained about lessons, and what was asked about it after that */

type User = Parameters<typeof explain>[0];
type ExplanationRow = typeof explanations.$inferSelect;

/** How long deleting one can be undone */
const UNDO_MS = 24 * 60 * 60 * 1000;

const toExplanation = ({ id, selection, position, exchanges, createdAt }: ExplanationRow): Explanation => ({
  id,
  selection,
  position,
  exchanges,
  createdAt: createdAt.toISOString(),
});

/** The newest first */
export function listExplanations(userId: string, lessonId: string): Explanation[] {
  assertOwnership(userId, "lesson", lessonId);
  db.delete(explanations)
    .where(
      and(isNotNull(explanations.deletedAt), lt(explanations.deletedAt, new Date(Date.now() - UNDO_MS))),
    )
    .run();
  return db
    .select()
    .from(explanations)
    .where(and(eq(explanations.lessonId, lessonId), isNull(explanations.deletedAt)))
    .orderBy(desc(explanations.createdAt))
    .all()
    .map(toExplanation);
}

function getExplanation(userId: string, id: string): ExplanationRow {
  const found = db
    .select({ explanation: explanations })
    .from(explanations)
    .innerJoin(lessons, eq(lessons.id, explanations.lessonId))
    .innerJoin(collections, eq(collections.id, lessons.collectionId))
    .where(and(eq(explanations.id, id), eq(collections.userId, userId)))
    .get();
  if (!found) throw new NotFoundError("Explanation not found");
  return found.explanation;
}

/** Explain a selected text, or answer a question about the lesson */
export async function startExplanation(
  user: User,
  about: { id: string; lessonId: string; selection: string; question: string; position: number },
): Promise<Explanation> {
  const { id, lessonId, selection, question, position } = about;
  assertOwnership(user.id, "lesson", lessonId);
  const find = (which: SQL) =>
    db
      .select()
      .from(explanations)
      .where(and(eq(explanations.lessonId, lessonId), isNull(explanations.deletedAt), which))
      .get();
  // It was explained before, maybe on another device, or the browser didn't get
  // the answer
  const known =
    find(eq(explanations.id, id)) ??
    (selection && !question ? find(eq(explanations.selection, selection)) : undefined);
  if (known) return toExplanation(known);

  const explanation = await explain(user, { ...about, earlier: [] });
  return transaction(() => {
    // The lesson can be gone by now
    assertOwnership(user.id, "lesson", lessonId);
    return toExplanation(
      db
        .insert(explanations)
        .values({ id, lessonId, selection, position, exchanges: [{ question, explanation }] })
        .returning()
        .get(),
    );
  });
}

export async function askMore(user: User, id: string, question: string): Promise<Explanation> {
  const { lessonId, selection, position, exchanges } = getExplanation(user.id, id);
  const explanation = await explain(user, {
    lessonId,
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
