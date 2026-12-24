import { Request, Response, NextFunction } from "express";
import { findSession, SESSION_LIFETIME } from "../services/session.js";

declare global {
  namespace Express {
    interface Request {
      user: { id: string; username: string; nativeLanguageId: number | null; studyLanguageId: number | null };
    }
  }
}

const COOKIE = "flute_session";

function cookieOptions(req: Request) {
  return {
    httpOnly: true,
    // Not sent with requests that other websites make
    sameSite: "strict" as const,
    secure: req.secure,
    path: "/",
  };
}

export function setSessionCookie(req: Request, res: Response, token: string) {
  res.cookie(COOKIE, token, { ...cookieOptions(req), maxAge: SESSION_LIFETIME });
}

export function clearSessionCookie(req: Request, res: Response) {
  res.clearCookie(COOKIE, cookieOptions(req));
}

export function getSessionToken(req: Request): string | undefined {
  for (const part of req.headers.cookie?.split(";") ?? []) {
    const [name, value] = part.trim().split("=");
    if (name === COOKIE && value) return value;
  }
  return undefined;
}

export async function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  try {
    const token = getSessionToken(req);
    const session = token ? await findSession(token) : null;
    if (!token || !session) {
      res.status(401).json({ error: { message: "Please log in" } });
      return;
    }

    if (session.renewed) setSessionCookie(req, res, token);
    const { id, username, nativeLanguageId, studyLanguageId } = session.user;
    req.user = { id, username, nativeLanguageId, studyLanguageId };
    next();
  } catch (err) {
    next(err);
  }
}
