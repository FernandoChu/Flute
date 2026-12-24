import { Router, Request, Response, NextFunction } from "express";
import { requireAuth } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import { and, eq } from "drizzle-orm";
import { db } from "../db.js";
import { translationCache } from "../schema.js";
import { getUserProvider } from "../services/translation/user-provider.js";
import { withUsageLimit } from "../services/usage/usage.service.js";

const router = Router();
router.use(requireAuth);
router.use(rateLimit);

// POST /api/translate/word
router.post(
  "/word",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { term, sourceLang, targetLang, provider: preferredProvider } = req.body;

      if (!term || !sourceLang || !targetLang) {
        res.status(400).json({
          error: { message: "term, sourceLang, and targetLang are required" },
        });
        return;
      }

      // Check cache first
      const cached = db
        .select({ translation: translationCache.translation })
        .from(translationCache)
        .where(
          and(
            eq(translationCache.sourceLang, sourceLang),
            eq(translationCache.targetLang, targetLang),
            eq(translationCache.term, term.toLowerCase()),
          ),
        )
        .limit(1)
        .get();

      if (cached) {
        res.json({ data: { translation: cached.translation, cached: true } });
        return;
      }

      const translationProvider = getUserProvider(req.user.id, preferredProvider);
      if (!translationProvider) {
        res.status(400).json({
          error: { message: "No translation API key configured. Add one in Settings." },
        });
        return;
      }

      const result = await withUsageLimit(
        req.user.id,
        translationProvider.name,
        term,
        () => translationProvider.translateWord(term, sourceLang, targetLang),
      );

      // Cache the result
      if (result.translation) {
        db.insert(translationCache)
          .values({
            sourceLang,
            targetLang,
            term: term.toLowerCase(),
            provider: translationProvider.name,
            translation: result.translation,
          })
          .onConflictDoUpdate({
            target: [
              translationCache.sourceLang,
              translationCache.targetLang,
              translationCache.term,
              translationCache.provider,
            ],
            set: { translation: result.translation },
          })
          .run();
      }

      res.json({ data: { translation: result.translation, cached: false } });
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

// POST /api/translate/sentence
router.post(
  "/sentence",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { sentence, sourceLang, targetLang, provider: preferredProvider } = req.body;

      if (!sentence || !sourceLang || !targetLang) {
        res.status(400).json({
          error: { message: "sentence, sourceLang, and targetLang are required" },
        });
        return;
      }

      const translationProvider = getUserProvider(req.user.id, preferredProvider);
      if (!translationProvider) {
        res.status(400).json({
          error: { message: "No translation API key configured. Add one in Settings." },
        });
        return;
      }

      const result = await withUsageLimit(
        req.user.id,
        translationProvider.name,
        sentence,
        () =>
          translationProvider.translateSentence(sentence, sourceLang, targetLang),
      );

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

export default router;
