import { randomUUID } from "node:crypto";
import { TRANSLATION_PROVIDERS, TTS_PROVIDERS } from "shared";
import { prisma } from "../../db.js";
import {
  assertWithinLimits,
  countCharacters,
  getLimits,
  getPeriod,
  getResetDate,
  refundableCharacters,
} from "./usage-limits.js";

/** Characters used by everyone for a provider in a period. */
async function sumUsage(provider: string, period: string): Promise<number> {
  const { _sum } = await prisma.apiUsage.aggregate({
    where: { provider, period },
    _sum: { characters: true },
  });
  return _sum.characters ?? 0;
}

async function reserve(
  userId: string,
  provider: string,
  characters: number,
  now: Date,
): Promise<void> {
  const period = getPeriod(now);
  const limits = getLimits(provider);

  for (;;) {
    // Checked and counted in a single statement, so that parallel requests
    // can't all pass the check before any of them is counted.
    const reserved = await prisma.$executeRaw`
      INSERT INTO api_usage (id, user_id, provider, period, characters)
      SELECT ${randomUUID()}, ${userId}, ${provider}, ${period}, ${characters}
      WHERE ${characters} + (
          SELECT COALESCE(SUM(characters), 0) FROM api_usage
          WHERE provider = ${provider} AND period = ${period} AND user_id = ${userId}
        ) <= ${limits.perUser}
        AND ${characters} + (
          SELECT COALESCE(SUM(characters), 0) FROM api_usage
          WHERE provider = ${provider} AND period = ${period}
        ) <= ${limits.total}
      ON CONFLICT (user_id, provider, period)
      DO UPDATE SET characters = characters + excluded.characters`;
    if (reserved > 0) return;

    const own = await prisma.apiUsage.findUnique({
      where: { userId_provider_period: { userId, provider, period } },
    });
    assertWithinLimits(
      { user: own?.characters ?? 0, total: await sumUsage(provider, period) },
      characters,
      limits,
      now,
    );
    // Another call was refunded in the meantime, so there is room now
  }
}

/**
 * Run a billed provider call within the monthly character limits. The text is
 * counted before the call, and given back if the provider rejects it.
 */
export async function withUsageLimit<T>(
  userId: string,
  provider: string,
  text: string,
  call: () => Promise<T>,
): Promise<T> {
  const characters = countCharacters(text);
  const now = new Date();
  await reserve(userId, provider, characters, now);

  try {
    return await call();
  } catch (err) {
    const refund = refundableCharacters(err, characters);
    if (refund > 0) {
      await prisma.apiUsage
        .updateMany({
          where: { userId, provider, period: getPeriod(now) },
          data: { characters: { decrement: refund } },
        })
        // Keep the provider's error; the usage just stays counted.
        .catch((e) => console.error("[USAGE] refund failed:", e.message));
    }
    throw err;
  }
}

/** This month's usage for each provider, as shown in Settings. */
export async function getUsageSummary(userId: string) {
  const now = new Date();
  const period = getPeriod(now);
  const own = await prisma.apiUsage.findMany({ where: { userId, period } });

  return Promise.all(
    [...TRANSLATION_PROVIDERS, ...TTS_PROVIDERS].map(async (provider) => {
      const { perUser, total } = getLimits(provider);
      const used = own.find((u) => u.provider === provider)?.characters ?? 0;
      const totalUsed = await sumUsage(provider, period);
      return {
        provider,
        used,
        limit: Math.min(perUser, total),
        remaining: Math.max(0, Math.min(perUser - used, total - totalUsed)),
        resetsAt: getResetDate(now).toISOString(),
      };
    }),
  );
}
