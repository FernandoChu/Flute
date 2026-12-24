import { and, asc, count, eq, getTableColumns, gte } from "drizzle-orm";
import { db, isOneOf, transaction } from "../db.js";
import { collections, lessonProgress, lessons, words } from "../schema.js";
import { findCollections } from "./collection.service.js";
import { findDictionaries } from "./dictionary.service.js";

const { userId: _, ...wordColumns } = getTableColumns(words);

/**
 * What a device needs for reading offline, except for the texts of the lessons.
 * Only includes the words that changed since `since`. Their total number shows
 * the device whether any were deleted.
 */
export function getOfflineCopy(userId: string, since?: Date) {
  return transaction(() => {
    const now = new Date();
    return {
      now,
      collections: findCollections(eq(collections.userId, userId)),
      lessons: db
        .select({
          id: lessons.id,
          collectionId: lessons.collectionId,
          title: lessons.title,
          position: lessons.position,
          audioUrl: lessons.audioUrl,
          createdAt: lessons.createdAt,
          updatedAt: lessons.updatedAt,
        })
        .from(lessons)
        .innerJoin(collections, eq(collections.id, lessons.collectionId))
        .where(eq(collections.userId, userId))
        .orderBy(asc(lessons.position))
        .all(),
      progress: db
        .select({
          lessonId: lessonProgress.lessonId,
          currentPage: lessonProgress.currentPage,
          position: lessonProgress.position,
          openedAt: lessonProgress.openedAt,
        })
        .from(lessonProgress)
        .where(eq(lessonProgress.userId, userId))
        .all(),
      dictionaries: findDictionaries(userId),
      words: db
        .select(wordColumns)
        .from(words)
        .where(and(eq(words.userId, userId), since && gte(words.updatedAt, since)))
        .all(),
      wordCount: db
        .select({ count: count() })
        .from(words)
        .where(eq(words.userId, userId))
        .get()!.count,
    };
  });
}

/** The texts of the user's lessons among `ids` */
export function getTexts(userId: string, ids: string[]) {
  return db
    .select({
      id: lessons.id,
      textContent: lessons.textContent,
      updatedAt: lessons.updatedAt,
    })
    .from(lessons)
    .innerJoin(collections, eq(collections.id, lessons.collectionId))
    .where(and(eq(collections.userId, userId), isOneOf(lessons.id, ids)))
    .all();
}
