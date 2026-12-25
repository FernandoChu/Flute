import { and, asc, eq, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { normalizeWord, WordStatus, type PractiseWord } from "shared";
import { db } from "../../db.js";
import { wordReviews, words } from "../../schema.js";
import type { Vocabulary } from "./new-words.js";

const LEARNING = [
  WordStatus.Learning1,
  WordStatus.Learning2,
  WordStatus.Learning3,
  WordStatus.Learning4,
];

const PRACTISED = 15;
const KNOWN = 20;

/** Words that the user is learning, starting with those to review now */
export function wordsToPractise(userId: string, languageId: number): PractiseWord[] {
  const learning = (when: ReturnType<typeof lte>, limit: number) =>
    db
      .select({ term: words.term, translation: words.translation })
      .from(words)
      .leftJoin(wordReviews, eq(wordReviews.wordId, words.id))
      .where(
        and(
          eq(words.userId, userId),
          eq(words.languageId, languageId),
          inArray(words.status, LEARNING),
          when,
        ),
      )
      // Other ones in each chat
      .orderBy(sql`random()`)
      .limit(limit)
      .all();

  const now = new Date();
  const due = learning(lte(wordReviews.due, now), PRACTISED);
  const later = or(isNull(wordReviews.due), sql`not ${lte(wordReviews.due, now)}`)!;
  return [...due, ...learning(later, PRACTISED - due.length)];
}

/**
 * Some words that the user knew in several reviews, to show their level. Being
 * marked as known isn't enough: finishing a page does that to all of its words.
 */
export function wordsKnownFromReviews(userId: string, languageId: number): string[] {
  return db
    .select({ term: words.term })
    .from(words)
    .innerJoin(wordReviews, eq(wordReviews.wordId, words.id))
    .where(
      and(
        eq(words.userId, userId),
        eq(words.languageId, languageId),
        inArray(words.status, [WordStatus.Learning4, WordStatus.Known]),
        gte(wordReviews.reps, 2),
      ),
    )
    .orderBy(sql`random()`)
    .limit(KNOWN)
    .all()
    .map((w) => w.term);
}

export function findWords(
  userId: string,
  languageId: number,
  { containing, status }: { containing?: string; status?: "learning" | "known" },
) {
  const text = normalizeWord(containing ?? "");
  return db
    .select({ term: words.term, translation: words.translation, status: words.status })
    .from(words)
    .where(
      and(
        eq(words.userId, userId),
        eq(words.languageId, languageId),
        inArray(words.status, status === "known" ? [WordStatus.Known] : status === "learning" ? LEARNING : [...LEARNING, WordStatus.Known]),
        text ? sql`instr(${words.term}, ${text}) > 0` : undefined,
      ),
    )
    .orderBy(asc(words.status), sql`random()`)
    .limit(40)
    .all();
}

export function getVocabulary(userId: string, languageId: number): Vocabulary {
  return new Map(
    db
      .select({ term: words.term, status: words.status })
      .from(words)
      .where(and(eq(words.userId, userId), eq(words.languageId, languageId)))
      .all()
      .map((w) => [w.term, w.status]),
  );
}
