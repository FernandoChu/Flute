import { Router, Request, Response, NextFunction } from "express";
import type { Grade } from "ts-fsrs";
import { and, asc, count, eq, getTableColumns, isNotNull, lte, ne } from "drizzle-orm";
import { WordStatus } from "shared";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { db } from "../db.js";
import { languages, wordReviews, words } from "../schema.js";
import {
  Rating,
  dbToCard,
  previewRatings,
  formatInterval,
} from "../services/srs.service.js";
import { rateReview, undoRating } from "../services/review.service.js";
import { getUserProvider } from "../services/translation/user-provider.js";
import { withUsageLimit } from "../services/usage/usage.service.js";

const router = Router();
router.use(requireAuth);

/** Reviews that are due. Ignored words are left out unless asked for. */
function dueWhere(userId: string, languageId?: number, wordStatus?: number) {
  return and(
    eq(words.userId, userId),
    languageId ? eq(words.languageId, languageId) : undefined,
    wordStatus === undefined
      ? ne(words.status, WordStatus.Ignored)
      : eq(words.status, wordStatus),
    lte(wordReviews.due, new Date()),
  );
}

/** A word's review card, and the user it belongs to. */
function findReview(wordId: string) {
  return db
    .select({ card: wordReviews, userId: words.userId })
    .from(wordReviews)
    .innerJoin(words, eq(words.id, wordReviews.wordId))
    .where(eq(wordReviews.wordId, wordId))
    .get();
}

