import { and, eq } from "drizzle-orm";
import type { ClaudeLogin } from "shared";
import { db } from "../../db.js";
import { apiKeys } from "../../schema.js";
import { AppError } from "../../middleware/errorHandler.js";
import { decrypt, encrypt } from "../encryption.js";

/** Among the API keys, which are for translating and audio */
const PROVIDER = "claude";

/** Without a `token`, it's the login of Claude Code on this computer */
type Login = ClaudeLogin & { token?: string };

/** How a user logs in to Claude. Null when they have no token, or it can't be read. */
export function findLogin(userId: string): Login | null {
  const saved = db
    .select({ encrypted: apiKeys.apiKeyEncrypted, savedAt: apiKeys.createdAt })
    .from(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.provider, PROVIDER)))
    .get();
  if (saved) {
    try {
      const token = decrypt(saved.encrypted);
      return { from: "settings", savedAt: saved.savedAt.toISOString(), token };
    } catch (err) {
      // Such as when the encryption key was changed
      console.error("[CHAT] Can't read a Claude token:", (err as Error).message);
      return null;
    }
  }
  // Only with `bun run dev`, or every user could use the plan of whoever runs Flute
  return process.env.NODE_ENV === "development" ? { from: "computer", savedAt: null } : null;
}

/** The token in what was pasted. Terminals break it into several lines. */
export function readToken(pasted: unknown): string {
  const token = typeof pasted === "string" ? pasted.replace(/\s+/g, "") : "";
  if (!token) throw new AppError("Paste the token first", 400);
  if (token.startsWith("sk-ant-api"))
    throw new AppError(
      "This is an API key, which is paid separately. Use the token that “claude setup-token” prints.",
      400,
    );
  if (token.length > 1000 || !/^[\x21-\x7e]+$/.test(token))
    throw new AppError("This doesn't look like a token", 400);
  return token;
}

export function saveToken(userId: string, token: string): void {
  const saved = { apiKeyEncrypted: encrypt(token), createdAt: new Date() };
  db.insert(apiKeys)
    .values({ userId, provider: PROVIDER, ...saved })
    .onConflictDoUpdate({ target: [apiKeys.userId, apiKeys.provider], set: saved })
    .run();
}

export function removeToken(userId: string): void {
  db.delete(apiKeys)
    .where(and(eq(apiKeys.userId, userId), eq(apiKeys.provider, PROVIDER)))
    .run();
}
