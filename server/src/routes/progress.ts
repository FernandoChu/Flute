import { Router, Request, Response, NextFunction } from "express";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db } from "../db.js";
import { collections, languages, lessonProgress, lessons } from "../schema.js";
import { requireAuth } from "../middleware/auth.js";
import {
  assertOwnership,
  NotFoundError,
  ForbiddenError,
} from "../services/authorization.js";

const router = Router();
router.use(requireAuth);

function handleServiceError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof NotFoundError || err instanceof ForbiddenError) {
    res.status(err.status).json({ error: { message: err.message } });
    return;
  }
  next(err);
}

// PUT /api/lessons/:id/progress — upsert reading progress for current user
router.put(
  "/lessons/:id/progress",
  async (
    req: Request<{ id: string }, unknown, { currentPage?: unknown; position?: unknown }>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const lessonId = req.params.id;
      assertOwnership(req.user.id, "lesson", lessonId);

      const parse = (raw: unknown) =>
        typeof raw === "number" && Number.isFinite(raw) && raw >= 0
          ? Math.floor(raw)
          : null;
      const currentPage = parse(req.body?.currentPage) ?? 0;
      const position = parse(req.body?.position);

      const progress = db
        .insert(lessonProgress)
        .values({ userId: req.user.id, lessonId, currentPage, position })
        .onConflictDoUpdate({
          target: [lessonProgress.userId, lessonProgress.lessonId],
          set: { currentPage, position, openedAt: new Date() },
        })
        .returning()
        .get();

      res.json({ data: progress });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// GET /api/lessons/:id/progress — current user's progress for a lesson
router.get(
  "/lessons/:id/progress",
  async (
    req: Request<{ id: string }>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      const lessonId = req.params.id;
      assertOwnership(req.user.id, "lesson", lessonId);

      const progress = db
        .select()
        .from(lessonProgress)
        .where(
          and(eq(lessonProgress.userId, req.user.id), eq(lessonProgress.lessonId, lessonId)),
        )
        .get();

      res.json({ data: progress ?? null });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// GET /api/progress/recent — most recently opened lesson with collection
router.get(
  "/progress/recent",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const sourceLanguages = alias(languages, "source_languages");
      const targetLanguages = alias(languages, "target_languages");
      const recent = db
        .select({
          progress: lessonProgress,
          lesson: lessons,
          collection: { id: collections.id, title: collections.title },
          sourceLanguage: sourceLanguages,
          targetLanguage: targetLanguages,
        })
        .from(lessonProgress)
        .innerJoin(lessons, eq(lessons.id, lessonProgress.lessonId))
        .innerJoin(collections, eq(collections.id, lessons.collectionId))
        .innerJoin(sourceLanguages, eq(sourceLanguages.id, collections.sourceLanguageId))
        .innerJoin(targetLanguages, eq(targetLanguages.id, collections.targetLanguageId))
        .where(eq(lessonProgress.userId, req.user.id))
        .orderBy(desc(lessonProgress.openedAt))
        .limit(1)
        .get();

      if (!recent) {
        res.json({ data: null });
        return;
      }

      // Build a short preview from the lesson text (collapsed whitespace)
      const PREVIEW_LIMIT = 180;
      const collapsed = recent.lesson.textContent.replace(/\s+/g, " ").trim();
      const preview =
        collapsed.length > PREVIEW_LIMIT
          ? collapsed.slice(0, PREVIEW_LIMIT).trimEnd() + "…"
          : collapsed;

      res.json({
        data: {
          currentPage: recent.progress.currentPage,
          openedAt: recent.progress.openedAt,
          lesson: {
            id: recent.lesson.id,
            title: recent.lesson.title,
            position: recent.lesson.position,
            audioUrl: recent.lesson.audioUrl,
            preview,
            collection: {
              ...recent.collection,
              sourceLanguage: recent.sourceLanguage,
              targetLanguage: recent.targetLanguage,
            },
          },
        },
      });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

export default router;
