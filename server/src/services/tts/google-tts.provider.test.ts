import { describe, it, expect } from "bun:test";
import { splitText, voiceForLanguage } from "./google-tts.provider";

const bytes = (s: string) => Buffer.byteLength(s, "utf-8");

describe("splitText", () => {
  it("doesn't repeat text before an oversized sentence", () => {
    const long = Array.from({ length: 30 }, (_, i) => `w${i}`).join(" ") + ".";
    const chunks = splitText(`Short one. ${long} Last one.`, 40);
    const words = chunks.join(" ").split(/\s+/).filter(Boolean);
    expect(words).toEqual(`Short one. ${long} Last one.`.split(" "));
    expect(chunks.every((c) => bytes(c) <= 40)).toBe(true);
  });

  it("splits text without spaces", () => {
    const text = "日本語".repeat(20);
    const chunks = splitText(text, 50);
    expect(chunks.join("")).toBe(text);
    expect(chunks.every((c) => bytes(c) <= 50)).toBe(true);
  });
});

describe("voiceForLanguage", () => {
  it("uses the voice only for its own language", () => {
    expect(voiceForLanguage("nl-NL-Wavenet-A", "nl")).toBe("nl-NL-Wavenet-A");
    expect(voiceForLanguage("nl-NL-Wavenet-A", "es")).toBeUndefined();
    expect(voiceForLanguage(null, "es")).toBeUndefined();
  });

  it("knows Mandarin voices speak Chinese", () => {
    expect(voiceForLanguage("cmn-CN-Wavenet-A", "zh")).toBe("cmn-CN-Wavenet-A");
  });
});
