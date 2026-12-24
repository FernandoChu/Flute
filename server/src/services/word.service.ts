import { and, eq, getTableColumns, isNull } from "drizzle-orm";
import { WordStatus } from "shared";
import { db, isOneOf, transaction } from "../db.js";
import { wordReviews, words } from "../schema.js";
import { cardToDb, getEmptyCard } from "./srs.service.js";

/** Undefined fields are left as they are. */
interface WordFields {
  translation?: string | null;
  status?: number;
  notes?: string | null;
  contextSentence?: string | null;
  contextSentenceTranslation?: string | null;
}

function selectWithReview() {
  return db
    .select({ ...getTableColumns(words), review: wordReviews })
    .from(words)
    .leftJoin(wordReviews, eq(wordReviews.wordId, words.id));
}

export function getUserWords(userId: string, languageId: number) {
  return selectWithReview()
    .where(and(eq(words.userId, userId), eq(words.languageId, languageId)))
    .all();
}

/** Save a word, or update it if the user already has it. */
export function createWord({
  userId,
  languageId,
  term,
  ...fields
}: WordFields & { userId: string; languageId: number; term: string }) {
  return transaction(() => {
    const word = db
      .insert(words)
      .values({ userId, languageId, term, ...fields })
      .onConflictDoUpdate({
        target: [words.userId, words.languageId, words.term],
        set: { ...fields, updatedAt: new Date() },
      })
      .returning({ id: words.id, status: words.status })
      .get();
    return withReview(word);
  });
}

export function updateWord(wordId: string, fields: WordFields) {
  return transaction(() => {
    const word = db
      .update(words)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(words.id, wordId))
      .returning({ id: words.id, status: words.status })
      .get();
    return word && withReview(word);
  });
}

export function batchUpdateStatus(userId: string, wordIds: string[], status: number) {
  return transaction(() => {
    const updated = db
      .update(words)
      .set({ status })
      .where(and(isOneOf(words.id, wordIds), eq(words.userId, userId)))
      .returning({ id: words.id })
      .all();
    if (isLearning(status)) createReviews(updated.map((w) => w.id));
    return { updated: updated.length };
  });
}

/**
 * Mark words as Known when the reader finishes a page. Only words that are
 * New or not saved yet change; any other status is the user's own choice.
 */
export function markNewWordsKnown(
  userId: string,
  languageId: number,
  seen: { term: string; contextSentence?: string }[],
) {
  transaction(() => {
    for (const { term, contextSentence } of seen) {
      db.insert(words)
        .values({ userId, languageId, term, contextSentence, status: WordStatus.Known })
        .onConflictDoUpdate({
          target: [words.userId, words.languageId, words.term],
          set: { status: WordStatus.Known, updatedAt: new Date() },
          setWhere: eq(words.status, WordStatus.New),
        })
        .run();
    }
  });
}

/**
 * Undo `markNewWordsKnown`, which added some words and updated others. Words
 * that were given another status since then keep it, and so do translations and
 * notes that were added.
 */
export function unmarkKnown(
  userId: string,
  languageId: number,
  { created, updated }: { created: string[]; updated: string[] },
) {
  const isKnown = (terms: string[]) =>
    and(
      eq(words.userId, userId),
      eq(words.languageId, languageId),
      isOneOf(words.term, terms),
      eq(words.status, WordStatus.Known),
    );
  transaction(() => {
    db.delete(words)
      .where(and(isKnown(created), isNull(words.translation), isNull(words.notes)))
      .run();
    db.update(words)
      .set({ status: WordStatus.New, updatedAt: new Date() })
      .where(isKnown([...created, ...updated]))
      .run();
  });
}

function isLearning(status: number): boolean {
  return status >= WordStatus.Learning1 && status <= WordStatus.Learning4;
}

/** The whole word. Words that are being learned get a review card. */
function withReview({ id, status }: { id: string; status: number }) {
  if (isLearning(status)) createReviews([id]);
  return selectWithReview().where(eq(words.id, id)).get()!;
}

/** Create review cards. Words that already have one keep it. */
function createReviews(wordIds: string[]) {
  const card = cardToDb(getEmptyCard());
  for (const wordId of wordIds) {
    db.insert(wordReviews).values({ wordId, ...card }).onConflictDoNothing().run();
  }
}
