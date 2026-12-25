import { Router, Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  CHAT_KINDS,
  CHAT_LIMITS,
  type ChatEvent,
  type ChatStatus,
  type ClaudeLogin,
} from "shared";
import { requireAuth } from "../middleware/auth.js";
import { chatRateLimit } from "../middleware/rateLimit.js";
import { AppError } from "../middleware/errorHandler.js";
import { checkTurn, simplify, suggestReplies } from "../services/chat/assist.js";
import {
  createChat,
  deleteChat,
  finishChat,
  getChat,
  findLanguage,
  getDefaults,
  getRecap,
  listChats,
  readChat,
  saveAsLesson,
  setDefaults,
  updateChat,
} from "../services/chat/chat.service.js";
import { findClaude } from "../services/chat/config.js";
import {
  askMore,
  listExplanations,
  setExplanationDeleted,
  startExplanation,
} from "../services/chat/explanations.service.js";
import { findLogin, readToken, removeToken, saveToken } from "../services/chat/login.js";
import { ChatFailure, getProvider, type Picture } from "../services/chat/provider.js";
import { findAnswer, leaveChat, startTurn } from "../services/chat/turns.js";
import { CHAT_PICTURES_DIR } from "../services/uploads.js";

const router = Router();
router.use(requireAuth);

type Handler = (req: Request, res: Response) => unknown;

/** Answer with what `handler` returns, or with what went wrong */
const respond =
  (handler: Handler) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await handler(req, res);
      if (!res.headersSent) res.json({ data });
    } catch (err) {
      if (!(err instanceof ChatFailure)) return next(err);
      // Not 503: that would mean that Flute can't be reached
      res
        .status(err.code === "PLAN_LIMIT" ? 429 : 500)
        .json({ error: { message: err.message, code: err.code } });
    }
  };

function read<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (result.success) return result.data;
  const { path, message } = result.error.issues[0];
  throw new AppError(`${path.join(".") || "Request"}: ${message}`, 400);
}

const text = (max: number) => z.string().trim().max(max);

/** Never with the token itself */
function publicLogin(req: Request): ClaudeLogin | null {
  const login = findLogin(req.user.id);
  return login && { from: login.from, savedAt: login.savedAt };
}

// GET /api/chats/status
router.get(
  "/status",
  respond((req): ChatStatus => {
    const available = findClaude() !== null;
    const login = available ? publicLogin(req) : null;
    return {
      available,
      enabled: login !== null,
      settings: getDefaults(req.user.id, req.user.studyLanguageId),
      language: findLanguage(req.user.studyLanguageId),
      usage: login && getProvider(req.user.id).usage(),
      login,
    };
  }),
);

router.use((_req, res, next) => {
  if (findClaude()) return next();
  res.status(404).json({ error: { message: "Chatting is off on this server" } });
});

// PUT /api/chats/settings: the defaults for new chats. The level is for the
// language that the user is studying now.
router.put(
  "/settings",
  respond((req) => setDefaults(req.user.id, req.user.studyLanguageId, req.body)),
);

// PUT /api/chats/token: from `claude setup-token`, to use the user's Claude plan
router.put(
  "/token",
  respond((req) => {
    saveToken(req.user.id, readToken(req.body?.token));
    return publicLogin(req);
  }),
);

// DELETE /api/chats/token
router.delete(
  "/token",
  respond((req) => {
    removeToken(req.user.id);
    return publicLogin(req);
  }),
);

// POST /api/chats/token/test: ask Claude something with it, without saving it
router.post(
  "/token/test",
  chatRateLimit,
  respond(async (req) => {
    try {
      await getProvider(req.user.id).test(readToken(req.body?.token));
    } catch (err) {
      // Claude knows whose plan it is, so the token is fine
      if (!(err instanceof ChatFailure && err.code === "PLAN_LIMIT")) throw err;
    }
    return { valid: true };
  }),
);

const reader = (req: Request) => ({
  ...req.user,
  model: getDefaults(req.user.id, null).model,
});

// GET /api/chats/explanations?lessonId, or ?chatId
router.get(
  "/explanations",
  respond((req) => {
    const { lessonId, chatId } = req.query;
    return listExplanations(
      req.user.id,
      chatId ? { chatId: String(chatId) } : { lessonId: String(lessonId) },
    );
  }),
);

// POST /api/chats/explanations: about a lesson, or a message in a chat
const newExplanation = z
  .object({
    id: z.uuid(),
    selection: text(CHAT_LIMITS.selection).default(""),
    question: text(CHAT_LIMITS.question).default(""),
    position: z.number().int().min(0).default(0),
  })
  .refine((body) => body.selection || body.question, "Select a text or ask something")
  .and(
    z.union([
      z.object({ chatId: z.string(), turnId: z.string() }),
      z.object({ lessonId: z.string() }),
    ]),
  );
router.post(
  "/explanations",
  chatRateLimit,
  respond((req) => {
    const body = read(newExplanation, req.body);
    const place =
      "chatId" in body
        ? { chatId: body.chatId, turnId: body.turnId }
        : { lessonId: body.lessonId };
    return startExplanation(reader(req), place, body);
  }),
);

// POST /api/chats/explanations/:id/questions: ask more about it
const newQuestion = z.object({ question: text(CHAT_LIMITS.question).min(1) });
router.post(
  "/explanations/:id/questions",
  chatRateLimit,
  respond((req) =>
    askMore(reader(req), req.params.id as string, read(newQuestion, req.body).question),
  ),
);

// DELETE /api/chats/explanations/:id, and POST …/restore to undo that
router.delete(
  "/explanations/:id",
  respond((req) => {
    setExplanationDeleted(req.user.id, req.params.id as string, true);
    return { success: true };
  }),
);
router.post(
  "/explanations/:id/restore",
  respond((req) => {
    setExplanationDeleted(req.user.id, req.params.id as string, false);
    return { success: true };
  }),
);

