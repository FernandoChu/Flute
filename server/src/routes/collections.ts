import { Router, Request, Response, NextFunction } from "express";
import { desc, eq, getTableColumns, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { db } from "../db.js";
import { collections, languages, lessons } from "../schema.js";
import { requireAuth } from "../middleware/auth.js";
import { assertOwnership, NotFoundError, ForbiddenError } from "../services/authorization.js";
import { removeLessonAudio } from "../services/uploads.js";

const router = Router();
router.use(requireAuth);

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

const sourceLanguages = alias(languages, "source_languages");
const targetLanguages = alias(languages, "target_languages");

/** Collections with their languages and number of lessons, latest first. */
function findCollections(where: SQL) {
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

// GET /api/collections
router.get("/", (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ data: findCollections(eq(collections.userId, req.user.id)) });
  } catch (err) {
    next(err);
  }
});

// POST /api/collections
router.post("/", (req: Request, res: Response, next: NextFunction) => {
  const { title, sourceLanguageId, targetLanguageId } = req.body;

  if (!title?.trim()) {
    res.status(400).json({ error: { message: "Title is required" } });
    return;
  }
  if (!sourceLanguageId || !targetLanguageId) {
    res.status(400).json({ error: { message: "Source and target languages are required" } });
    return;
  }

  try {
    const { id } = db
      .insert(collections)
      .values({
        userId: req.user.id,
        title: title.trim(),
        sourceLanguageId: Number(sourceLanguageId),
        targetLanguageId: Number(targetLanguageId),
      })
      .returning({ id: collections.id })
      .get();
    res.status(201).json({ data: findCollections(eq(collections.id, id))[0] });
  } catch (err) {
    next(err);
  }
});

// PUT /api/collections/:id
router.put("/:id", (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id;
    assertOwnership(req.user.id, "collection", id);

    const { title, sourceLanguageId, targetLanguageId } = req.body;
    db.update(collections)
      .set({
        ...(title?.trim() && { title: title.trim() }),
        ...(sourceLanguageId && { sourceLanguageId: Number(sourceLanguageId) }),
        ...(targetLanguageId && { targetLanguageId: Number(targetLanguageId) }),
        updatedAt: new Date(),
      })
      .where(eq(collections.id, id))
      .run();
    res.json({ data: findCollections(eq(collections.id, id))[0] });
  } catch (err) {
    handleServiceError(err, res, next);
  }
});

// DELETE /api/collections/:id
router.delete("/:id", async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
  try {
    const id = req.params.id;
    assertOwnership(req.user.id, "collection", id);
    const deleted = db
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.collectionId, id))
      .all();
    db.delete(collections).where(eq(collections.id, id)).run();
    await Promise.all(deleted.map((l) => removeLessonAudio(req.user.id, l.id)));
    res.json({ data: { success: true } });
  } catch (err) {
    handleServiceError(err, res, next);
  }
});

export default router;
