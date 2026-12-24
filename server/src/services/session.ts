import { createHash, randomBytes } from "node:crypto";
import { eq, lt } from "drizzle-orm";
import { db } from "../db.js";
import { publicUserColumns, sessions, users } from "../schema.js";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME = 60 * DAY;

/** Only the hash is stored, so a copy of the database can't be used to log in. */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Start a session and return the token for the user's cookie. */
export function createSession(userId: string): string {
  db.delete(sessions).where(lt(sessions.expiresAt, new Date())).run();
  const token = randomBytes(32).toString("base64url");
  db.insert(sessions)
    .values({
      id: hashToken(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME),
    })
    .run();
  return token;
}

/**
 * The user a token belongs to, or null. `renewed` means that the session was
 * extended because it is in use, and the cookie should be too.
 */
export function findSession(token: string) {
  const id = hashToken(token);
  const session = db
    .select({ user: publicUserColumns, expiresAt: sessions.expiresAt })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.id, id))
    .get();
  const left = session ? session.expiresAt.getTime() - Date.now() : 0;
  if (!session || left <= 0) return null;

  const renewed = left < SESSION_LIFETIME - DAY;
  if (renewed) {
    db.update(sessions)
      .set({ expiresAt: new Date(Date.now() + SESSION_LIFETIME) })
      .where(eq(sessions.id, id))
      .run();
  }
  return { user: session.user, renewed };
}

export function deleteSession(token: string): void {
  db.delete(sessions).where(eq(sessions.id, hashToken(token))).run();
}
