import type { Grade } from "ts-fsrs";
import { eq } from "drizzle-orm";
import { db } from "../db.js";
import { wordReviews } from "../schema.js";
import { cardToDb, dbToCard, scheduleReview } from "./srs.service.js";

type Review = typeof wordReviews.$inferSelect;

function save(review: Review, changes: Partial<Review>): Review {
  return db
    .update(wordReviews)
    .set(changes)
    .where(eq(wordReviews.id, review.id))
    .returning()
    .get();
}

/** Schedule the next review, and keep the old schedule for `undoRating`. */
export function rateReview(review: Review, rating: Grade): Review {
  const before = cardToDb(dbToCard(review));
  const { card } = scheduleReview(dbToCard(review), rating);
  return save(review, {
    ...cardToDb(card),
    previous: {
      ...before,
      due: before.due.toISOString(),
      lastReview: before.lastReview?.toISOString() ?? null,
    },
  });
}

/** Put back the schedule from before the last rating. Null if there is none. */
export function undoRating(review: Review): Review | null {
  const { previous } = review;
  if (!previous) return null;
  return save(review, {
    ...previous,
    due: new Date(previous.due),
    lastReview: previous.lastReview ? new Date(previous.lastReview) : null,
    previous: null,
  });
}
