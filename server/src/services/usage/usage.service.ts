import { and, eq, sql, sum } from "drizzle-orm";
import { TRANSLATION_PROVIDERS, TTS_PROVIDERS } from "shared";
import { db, transaction } from "../../db.js";
import { apiUsage } from "../../schema.js";
import {
  assertWithinLimits,
  countCharacters,
  getLimits,
  getPeriod,
  getResetDate,
  refundableCharacters,
} from "./usage-limits.js";

/** Characters used by everyone for a provider in a period. */
function sumUsage(provider: string, period: string): number {
  const { total } = db
    .select({ total: sum(apiUsage.characters).mapWith(Number) })
    .from(apiUsage)
    .where(and(eq(apiUsage.provider, provider), eq(apiUsage.period, period)))
    .get()!;
  return total ?? 0;
}

/** Count characters before a call, or throw if they would go over a limit. */
function reserve(userId: string, provider: string, characters: number, now: Date): void {
  const period = getPeriod(now);

  // Checked and counted together, so that parallel requests can't all pass the
  // check before any of them is counted
  transaction(() => {
    const own = db
      .select({ characters: apiUsage.characters })
      .from(apiUsage)
      .where(ownUsage(userId, provider, period))
      .get();
    assertWithinLimits(
      { user: own?.characters ?? 0, total: sumUsage(provider, period) },
      characters,
      getLimits(provider),
      now,
    );
    db.insert(apiUsage)
      .values({ userId, provider, period, characters })
      .onConflictDoUpdate({
        target: [apiUsage.userId, apiUsage.provider, apiUsage.period],
        set: { characters: sql`${apiUsage.characters} + ${characters}` },
      })
      .run();
  });
}

function ownUsage(userId: string, provider: string, period: string) {
  return and(
    eq(apiUsage.userId, userId),
    eq(apiUsage.provider, provider),
    eq(apiUsage.period, period),
  );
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
  reserve(userId, provider, characters, now);

  try {
    return await call();
  } catch (err) {
    const refund = refundableCharacters(err, characters);
    if (refund > 0) {
      try {
        db.update(apiUsage)
          .set({ characters: sql`${apiUsage.characters} - ${refund}` })
          .where(ownUsage(userId, provider, getPeriod(now)))
          .run();
      } catch (e) {
        // Keep the provider's error; the usage just stays counted.
        console.error("[USAGE] refund failed:", (e as Error).message);
      }
    }
    throw err;
  }
}

/** This month's usage for each provider, as shown in Settings. */
export function getUsageSummary(userId: string) {
  const now = new Date();
  const period = getPeriod(now);
  const own = db
    .select()
    .from(apiUsage)
    .where(and(eq(apiUsage.userId, userId), eq(apiUsage.period, period)))
    .all();

  return [...TRANSLATION_PROVIDERS, ...TTS_PROVIDERS].map((provider) => {
    const { perUser, total } = getLimits(provider);
    const used = own.find((u) => u.provider === provider)?.characters ?? 0;
    const totalUsed = sumUsage(provider, period);
    return {
      provider,
      used,
      limit: Math.min(perUser, total),
      remaining: Math.max(0, Math.min(perUser - used, total - totalUsed)),
      resetsAt: getResetDate(now).toISOString(),
    };
  });
}
