import { Router, Request, Response } from "express";
import { asc } from "drizzle-orm";
import { db } from "../db.js";
import { languages } from "../schema.js";

const router = Router();

// GET /api/languages (public)
router.get("/", (_req: Request, res: Response) => {
  try {
    res.json({ data: db.select().from(languages).orderBy(asc(languages.name)).all() });
  } catch (err) {
    res.status(500).json({ error: { message: "Failed to fetch languages" } });
  }
});

export default router;
