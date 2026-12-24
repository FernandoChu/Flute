import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db.js";

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME = 60 * DAY;

/** Only the hash is stored, so a copy of the database can't be used to log in. */
function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Start a session and return the token for the user's cookie. */
export async function createSession(userId: string): Promise<string> {
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  const token = randomBytes(32).toString("base64url");
  await prisma.session.create({
    data: {
      id: hashToken(token),
      userId,
      expiresAt: new Date(Date.now() + SESSION_LIFETIME),
    },
  });
  return token;
}

/**
 * The user a token belongs to, or null. `renewed` means that the session was
 * extended because it is in use, and the cookie should be too.
 */
export async function findSession(token: string) {
  const id = hashToken(token);
  const session = await prisma.session.findUnique({
    where: { id },
    include: { user: true },
  });
  const left = session ? session.expiresAt.getTime() - Date.now() : 0;
  if (!session || left <= 0) return null;

  const renewed = left < SESSION_LIFETIME - DAY;
  if (renewed) {
    // updateMany, because the user may be logging out at the same time
    await prisma.session.updateMany({
      where: { id },
      data: { expiresAt: new Date(Date.now() + SESSION_LIFETIME) },
    });
  }
  return { user: session.user, renewed };
}

export async function deleteSession(token: string): Promise<void> {
  await prisma.session.deleteMany({ where: { id: hashToken(token) } });
}
