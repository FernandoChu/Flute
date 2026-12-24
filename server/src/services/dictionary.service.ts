import { asc, eq } from "drizzle-orm";
import { db } from "../db.js";
import { dictionaryUrls } from "../schema.js";

export function findDictionaries(userId: string) {
  return db
    .select()
    .from(dictionaryUrls)
    .where(eq(dictionaryUrls.userId, userId))
    .orderBy(asc(dictionaryUrls.languageId), asc(dictionaryUrls.position))
    .all();
}
