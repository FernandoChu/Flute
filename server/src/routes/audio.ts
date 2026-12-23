import { Router, Request, Response, NextFunction } from "express";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { SUPPORTED_AUDIO_TYPES } from "shared";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../index.js";
import { assertOwnership, NotFoundError, ForbiddenError } from "../services/authorization.js";
import {
  AUDIO_DIR,
  lessonAudioDir,
  lessonAudioUrl,
  removeLessonAudio,
} from "../services/uploads.js";

const router = Router();

// Ensure uploads directory exists
fs.mkdirSync(AUDIO_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = lessonAudioDir(req.user.id, req.params.id as string);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `audio${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB
  fileFilter: (_req, file, cb) => {
    const allowed: readonly string[] = SUPPORTED_AUDIO_TYPES;
    const ext = path.extname(file.originalname).toLowerCase();
    if (allowed.includes(ext)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported audio type: ${ext}. Allowed: ${allowed.join(", ")}`));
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

// POST /api/lessons/:id/audio — upload audio
router.post(
  "/lessons/:id/audio",
  requireAuth,
  (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    // Need to verify ownership before multer writes the file
    assertOwnership(req.user.id, "lesson", req.params.id)
      .then(() => {
        upload.single("audio")(req, res, async (err) => {
          if (err) {
            if (err instanceof multer.MulterError) {
              res.status(400).json({ error: { message: err.message } });
              return;
            }
            res.status(400).json({ error: { message: err.message } });
            return;
          }

          if (!req.file) {
            res.status(400).json({ error: { message: "No audio file uploaded" } });
            return;
          }

          try {
            const { filename } = req.file;
            const audioUrl = lessonAudioUrl(req.user.id, req.params.id, filename);

            await prisma.lesson.update({
              where: { id: req.params.id },
              data: { audioUrl },
            });
            // Drop the previous file if it had another extension
            await removeLessonAudio(req.user.id, req.params.id, filename);

            res.json({ data: { audioUrl } });
          } catch (err) {
            next(err);
          }
        });
      })
      .catch((err) => handleServiceError(err, res, next));
  },
);

// DELETE /api/lessons/:id/audio — delete audio
router.delete(
  "/lessons/:id/audio",
  requireAuth,
  async (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    try {
      await assertOwnership(req.user.id, "lesson", req.params.id);

      const lesson = await prisma.lesson.findUnique({
        where: { id: req.params.id },
        select: { audioUrl: true },
      });

      if (!lesson?.audioUrl) {
        res.status(404).json({ error: { message: "No audio to delete" } });
        return;
      }

      await removeLessonAudio(req.user.id, req.params.id);

      // Clear the URL in the database
      await prisma.lesson.update({
        where: { id: req.params.id },
        data: { audioUrl: null },
      });

      res.json({ data: { success: true } });
    } catch (err) {
      handleServiceError(err, res, next);
    }
  },
);

// GET /api/audio/:userId/:lessonId/:filename — stream audio
// No auth middleware: <audio> elements can't set custom headers.
// Security: paths are UUID-based and unpredictable; acceptable for self-hosted use.
router.get(
  "/audio/:userId/:lessonId/:filename",
  (req: Request<{ userId: string; lessonId: string; filename: string }>, res: Response, next: NextFunction) => {
    const { userId, lessonId, filename } = req.params;

    // Params are URL-decoded and may contain "../". With `root`, sendFile
    // refuses any path outside it. It also handles range requests.
    res.sendFile(
      `${userId}/${lessonId}/${filename}`,
      { root: AUDIO_DIR, headers: { "Cache-Control": "private, no-cache" } },
      (err) => {
        if (!err || res.headersSent) return;
        const { status } = err as { status?: number };
        if (status && status < 500 && status !== 416) {
          res.status(404).json({ error: { message: "Audio file not found" } });
          return;
        }
        next(err);
      },
    );
  },
);

export default router;
