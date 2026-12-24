import { describe, it, expect } from "bun:test";
import {
  assertWithinLimits,
  countCharacters,
  getPeriod,
  getResetDate,
  loadLimits,
  parseLimit,
  refundableCharacters,
} from "./usage-limits.js";

const now = new Date("2026-12-24T12:00:00Z");

describe("loadLimits", () => {
  it("uses defaults when nothing is set", () => {
    expect(loadLimits({})).toEqual({
      translation: { perUser: 450_000, total: 450_000 },
      tts: { perUser: 900_000, total: 900_000 },
    });
  });

  it("makes the total follow the per-user limit unless set", () => {
    expect(
      loadLimits({
        MONTHLY_TTS_CHARS_PER_USER: "100",
        MONTHLY_TRANSLATION_CHARS_PER_USER: "100",
        MONTHLY_TRANSLATION_CHARS_TOTAL: "300",
      }),
    ).toEqual({
      translation: { perUser: 100, total: 300 },
      tts: { perUser: 100, total: 100 },
    });
  });
});

describe("parseLimit", () => {
  it("treats blank as unset and allows 0 to block all calls", () => {
    expect(parseLimit("X", " ", 5)).toBe(5);
    expect(parseLimit("X", "0", 5)).toBe(0);
  });

  it.each(["450k", "-1", "1.5", "450,000", "Infinity"])(
    "rejects %s",
    (value) => {
      expect(() => parseLimit("X", value, 5)).toThrow(/X must be/);
    },
  );
});

describe("countCharacters", () => {
  it("counts Unicode characters", () => {
    expect(countCharacters("één 日本 😀")).toBe(8);
  });
});

describe("periods", () => {
  it("rolls over at the end of the year", () => {
    expect(getPeriod(now)).toBe("2026-12");
    expect(getResetDate(now).toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });
});

describe("assertWithinLimits", () => {
  const limits = { perUser: 100, total: 150 };

  it("allows reaching the limit exactly", () => {
    expect(() =>
      assertWithinLimits({ user: 90, total: 140 }, 10, limits, now),
    ).not.toThrow();
  });

  it("rejects going over the per-user limit", () => {
    expect(() =>
      assertWithinLimits({ user: 90, total: 90 }, 11, limits, now),
    ).toThrow(
      expect.objectContaining({
        status: 429,
        code: "USAGE_LIMIT",
        message:
          "Monthly limit reached: 90 of 100 characters used, and this needs 11. Resets on 2027-01-01.",
      }),
    );
  });

  it("rejects going over the server-wide limit", () => {
    expect(() =>
      assertWithinLimits({ user: 0, total: 145 }, 10, limits, now),
    ).toThrow(/^Server-wide monthly limit reached: 145 of 150/);
  });
});

describe("refundableCharacters", () => {
  it("refunds calls the provider rejected or never received", () => {
    expect(refundableCharacters({ response: { status: 403 } }, 50)).toBe(50);
    expect(refundableCharacters({ code: "ENOTFOUND" }, 50)).toBe(50);
  });

  it("keeps chunks that were already synthesized", () => {
    expect(
      refundableCharacters({ response: {}, billedCharacters: 30 }, 50),
    ).toBe(20);
  });

  it("does not refund when the provider may have billed", () => {
    expect(refundableCharacters({ code: "ETIMEDOUT" }, 50)).toBe(0);
    expect(refundableCharacters(new Error("boom"), 50)).toBe(0);
  });
});
