import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db, transaction } from "../db.js";
import { collections, languages, lessons, words } from "../schema.js";
import { requireAuth } from "../middleware/auth.js";
import { assertOwnership, NotFoundError, ForbiddenError } from "../services/authorization.js";
import { parseFile, type ParsedLesson } from "../services/file-parser.js";
import { removeLessonAudio } from "../services/uploads.js";
import { AppError } from "../middleware/errorHandler.js";
import { tokenize, normalizeWord, SUPPORTED_FILE_TYPES } from "shared";

const router = Router();
router.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  defParamCharset: "utf8", // file names become lesson titles
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB, for illustrated epubs
  fileFilter: (_req, file, cb) => {
    const allowed: readonly string[] = SUPPORTED_FILE_TYPES;
    const ext = "." + file.originalname.toLowerCase().split(".").pop();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new AppError(`Unsupported file type: ${ext}`, 400));
    }
  },
});

function handleServiceError(err: unknown, res: Response, next: NextFunction) {
  if (err instanceof NotFoundError) {
    res.status(err.status).json({ error: { message: err.message } });
    return;
  }
  if (err instanceof ForbiddenError) {
    res.status(err.status).json({ error: { message: err.message } });
    return;
  }
  next(err);
}

/** The position after the last lesson of a collection. */
function nextPosition(collectionId: string): number {
  return db
    .select({ next: sql<number>`coalesce(max(${lessons.position}), -1) + 1` })
    .from(lessons)
    .where(eq(lessons.collectionId, collectionId))
    .get()!.next;
}

// GET /api/collections/:collectionId/lessons
router.get(
  "/collections/:collectionId/lessons",
  async (req: Request<{ collectionId: string }>, res: Response, next: NextFunction) => {
    try {
      const collectionId = req.params.collectionId;
      assertOwnership(req.user.id, "collection", collectionId);

      const found = db
        .select({
          id: lessons.id,
          title: lessons.title,
          position: lessons.position,
          audioUrl: lessons.audioUrl,
          textContent: lessons.textContent,
          createdAt: lessons.createdAt,
          updatedAt: lessons.updatedAt,
        })
        .from(lessons)
        .where(eq(lessons.collectionId, collectionId))
        .orderBy(asc(lessons.position))
        .all();

      // Unique normalized terms of each lesson
      const lessonTerms = found.map((lesson) => {
        const tokens = tokenize(lesson.textContent);
        const terms = new Set<string>();
        for (const t of tokens) {
          if (t.isWord) {
            terms.add(normalizeWord(t.text));
          }
        }
        return terms;
      });

      // The user's whole vocabulary in the language of the collection
      const vocabulary = db
        .select({ term: words.term, status: words.status })
        .from(words)
        .innerJoin(collections, eq(collections.sourceLanguageId, words.languageId))
        .where(and(eq(collections.id, collectionId), eq(words.userId, req.user.id)))
        .all();
      const wordStatusMap = new Map(vocabulary.map((w) => [w.term, w.status]));

      // Build response with status counts (excluding textContent)
      const data = found.map((lesson, i) => {
        const terms = lessonTerms[i];
        const statusCounts: Record<number, number> = {
          0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0,
        };
        for (const term of terms) {
          const status = wordStatusMap.get(term) ?? 0; // unknown = New
          statusCounts[status]++;
        }
        const { textContent: _, ...rest } = lesson;
        return { ...rest, statusCounts };
      });

      res.json({ data });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// POST /api/collections/:collectionId/lessons
router.post(
  "/collections/:collectionId/lessons",
  async (req: Request<{ collectionId: string }>, res: Response, next: NextFunction) => {
    try {
      const collectionId = req.params.collectionId;
      assertOwnership(req.user.id, "collection", collectionId);

      const { title, textContent } = req.body;

      if (!title?.trim()) {
        res.status(400).json({ error: { message: "Title is required" } });
        return;
      }
      if (!textContent?.trim()) {
        res.status(400).json({ error: { message: "Text content is required" } });
        return;
      }


      const lesson = db
        .insert(lessons)
        .values({
          collectionId,
          title: title.trim(),
          textContent: textContent.trim(),
          position: nextPosition(collectionId),
        })
        .returning()
        .get();
      res.status(201).json({ data: lesson });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// POST /api/collections/:collectionId/lessons/upload
router.post(
  "/collections/:collectionId/lessons/upload",
  upload.single("file"),
  async (req: Request<{ collectionId: string }>, res: Response, next: NextFunction) => {
    try {
      const collectionId = req.params.collectionId;
      assertOwnership(req.user.id, "collection", collectionId);

      if (!req.file) {
        res.status(400).json({ error: { message: "No file uploaded" } });
        return;
      }

      let parsed: ParsedLesson[];
      try {
        parsed = await parseFile(req.file.buffer, req.file.originalname);
      } catch (err) {
        console.error("[IMPORT]", err);
        throw new AppError("Could not read this file. It may be damaged or protected.", 400);
      }
      parsed = parsed.filter((p) => p.textContent.trim());
      if (parsed.length === 0) {
        throw new AppError("No text found in this file.", 400);
      }

      const created = transaction(() => {
        const first = nextPosition(collectionId);
        return parsed.map(({ title, textContent }, i) =>
          db
            .insert(lessons)
            .values({ collectionId, title, textContent, position: first + i })
            .returning()
            .get(),
        );
      });

      res.status(201).json({ data: created });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// GET /api/lessons/:id
router.get(
  "/lessons/:id",
  async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id;
      assertOwnership(req.user.id, "lesson", id);

      const sourceLanguages = alias(languages, "source_languages");
      const targetLanguages = alias(languages, "target_languages");
      const { lesson, collection, sourceLanguage, targetLanguage } = db
        .select({
          lesson: lessons,
          collection: {
            id: collections.id,
            title: collections.title,
            sourceLanguageId: collections.sourceLanguageId,
            targetLanguageId: collections.targetLanguageId,
          },
          sourceLanguage: { code: sourceLanguages.code },
          targetLanguage: { code: targetLanguages.code },
        })
        .from(lessons)
        .innerJoin(collections, eq(collections.id, lessons.collectionId))
        .innerJoin(sourceLanguages, eq(sourceLanguages.id, collections.sourceLanguageId))
        .innerJoin(targetLanguages, eq(targetLanguages.id, collections.targetLanguageId))
        .where(eq(lessons.id, id))
        .get()!;
      const siblings = db
        .select({ id: lessons.id, title: lessons.title, position: lessons.position })
        .from(lessons)
        .where(eq(lessons.collectionId, collection.id))
        .orderBy(asc(lessons.position))
        .all();

      res.json({
        data: {
          ...lesson,
          collection: { ...collection, sourceLanguage, targetLanguage, lessons: siblings },
        },
      });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// PUT /api/lessons/:id
router.put(
  "/lessons/:id",
  async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id;
      assertOwnership(req.user.id, "lesson", id);

      const { title, textContent, position } = req.body;
      const lesson = db
        .update(lessons)
        .set({
          ...(title?.trim() && { title: title.trim() }),
          ...(textContent?.trim() && { textContent: textContent.trim() }),
          ...(position !== undefined && { position: Number(position) }),
          updatedAt: new Date(),
        })
        .where(eq(lessons.id, id))
        .returning()
        .get();
      res.json({ data: lesson });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// DELETE /api/lessons/:id
router.delete(
  "/lessons/:id",
  async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id;
      assertOwnership(req.user.id, "lesson", id);
      db.delete(lessons).where(eq(lessons.id, id)).run();
      await removeLessonAudio(req.user.id, id);
      res.json({ data: { success: true } });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

export default router;
