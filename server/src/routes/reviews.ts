import { Router, Request, Response, NextFunction } from "express";
import type { Grade } from "ts-fsrs";
import { WordStatus } from "shared";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { prisma } from "../index.js";
import {
  Rating,
  dbToCard,
  cardToDb,
  scheduleReview,
  previewRatings,
  formatInterval,
} from "../services/srs.service.js";
import { getUserProvider } from "../services/translation/user-provider.js";
import { withUsageLimit } from "../services/usage/usage.service.js";

const router = Router();
router.use(requireAuth);

/** Reviews that are due. Ignored words are left out unless asked for. */
function dueWhere(userId: string, languageId?: number, wordStatus?: number) {
  return {
    word: {
      userId,
      ...(languageId && { languageId }),
      status: wordStatus ?? { not: WordStatus.Ignored },
    },
    due: { lte: new Date() },
  };
}

// GET /api/reviews/due?languageId&wordStatus&limit=20
router.get("/due", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const languageId = req.query.languageId ? Number(req.query.languageId) : undefined;
    const wordStatus = req.query.wordStatus !== undefined && req.query.wordStatus !== "" ? Number(req.query.wordStatus) : undefined;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));

    const where = dueWhere(req.user.id, languageId, wordStatus);

    const reviews = await prisma.wordReview.findMany({
      where,
      include: {
        word: {
          select: {
            id: true,
            term: true,
            translation: true,
            status: true,
            notes: true,
            contextSentence: true,
            contextSentenceTranslation: true,
            languageId: true,
            language: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: { due: "asc" },
      take: limit,
    });

    res.json({ data: reviews });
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

    const count = await prisma.wordReview.count({ where });
    res.json({ data: { count } });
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

      // Verify ownership
      const review = await prisma.wordReview.findUnique({
        where: { wordId },
        include: { word: { select: { userId: true } } },
      });

      if (!review) {
        res.status(404).json({ error: { message: "Review not found" } });
        return;
      }
      if (review.word.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      const card = dbToCard(review);
      const result = scheduleReview(card, Number(rating) as Grade);
      const dbData = cardToDb(result.card);

      const updated = await prisma.wordReview.update({
        where: { wordId },
        data: dbData,
        include: {
          word: {
            select: {
              id: true,
              term: true,
              translation: true,
              status: true,
            },
          },
        },
      });

      res.json({
        data: {
          review: updated,
          nextDue: result.card.due,
          interval: formatInterval(result.card.due),
        },
      });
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

      const review = await prisma.wordReview.findUnique({
        where: { wordId },
        include: { word: { select: { userId: true } } },
      });

      if (!review) {
        res.status(404).json({ error: { message: "Review not found" } });
        return;
      }
      if (review.word.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      const card = dbToCard(review);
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

      const word = await prisma.word.findUnique({
        where: { id: wordId },
        include: { language: { select: { code: true } } },
      });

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

      const nativeLang = await prisma.language.findUnique({
        where: { id: req.user.nativeLanguageId },
        select: { code: true },
      });
      if (!nativeLang) {
        res.status(400).json({ error: { message: "Native language not found" } });
        return;
      }

      const provider = await getUserProvider(req.user.id);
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

      const updated = await prisma.word.update({
        where: { id: wordId },
        data: { contextSentenceTranslation: result.translation },
        select: { contextSentenceTranslation: true },
      });

      res.json({ data: { translation: updated.contextSentenceTranslation } });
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
      const count = Math.min(10, Math.max(1, Number(req.query.count) || 3));

      if (!wordId) {
        res.status(400).json({ error: { message: "wordId is required" } });
        return;
      }

      const word = await prisma.word.findUnique({
        where: { id: wordId },
        select: { userId: true, languageId: true, translation: true },
      });

      if (!word || word.userId !== req.user.id) {
        res.status(404).json({ error: { message: "Word not found" } });
        return;
      }

      // Other translations from the same language, without repeats of the
      // correct answer or of each other
      const candidates = await prisma.word.findMany({
        where: {
          userId: req.user.id,
          languageId: word.languageId,
          id: { not: wordId },
          translation: { not: null },
        },
        select: { id: true, translation: true },
      });
      const seen = new Set(["", word.translation?.trim().toLowerCase()]);
      const distractors: typeof candidates = [];
      while (distractors.length < count && candidates.length > 0) {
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
