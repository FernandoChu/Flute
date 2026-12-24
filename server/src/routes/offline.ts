import { Router } from "express";
import { requireAuth } from "../middleware/auth.js";
import { AppError } from "../middleware/errorHandler.js";
import { applyChanges } from "../services/change.service.js";
import { getOfflineCopy, getTexts } from "../services/offline.service.js";

const router = Router();
router.use(requireAuth);

// GET /api/offline/copy?since= — everything for reading offline, but the texts
router.get("/copy", (req, res) => {
  const since = req.query.since ? new Date(String(req.query.since)) : undefined;
  if (since && Number.isNaN(since.getTime())) throw new AppError("Invalid date", 400);
  res.json({ data: getOfflineCopy(req.user.id, since) });
});

// POST /api/offline/texts — { ids }: the texts of these lessons
router.post("/texts", (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids)) throw new AppError("ids array is required", 400);
  res.json({ data: getTexts(req.user.id, ids) });
});

// POST /api/offline/changes — { sentAt, changes }: changes made while reading
router.post("/changes", (req, res) => {
  const { sentAt, changes } = req.body;
  if (!Array.isArray(changes) || !Number.isFinite(sentAt))
    throw new AppError("sentAt and changes are required", 400);
  res.json({ data: applyChanges(req.user.id, changes, sentAt) });
});

export default router;
