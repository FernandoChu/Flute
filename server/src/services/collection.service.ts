import { desc, eq, getTableColumns, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db } from "../db.js";
import { collections, languages, lessons } from "../schema.js";

const sourceLanguages = alias(languages, "source_languages");
const targetLanguages = alias(languages, "target_languages");

/** Collections with their languages and number of lessons, latest first. */
export function findCollections(where: SQL) {
  return db
    .select({
      ...getTableColumns(collections),
      sourceLanguage: sourceLanguages,
      targetLanguage: targetLanguages,
      _count: {
        lessons: sql<number>`(SELECT count(*) FROM ${lessons} WHERE ${lessons.collectionId} = ${collections.id})`,
      },
    })
    .from(collections)
    .innerJoin(sourceLanguages, eq(sourceLanguages.id, collections.sourceLanguageId))
    .innerJoin(targetLanguages, eq(targetLanguages.id, collections.targetLanguageId))
    .where(where)
    .orderBy(desc(collections.updatedAt))
    .all();
}