// GET /api/reviews/due?languageId&wordStatus&limit=20
router.get("/due", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const languageId = req.query.languageId ? Number(req.query.languageId) : undefined;
    const wordStatus = req.query.wordStatus !== undefined && req.query.wordStatus !== "" ? Number(req.query.wordStatus) : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

    const where = dueWhere(req.user.id, languageId, wordStatus);

    const reviews = db
      .select({
        review: wordReviews,
        word: {
          id: words.id,
          term: words.term,
          translation: words.translation,
          status: words.status,
          notes: words.notes,
          contextSentence: words.contextSentence,
          contextSentenceTranslation: words.contextSentenceTranslation,
          languageId: words.languageId,
        },
        language: { code: languages.code, name: languages.name },
      })
      .from(wordReviews)
      .innerJoin(words, eq(words.id, wordReviews.wordId))
      .innerJoin(languages, eq(languages.id, words.languageId))
      .where(where)
      .orderBy(asc(wordReviews.due))
      .limit(limit)
      .all();

    res.json({
      data: reviews.map(({ review, word, language }) => ({
        ...review,
        word: { ...word, language },
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/reviews/due/count
router.get("/due/count", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const languageId = req.query.languageId ? Number(req.query.languageId) : undefined;
    const wordStatus = req.query.wordStatus !== undefined && req.query.wordStatus !== "" ? Number(req.query.wordStatus) : undefined;

    const where = dueWhere(req.user.id, languageId, wordStatus);

    const due = db
      .select({ count: count() })
      .from(wordReviews)
      .innerJoin(words, eq(words.id, wordReviews.wordId))
      .where(where)
      .get()!;
    res.json({ data: due });
  } catch (err) {
    next(err);
  }
});

// POST /api/reviews/:wordId — { rating: 1|2|3|4 }
router.post(
  "/:wordId",
  async (req: Request<{ wordId: string }>, res: Response, next: NextFunction) => {
    try {
      const { wordId } = req.params;
      const { rating } = req.body;

      if (!rating || ![1, 2, 3, 4].includes(Number(rating))) {
        res.status(400).json({
          error: { message: "rating is required (1=Again, 2=Hard, 3=Good, 4=Easy)" },
        });
        return;
      }

      const review = findReview(wordId);

      if (!review) {
        res.status(404).json({ error: { message: "Review not found" } });
        return;
      }
      if (review.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      const updated = rateReview(review.card, Number(rating) as Grade);
      const word = db
        .select({
          id: words.id,
          term: words.term,
          translation: words.translation,
          status: words.status,
        })
        .from(words)
        .where(eq(words.id, wordId))
        .get();

      res.json({
        data: {
          review: { ...updated, word },
          nextDue: updated.due,
          interval: formatInterval(updated.due),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/reviews/:wordId/undo — take back the last rating
router.post(
  "/:wordId/undo",
  async (req: Request<{ wordId: string }>, res: Response, next: NextFunction) => {
    try {
      const review = findReview(req.params.wordId);
      if (!review) {
        res.status(404).json({ error: { message: "Review not found" } });
        return;
      }
      if (review.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      const restored = undoRating(review.card);
      if (!restored) {
        res.status(409).json({ error: { message: "There is no rating to undo" } });
        return;
      }
      res.json({ data: restored });
    } catch (err) {
      next(err);
    }
  },
);

// GET /api/reviews/preview/:wordId
router.get(
  "/preview/:wordId",
  async (req: Request<{ wordId: string }>, res: Response, next: NextFunction) => {
    try {
      const { wordId } = req.params;

      const review = findReview(wordId);

      if (!review) {
        res.status(404).json({ error: { message: "Review not found" } });
        return;
      }
      if (review.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      const card = dbToCard(review.card);
      const results = previewRatings(card);

      const preview = {
        [Rating.Again]: formatInterval(results[Rating.Again].card.due),
        [Rating.Hard]: formatInterval(results[Rating.Hard].card.due),
        [Rating.Good]: formatInterval(results[Rating.Good].card.due),
        [Rating.Easy]: formatInterval(results[Rating.Easy].card.due),
      };

      res.json({ data: preview });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/reviews/:wordId/translate-context — translate word.contextSentence into user's native language, persist, and return it
router.post(
  "/:wordId/translate-context",
  rateLimit,
  async (req: Request<{ wordId: string }>, res: Response, next: NextFunction) => {
    try {
      const { wordId } = req.params;

      const word = db
        .select({ ...getTableColumns(words), language: { code: languages.code } })
        .from(words)
        .innerJoin(languages, eq(languages.id, words.languageId))
        .where(eq(words.id, wordId))
        .get();

      if (!word) {
        res.status(404).json({ error: { message: "Word not found" } });
        return;
      }
      if (word.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }
      if (!word.contextSentence) {
        res.status(400).json({ error: { message: "Word has no context sentence" } });
        return;
      }

      if (word.contextSentenceTranslation) {
        res.json({ data: { translation: word.contextSentenceTranslation } });
        return;
      }

      if (!req.user.nativeLanguageId) {
        res.status(400).json({
          error: { message: "Native language not set. Configure it in Settings." },
        });
        return;
      }

      const nativeLang = db
        .select({ code: languages.code })
        .from(languages)
        .where(eq(languages.id, req.user.nativeLanguageId))
        .get();
      if (!nativeLang) {
        res.status(400).json({ error: { message: "Native language not found" } });
        return;
      }

      const provider = getUserProvider(req.user.id);
      if (!provider) {
        res.status(400).json({
          error: { message: "No translation API key configured. Add one in Settings." },
        });
        return;
      }

      const sentence = word.contextSentence;
      const result = await withUsageLimit(
        req.user.id,
        provider.name,
        sentence,
        () =>
          provider.translateSentence(
            sentence,
            word.language.code,
            nativeLang.code,
          ),
      );

      db.update(words)
        .set({ contextSentenceTranslation: result.translation })
        .where(eq(words.id, wordId))
        .run();

      res.json({ data: { translation: result.translation } });
    } catch (err: any) {
      if (err.response?.status === 401 || err.response?.status === 403) {
        res.status(400).json({
          error: { message: "Translation API key is invalid or expired. Update it in Settings." },
        });
        return;
      }
      next(err);
    }
  },
);

// GET /api/reviews/distractors?wordId&count=3
router.get(
  "/distractors",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const wordId = req.query.wordId as string;
      const wanted = Math.min(10, Math.max(1, Number(req.query.count) || 3));

      if (!wordId) {
        res.status(400).json({ error: { message: "wordId is required" } });
        return;
      }

      const word = db.select().from(words).where(eq(words.id, wordId)).get();

      if (!word || word.userId !== req.user.id) {
        res.status(404).json({ error: { message: "Word not found" } });
        return;
      }

      // Other translations from the same language, without repeats of the
      // correct answer or of each other
      const candidates = db
        .select({ id: words.id, translation: words.translation })
        .from(words)
        .where(
          and(
            eq(words.userId, req.user.id),
            eq(words.languageId, word.languageId),
            ne(words.id, wordId),
            isNotNull(words.translation),
          ),
        )
        .all();
      const seen = new Set(["", word.translation?.trim().toLowerCase()]);
      const distractors: typeof candidates = [];
      while (distractors.length < wanted && candidates.length > 0) {
        const i = Math.floor(Math.random() * candidates.length);
        const [candidate] = candidates.splice(i, 1);
        const key = candidate.translation!.trim().toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        distractors.push(candidate);
      }

      res.json({ data: distractors });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
