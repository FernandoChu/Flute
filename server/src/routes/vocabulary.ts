import { Router, Request, Response, NextFunction } from "express";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { normalizeWord, WordStatus } from "shared";
import { requireAuth } from "../middleware/auth.js";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableColumns,
  like,
  lte,
  ne,
  or,
} from "drizzle-orm";
import { db } from "../db.js";
import { languages, wordReviews, words } from "../schema.js";

const router = Router();
router.use(requireAuth);

// GET /api/vocabulary?languageId&status&search&sortBy&sortDir&page&limit
router.get("/", (req: Request, res: Response, next: NextFunction) => {
  try {
    const languageId = req.query.languageId ? Number(req.query.languageId) : undefined;
    const status = req.query.status !== undefined && req.query.status !== "" ? Number(req.query.status) : undefined;
    const search = (req.query.search as string) || undefined;
    const sortBy = (req.query.sortBy as string) || "createdAt";
    const sortDir = (req.query.sortDir as string) === "asc" ? "asc" as const : "desc" as const;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const where = and(
      eq(words.userId, req.user.id),
      languageId ? eq(words.languageId, languageId) : undefined,
      status === undefined ? undefined : eq(words.status, status),
      search
        ? or(
            // SQLite ignores case for A-Z only; terms are stored in lowercase
            like(words.term, `%${normalizeWord(search)}%`),
            like(words.translation, `%${search}%`),
          )
        : undefined,
    );

    const sortColumns: Partial<Record<string, SQLiteColumn>> = {
      term: words.term,
      status: words.status,
      createdAt: words.createdAt,
      updatedAt: words.updatedAt,
    };
    const sortColumn = sortColumns[sortBy] ?? words.createdAt;

    const found = db
      .select({
        ...getTableColumns(words),
        language: { code: languages.code, name: languages.name },
        review: wordReviews,
      })
      .from(words)
      .innerJoin(languages, eq(languages.id, words.languageId))
      .leftJoin(wordReviews, eq(wordReviews.wordId, words.id))
      .where(where)
      .orderBy(sortDir === "asc" ? asc(sortColumn) : desc(sortColumn))
      .limit(limit)
      .offset(offset)
      .all();
    const { total } = db.select({ total: count() }).from(words).where(where).get()!;

    res.json({
      data: {
        words: found,
        total,
        page,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/vocabulary/stats?languageId
router.get("/stats", (req: Request, res: Response, next: NextFunction) => {
  try {
    const languageId = req.query.languageId ? Number(req.query.languageId) : undefined;

    const where = and(
      eq(words.userId, req.user.id),
      languageId ? eq(words.languageId, languageId) : undefined,
    );

    const byStatus = db
      .select({ status: words.status, count: count() })
      .from(words)
      .where(where)
      .groupBy(words.status)
      .all();
    const countOf = (...statuses: WordStatus[]) =>
      byStatus
        .filter((s) => statuses.includes(s.status))
        .reduce((total, s) => total + s.count, 0);

    const due = db
      .select({ count: count() })
      .from(wordReviews)
      .innerJoin(words, eq(words.id, wordReviews.wordId))
      .where(and(where, ne(words.status, WordStatus.Ignored), lte(wordReviews.due, new Date())))
      .get()!;

    res.json({
      data: {
        total: byStatus.reduce((total, s) => total + s.count, 0),
        new: countOf(WordStatus.New),
        learning: countOf(
          WordStatus.Learning1,
          WordStatus.Learning2,
          WordStatus.Learning3,
          WordStatus.Learning4,
        ),
        known: countOf(WordStatus.Known),
        ignored: countOf(WordStatus.Ignored),
        dueReviews: due.count,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
