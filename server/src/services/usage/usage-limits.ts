import { TTS_PROVIDERS } from "shared";
import { AppError } from "../../middleware/errorHandler.js";

export interface UsageLimits {
  /** Characters one user may send to one provider per month. */
  perUser: number;
  /** Characters all users together may send to one provider per month. */
  total: number;
}

export const USAGE_LIMIT_CODE = "USAGE_LIMIT";

// A little under the free tiers: 500k for translation, 1M for most TTS voices.
const DEFAULT_TRANSLATION_CHARS = 450_000;
const DEFAULT_TTS_CHARS = 900_000;

/**
 * Read a character limit from the environment. Invalid values throw instead of
 * falling back, so a typo can't silently change the limit.
 */
export function parseLimit(
  name: string,
  value: string | undefined,
  fallback: number,
): number {
  const trimmed = value?.trim();
  if (!trimmed) return fallback;
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(
      `${name} must be a whole number of characters (got "${trimmed}")`,
    );
  }
  return Number(trimmed);
}

function readLimits(
  env: NodeJS.ProcessEnv,
  prefix: string,
  fallback: number,
): UsageLimits {
  const perUserName = `${prefix}_PER_USER`;
  const totalName = `${prefix}_TOTAL`;
  const perUser = parseLimit(perUserName, env[perUserName], fallback);
  return { perUser, total: parseLimit(totalName, env[totalName], perUser) };
}

export function loadLimits(env: NodeJS.ProcessEnv) {
  return {
    translation: readLimits(
      env,
      "MONTHLY_TRANSLATION_CHARS",
      DEFAULT_TRANSLATION_CHARS,
    ),
    tts: readLimits(env, "MONTHLY_TTS_CHARS", DEFAULT_TTS_CHARS),
  };
}

// Read at import time so that a bad value stops the server from starting.
const limits = loadLimits(process.env);

export function getLimits(provider: string): UsageLimits {
  return (TTS_PROVIDERS as readonly string[]).includes(provider)
    ? limits.tts
    : limits.translation;
}

/** Providers bill per Unicode character, not per UTF-16 code unit. */
export function countCharacters(text: string): number {
  let count = 0;
  for (const _ of text) count++;
  return count;
}

/** Calendar month in UTC, e.g. "2026-12". */
export function getPeriod(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** First instant of the next period. */
export function getResetDate(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1));
}

/** Throw if sending `requested` more characters would exceed a limit. */
export function assertWithinLimits(
  usage: { user: number; total: number },
  requested: number,
  { perUser, total }: UsageLimits,
  now: Date,
): void {
  const overUser = usage.user + requested > perUser;
  if (!overUser && usage.total + requested <= total) return;

  const used = overUser ? usage.user : usage.total;
  const limit = overUser ? perUser : total;
  const n = (value: number) => value.toLocaleString("en-US");
  const resetsOn = getResetDate(now).toISOString().slice(0, 10);
  throw new AppError(
    `${overUser ? "Monthly" : "Server-wide monthly"} limit reached: ` +
      `${n(used)} of ${n(limit)} characters used, and this needs ${n(requested)}. ` +
      `Resets on ${resetsOn}.`,
    429,
    USAGE_LIMIT_CODE,
  );
}

// The request never reached the provider.
const NOT_SENT_CODES = new Set(["ENOTFOUND", "ECONNREFUSED", "EAI_AGAIN"]);

/**
 * How many reserved characters to give back after a failed call. Timeouts and
 * dropped connections return 0: the provider may have billed them.
 */
export function refundableCharacters(err: unknown, reserved: number): number {
  const e = err as
    | { response?: unknown; code?: string; billedCharacters?: number }
    | undefined;
  const rejected = !!e?.response || NOT_SENT_CODES.has(e?.code ?? "");
  if (!rejected) return 0;
  return Math.max(0, reserved - (e?.billedCharacters ?? 0));
}
