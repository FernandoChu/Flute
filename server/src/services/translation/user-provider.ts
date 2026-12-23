import { TRANSLATION_PROVIDERS } from "shared";
import { prisma } from "../../index.js";
import { decrypt } from "../encryption.js";
import { getProvider } from "./factory.js";
import type { TranslationProvider } from "./translation.provider.js";

/**
 * The user's translation provider: the preferred one if they have a key for
 * it, otherwise the first one they added. Null if they have none.
 */
export async function getUserProvider(
  userId: string,
  preferredProvider?: string,
): Promise<TranslationProvider | null> {
  const keys = await prisma.apiKey.findMany({
    // Text-to-speech keys live in the same table.
    where: { userId, provider: { in: [...TRANSLATION_PROVIDERS] } },
    orderBy: { createdAt: "asc" },
  });
  const key = keys.find((k) => k.provider === preferredProvider) ?? keys[0];
  return key ? getProvider(key.provider, decrypt(key.apiKeyEncrypted)) : null;
}
