import { Router, Request, Response, NextFunction } from "express";
import { requireAuth } from "../middleware/auth.js";
import { and, eq } from "drizzle-orm";
import { db, isOneOf } from "../db.js";
import { words } from "../schema.js";
import { AppError } from "../middleware/errorHandler.js";
import { normalizeWord, WordStatus } from "shared";
import {
  getUserWords,
  createWord,
  updateWord,
  batchUpdateStatus,
  markNewWordsKnown,
  unmarkKnown,
} from "../services/word.service.js";

const router = Router();
router.use(requireAuth);

function parseStatus(value: unknown): number {
  const status = Number(value);
  if (value === null || WordStatus[status] === undefined) {
    throw new AppError("Invalid status", 400);
  }
  return status;
}

// GET /api/words?languageId=X
router.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const languageId = Number(req.query.languageId);
    if (!languageId) {
      res.status(400).json({ error: { message: "languageId is required" } });
      return;
    }

    res.json({ data: getUserWords(req.user.id, languageId) });
  } catch (err) {
    next(err);
  }
});

// POST /api/words
router.post("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      languageId,
      term,
      translation,
      status,
      notes,
      contextSentence,
      contextSentenceTranslation,
    } = req.body;

    if (!languageId || !term?.trim()) {
      res
        .status(400)
        .json({ error: { message: "languageId and term are required" } });
      return;
    }

    const word = createWord({
      userId: req.user.id,
      languageId: Number(languageId),
      term: normalizeWord(term),
      translation,
      status: status !== undefined ? parseStatus(status) : undefined,
      notes,
      contextSentence,
      contextSentenceTranslation,
    });

    res.status(201).json({ data: word });
  } catch (err) {
    next(err);
  }
});

// POST /api/words/mark-known — { languageId, words: [{ term, contextSentence? }] }
router.post(
  "/mark-known",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { languageId, words: seen } = req.body;
      if (!languageId || !Array.isArray(seen)) {
        res
          .status(400)
          .json({ error: { message: "languageId and words are required" } });
        return;
      }

      const byTerm = new Map<string, { term: string; contextSentence?: string }>();
      for (const w of seen) {
        const term = typeof w?.term === "string" ? normalizeWord(w.term) : "";
        if (term) byTerm.set(term, { term, contextSentence: w.contextSentence });
      }

      const saved = markNewWordsKnown(
        req.user.id,
        Number(languageId),
        [...byTerm.values()],
      );
      res.json({ data: saved });
    } catch (err) {
      next(err);
    }
  },
);

// POST /api/words/unmark-known — undo mark-known: { created: ids, updated: ids }
router.post(
  "/unmark-known",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { created, updated } = req.body;
      if (!Array.isArray(created) || !Array.isArray(updated)) {
        res
          .status(400)
          .json({ error: { message: "created and updated are required" } });
        return;
      }
      res.json({ data: unmarkKnown(req.user.id, { created, updated }) });
    } catch (err) {
      next(err);
    }
  },
);

// PUT /api/words/:id
router.put(
  "/:id",
  async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id;

      // Verify ownership
      const existing = db
        .select({ userId: words.userId })
        .from(words)
        .where(eq(words.id, id))
        .get();
      if (!existing) {
        res.status(404).json({ error: { message: "Word not found" } });
        return;
      }
      if (existing.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      const {
        translation,
        status,
        notes,
        contextSentence,
        contextSentenceTranslation,
      } = req.body;
      const word = updateWord(id, {
        translation,
        status: status !== undefined ? parseStatus(status) : undefined,
        notes,
        contextSentence,
        contextSentenceTranslation,
      });

      res.json({ data: word });
    } catch (err) {
      next(err);
    }
  },
);

// PATCH /api/words/batch-status
router.patch(
  "/batch-status",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { wordIds, status } = req.body;

      if (!Array.isArray(wordIds) || wordIds.length === 0) {
        res
          .status(400)
          .json({ error: { message: "wordIds array is required" } });
        return;
      }
      if (status === undefined) {
        res.status(400).json({ error: { message: "status is required" } });
        return;
      }

      const result = batchUpdateStatus(
        req.user.id,
        wordIds,
        parseStatus(status),
      );
      res.json({ data: result });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/words/all?languageId — all words, or all in one language
router.delete(
  "/all",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { languageId } = req.query;
      const deleted = db
        .delete(words)
        .where(
          and(
            eq(words.userId, req.user.id),
            languageId === undefined ? undefined : eq(words.languageId, Number(languageId)),
          ),
        )
        .returning({ id: words.id })
        .all();
      res.json({ data: { deleted: deleted.length } });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/words/batch
router.delete(
  "/batch",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { wordIds } = req.body;

      if (!Array.isArray(wordIds) || wordIds.length === 0) {
        res
          .status(400)
          .json({ error: { message: "wordIds array is required" } });
        return;
      }

      const deleted = db
        .delete(words)
        .where(and(isOneOf(words.id, wordIds), eq(words.userId, req.user.id)))
        .returning({ id: words.id })
        .all();

      res.json({ data: { deleted: deleted.length } });
    } catch (err) {
      next(err);
    }
  },
);

// DELETE /api/words/:id
router.delete(
  "/:id",
  async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      const id = req.params.id;

      const existing = db
        .select({ userId: words.userId })
        .from(words)
        .where(eq(words.id, id))
        .get();
      if (!existing) {
        res.status(404).json({ error: { message: "Word not found" } });
        return;
      }
      if (existing.userId !== req.user.id) {
        res.status(403).json({ error: { message: "Forbidden" } });
        return;
      }

      db.delete(words).where(eq(words.id, id)).run();
      res.json({ data: { success: true } });
    } catch (err) {
      next(err);
    }
  },
);

export default router;
