import { describe, expect, it } from "bun:test";
import { tooManyNewWords, type Vocabulary } from "./new-words";

const vocabulary = (extra: [string, number][] = []): Vocabulary =>
  new Map([
    ...Array.from({ length: 300 }, (_, i): [string, number] => [`w${"abcdefghij"[i % 10]}${"x".repeat(i)}`, 5]),
    ["het", 5],
    ["is", 5],
    ["mooi", 2],
    ...extra,
  ]);
const known = "Het is mooi. ".repeat(20); // 60 words

describe("tooManyNewWords", () => {
  const check = (reply: string, options: { written?: string[]; words?: Vocabulary; language?: string } = {}) =>
    tooManyNewWords([reply], options.written ?? [], options.words ?? vocabulary(), options.language ?? "nl", "right");

  it("counts how often new words are used", () => {
    expect(check(known)).toBeNull();
    // 10 of 70 are new, and then 12 of 72
    expect(check(known + "onweer ".repeat(10))).toBeNull();
    expect(check(known + "Onweer bliksem ".repeat(6))).toEqual(["onweer", "bliksem"]);
  });

  it("skips ignored words, numbers and what the user wrote", () => {
    expect(check(known + "Amsterdam ".repeat(30), { words: vocabulary([["amsterdam", 6]]) })).toBeNull();
    expect(check(known + "1984 3e ".repeat(30))).toBeNull();
    expect(check(known + "onweer ".repeat(30), { written: ["Wat een Onweer!"] })).toBeNull();
  });

  it("needs enough text and words to tell", () => {
    expect(check("onweer ".repeat(59))).toBeNull();
    expect(check("onweer ".repeat(60))).toEqual(["onweer"]);
    expect(check("onweer ".repeat(60), { words: new Map([["het", 5]]) })).toBeNull();
    expect(check("天气很好".repeat(60), { language: "zh" })).toBeNull();
  });
});
