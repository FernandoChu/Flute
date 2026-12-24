import { Router, Request, Response, NextFunction } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db.js";
import {
  clearSessionCookie,
  getSessionToken,
  requireAuth,
  setSessionCookie,
} from "../middleware/auth.js";
import { users } from "../schema.js";
import { LoginThrottle } from "../services/login-throttle.js";
import { verifyPassword } from "../services/password.js";
import { createSession, deleteSession } from "../services/session.js";

const router = Router();
const throttle = new LoginThrottle();

// POST /api/auth/login — { username, password }
// Accounts are created on the server, with `bun run user`.
router.post("/login", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { username, password } = req.body;
    if (typeof username !== "string" || typeof password !== "string") {
      res
        .status(400)
        .json({ error: { message: "Username and password are required" } });
      return;
    }

    const name = username.trim().toLowerCase();
    const address = req.ip ?? "unknown";
    if (!throttle.tryAttempt(address, name)) {
      res.status(429).json({
        error: { message: "Too many attempts. Try again in 15 minutes." },
      });
      return;
    }

    const user = db
      .select({ id: users.id, username: users.username, passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.username, name))
      .get();
    if (!(await verifyPassword(password, user?.passwordHash)) || !user) {
      res.status(401).json({ error: { message: "Wrong username or password" } });
      return;
    }

    throttle.succeeded(address, name);
    setSessionCookie(req, res, createSession(user.id));
    res.json({ data: { id: user.id, username: user.username } });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/logout
router.post("/logout", (req: Request, res: Response, next: NextFunction) => {
  try {
    const token = getSessionToken(req);
    if (token) deleteSession(token);
    clearSessionCookie(req, res);
    res.json({ data: { success: true } });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me — the logged-in user
router.get("/me", requireAuth, (req: Request, res: Response) => {
  res.json({ data: req.user });
});

export default router;