// GET /api/chats
router.get(
  "/",
  respond((req) => listChats(req.user.id)),
);

// POST /api/chats
const newChat = z.object({
  kind: z.enum(CHAT_KINDS).default("chat"),
  title: text(CHAT_LIMITS.title).optional(),
  scenario: text(CHAT_LIMITS.scenario).optional(),
  lessonId: z.string().optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});
router.post("/", respond((req) => createChat(req.user, read(newChat, req.body))));

// GET /api/chats/:id
router.get("/:id", respond((req) => readChat(req.user.id, req.params.id as string)));

// PUT /api/chats/:id
const chatChanges = z.object({
  title: text(CHAT_LIMITS.title).optional(),
  settings: z.record(z.string(), z.unknown()).optional(),
});
router.put(
  "/:id",
  respond((req) => updateChat(req.user.id, req.params.id as string, read(chatChanges, req.body))),
);

// DELETE /api/chats/:id
router.delete(
  "/:id",
  respond(async (req) => {
    const id = req.params.id as string;
    getChat(req.user.id, id);
    await leaveChat(req.user.id, id);
    await deleteChat(req.user.id, id);
    return { success: true };
  }),
);

/** What a picture is, by how it starts. Null if it isn't a picture. */
function pictureType(data: Buffer): Picture["type"] | null {
  if (data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (data.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return "image/png";
  if (data.toString("latin1", 0, 4) === "RIFF" && data.toString("latin1", 8, 12) === "WEBP")
    return "image/webp";
  return null;
}

function readPicture(base64: string | undefined): Picture | undefined {
  if (!base64) return undefined;
  const data = Buffer.from(base64, "base64");
  if (data.length > CHAT_LIMITS.image) throw new AppError("That picture is too large.", 413);
  const type = pictureType(data);
  if (!type) throw new AppError("That isn't a picture that Claude can see.", 400);
  return { data, type };
}

/** Proxies can close a connection that is silent for long */
const HEARTBEAT_MS = 15_000;

// POST /api/chats/:id/turns: send a message, and stream the answer as lines of
// JSON. See ChatEvent.
const newTurn = z.object({
  // Also the name of its picture
  id: z.uuid(),
  text: text(CHAT_LIMITS.message).default(""),
  picture: z.string().optional(),
});
router.post(
  "/:id/turns",
  chatRateLimit,
  respond((req, res) => {
    const { id, text, picture } = read(newTurn, req.body);
    const answer = startTurn(req.user.id, req.params.id as string, {
      id,
      text,
      picture: readPicture(picture),
    });

    res.status(200).set({
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    });
    const send = (event: ChatEvent) => res.write(`${JSON.stringify(event)}\n`);
    if (!("ended" in answer)) {
      send({ type: "done", turn: answer });
      res.end();
      return;
    }

    const stopListening = answer.listen(send);
    const heartbeat = setInterval(() => res.write("\n"), HEARTBEAT_MS);
    // Claude goes on without the browser
    const leave = () => {
      clearInterval(heartbeat);
      stopListening();
    };
    res.on("close", leave);
    answer.ended.then(() => {
      leave();
      res.end();
    });
  }),
);

// POST /api/chats/:id/turns/:turnId/stop
router.post(
  "/:id/turns/:turnId/stop",
  respond((req) => {
    const id = req.params.id as string;
    getChat(req.user.id, id);
    findAnswer(id, req.params.turnId as string)?.stop();
    return { success: true };
  }),
);

// POST /api/chats/:id/turns/:turnId/check
router.post(
  "/:id/turns/:turnId/check",
  chatRateLimit,
  respond((req) =>
    checkTurn(getChat(req.user.id, req.params.id as string), req.params.turnId as string),
  ),
);

// POST /api/chats/:id/turns/:turnId/simpler
router.post(
  "/:id/turns/:turnId/simpler",
  chatRateLimit,
  respond(async (req) => ({
    text: await simplify(
      getChat(req.user.id, req.params.id as string),
      req.params.turnId as string,
    ),
  })),
);

// POST /api/chats/:id/suggestions
router.post(
  "/:id/suggestions",
  chatRateLimit,
  respond((req) => suggestReplies(getChat(req.user.id, req.params.id as string))),
);

// POST /api/chats/:id/finish
router.post("/:id/finish", respond((req) => finishChat(req.user.id, req.params.id as string)));

// GET /api/chats/:id/recap
router.get("/:id/recap", respond((req) => getRecap(req.user.id, req.params.id as string)));

// POST /api/chats/:id/lesson
const newLesson = z.object({
  collectionId: z.string(),
  title: text(CHAT_LIMITS.title).default(""),
  onlyReplies: z.boolean().default(false),
});
router.post(
  "/:id/lesson",
  respond((req) => {
    const { id, collectionId, title } = saveAsLesson(
      req.user.id,
      req.params.id as string,
      read(newLesson, req.body),
    );
    return { id, collectionId, title };
  }),
);

// GET /api/chats/:id/pictures/:filename
router.get("/:id/pictures/:filename", (req, res, next) => {
  try {
    getChat(req.user.id, req.params.id);
  } catch (err) {
    return next(err);
  }
  // With `root`, sendFile refuses any path outside it
  res.sendFile(
    `${req.params.id}/${req.params.filename}`,
    { root: CHAT_PICTURES_DIR, headers: { "Cache-Control": "private, max-age=31536000, immutable" } },
    (err) => {
      if (err && !res.headersSent)
        res.status(404).json({ error: { message: "Picture not found" } });
    },
  );
});

export default router;
