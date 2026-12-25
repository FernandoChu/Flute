import { eq, sql } from "drizzle-orm";
import { db } from "../db.js";
import { lessons } from "../schema.js";

/** The position after the last lesson of a collection. */
export function nextPosition(collectionId: string): number {
  return db
    .select({ next: sql<number>`coalesce(max(${lessons.position}), -1) + 1` })
    .from(lessons)
    .where(eq(lessons.collectionId, collectionId))
    .get()!.next;
}

/** Add a lesson to the end of a collection. */
export function addLesson(collectionId: string, title: string, textContent: string) {
  return db
    .insert(lessons)
    .values({ collectionId, title, textContent, position: nextPosition(collectionId) })
    .returning()
    .get();
}
