import { and, eq, getTableColumns, lt, lte } from "drizzle-orm";
import {
  normalizeWord,
  termsOf,
  WordStatus,
  type Change,
  type WordChange,
  type WordFields,
} from "shared";
import { db, isOneOf, transaction } from "../db.js";
import { appliedChanges, languages, lessonProgress, words } from "../schema.js";
import { assertOwnership, ForbiddenError, NotFoundError } from "./authorization.js";
import { createWord, markNewWordsKnown, unmarkKnown } from "./word.service.js";

const DAY = 24 * 60 * 60_000;
/** Longer than any answer stays lost */
const REMEMBER_CHANGES_FOR = 90 * DAY;
const CLOCK_STEP = 5 * 60_000;

/** A change that can't be made, now or later */
class InvalidChange extends Error {}

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new InvalidChange(message);
}

const isText = (value: unknown): value is string => typeof value === "string";
const isTextOrNull = (value: unknown) => value === null || isText(value);

const FIELD_CHECKS: Record<keyof WordFields, (value: unknown) => boolean> = {
  status: (value) => typeof value === "number" && WordStatus[value] !== undefined,
  translation: isTextOrNull,
  notes: isTextOrNull,
  contextSentence: isTextOrNull,
};

/** Check a change, which can be anything, and normalize its words. */
function parseChange(raw: Change): Change {
  check(raw && isText(raw.id) && Number.isFinite(raw.at), "Invalid change");
  if (raw.type === "progress") {
    const isCount = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
    check(
      isText(raw.lessonId) && isCount(raw.currentPage) && isCount(raw.position),
      "Invalid progress",
    );
    return raw;
  }

  const terms = (list: unknown): string[] => {
    check(Array.isArray(list) && list.every(isText), "Invalid words");
    return list.map(normalizeWord).filter(Boolean);
  };
  check(
    Number.isInteger(raw.languageId) &&
      db.select().from(languages).where(eq(languages.id, raw.languageId)).get(),
    "Unknown language",
  );
  switch (raw.type) {
    case "word": {
      const [term] = terms([raw.term]);
      check(term, "Invalid word");
      check(raw.fields && typeof raw.fields === "object", "Invalid fields");
      for (const [field, value] of Object.entries(raw.fields))
        check(
          Object.hasOwn(FIELD_CHECKS, field) &&
            FIELD_CHECKS[field as keyof WordFields](value?.to),
          `Invalid ${field}`,
        );
      return { ...raw, term };
    }
    case "mark-known": {
      check(Array.isArray(raw.words), "Invalid words");
      const seen = new Map<string, { term: string; contextSentence?: string }>();
      for (const word of raw.words) {
        const [term] = terms([word?.term]);
        const sentence = word.contextSentence;
        if (term)
          seen.set(term, { term, contextSentence: isText(sentence) ? sentence : undefined });
      }
      return { ...raw, words: [...seen.values()] };
    }
    case "unmark-known":
      return { ...raw, created: terms(raw.created), updated: terms(raw.updated) };
    default:
      throw new InvalidChange("Unknown type of change");
  }
}

function findWords(userId: string, languageId: number, terms: string[]) {
  return db
    .select(getTableColumns(words))
    .from(words)
    .where(
      and(
        eq(words.userId, userId),
        eq(words.languageId, languageId),
        isOneOf(words.term, terms),
      ),
    )
    .all();
}

type Word = typeof words.$inferSelect;

/**
 * Make changes that a device sent, in order. They can have been made long ago,
 * while it was offline, and be sent more than once.
 *
 * If something was changed on another device too, the latest change wins. Changes
 * to different fields of a word, like its status and its notes, are all kept.
 *
 * Changes that aren't possible, such as progress in a deleted lesson, are left
 * out. They would never become possible, and stop everything after them.
 *
 * Returns the words that the changes were about as they are now, and the ones
 * that don't exist.
 */
export function applyChanges(userId: string, raw: Change[], sentAt: number) {
  const now = Date.now();
  // The clock of the device can be wrong. How long the request took is included
  // in the difference, so it is rounded: else changes could switch order.
  const clockError = Math.round((now - sentAt) / CLOCK_STEP) * CLOCK_STEP;
  const madeAt = (change: Change) => Math.min(change.at + clockError, now);

  return transaction(() => {
    // When each word was last changed by something other than these changes
    const changedBefore = new Map<string, number>();
    const seen = new Map<number, Set<string>>();

    const applyToWords = (change: WordChange, at: number) => {
      const { languageId } = change;
      switch (change.type) {
        case "word": {
          const { term } = change;
          const word: Word | undefined = findWords(userId, languageId, [term])[0];
          const key = `${languageId} ${term}`;
          if (!changedBefore.has(key))
            changedBefore.set(key, word?.updatedAt.getTime() ?? 0);
          const isLatest = at >= changedBefore.get(key)!;

          const fields = Object.fromEntries(
            Object.entries(change.fields)
              .filter(([field, { from }]) => {
                const current = word
                  ? word[field as keyof WordFields]
                  : field === "status"
                    ? WordStatus.New
                    : null;
                return isLatest || current === from;
              })
              .map(([field, { to }]) => [field, to]),
          );
          if (word && Object.keys(fields).length === 0) return;
          createWord({ userId, languageId, term, ...fields });
          return;
        }
        case "mark-known":
          markNewWordsKnown(userId, languageId, change.words);
          return;
        case "unmark-known":
          unmarkKnown(userId, languageId, change);
      }
    };

    const apply = (change: Change) => {
      const at = madeAt(change);
      if (change.type === "progress") {
        assertOwnership(userId, "lesson", change.lessonId);
        const { lessonId, currentPage, position } = change;
        const place = { currentPage, position, openedAt: new Date(at) };
        db.insert(lessonProgress)
          .values({ userId, lessonId, ...place })
          .onConflictDoUpdate({
            target: [lessonProgress.userId, lessonProgress.lessonId],
            set: place,
            setWhere: lte(lessonProgress.openedAt, place.openedAt),
          })
          .run();
        return;
      }

      const terms = seen.get(change.languageId) ?? new Set();
      seen.set(change.languageId, terms);
      for (const term of termsOf(change)) terms.add(term);
      const isNew = db
        .insert(appliedChanges)
        .values({ userId, id: change.id })
        .onConflictDoNothing()
        .returning()
        .get();
      if (isNew) applyToWords(change, at);
    };

    for (const change of raw) {
      try {
        apply(parseChange(change));
      } catch (err) {
        if (
          !(err instanceof InvalidChange) &&
          !(err instanceof NotFoundError) &&
          !(err instanceof ForbiddenError)
        )
          throw err;
        console.warn(`Left out a change: ${err.message}`);
      }
    }

    db.delete(appliedChanges)
      .where(
        and(
          eq(appliedChanges.userId, userId),
          lt(appliedChanges.createdAt, new Date(now - REMEMBER_CHANGES_FOR)),
        ),
      )
      .run();

    const found: Word[] = [];
    const missing: { languageId: number; term: string }[] = [];
    for (const [languageId, terms] of seen) {
      const inLanguage = findWords(userId, languageId, [...terms]);
      found.push(...inLanguage);
      for (const word of inLanguage) terms.delete(word.term);
      for (const term of terms) missing.push({ languageId, term });
    }
    return { words: found, missing };
  });
}
