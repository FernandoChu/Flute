import { and, asc, eq, inArray } from "drizzle-orm";
import { TRANSLATION_PROVIDERS } from "shared";
import { db } from "../../db.js";
import { apiKeys } from "../../schema.js";
import { decrypt } from "../encryption.js";
import { getProvider } from "./factory.js";
import type { TranslationProvider } from "./translation.provider.js";

/**
 * The user's translation provider: the preferred one if they have a key for
 * it, otherwise the first one they added. Null if they have none.
 */
export function getUserProvider(
  userId: string,
  preferredProvider?: string,
): TranslationProvider | null {
  const keys = db
    .select()
    .from(apiKeys)
    // Text-to-speech keys live in the same table.
    .where(and(eq(apiKeys.userId, userId), inArray(apiKeys.provider, [...TRANSLATION_PROVIDERS])))
    .orderBy(asc(apiKeys.createdAt))
    .all();
  const key = keys.find((k) => k.provider === preferredProvider) ?? keys[0];
  return key ? getProvider(key.provider, decrypt(key.apiKeyEncrypted)) : null;
}
