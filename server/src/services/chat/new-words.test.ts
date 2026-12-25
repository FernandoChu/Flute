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
  const check = (reply: string, options: Partial<Parameters<typeof tooManyNewWords>[0]> = {}) =>
    tooManyNewWords({
      replies: [reply],
      earlier: [],
      written: [],
      vocabulary: vocabulary(),
      language: "nl",
      limit: 15,
      ...options,
    });

  it("counts how often new words are used", () => {
    expect(check(known)).toBeNull();
    expect(check(known + "onweer ".repeat(10), { limit: 10 })).toEqual(["onweer"]);
    // 10 of 70 are new, and then 12 of 72
    expect(check(known + "onweer ".repeat(10))).toBeNull();
    expect(check(known + "onweer bliksem ".repeat(6))).toEqual(["onweer", "bliksem"]);
  });

  it("skips ignored words, numbers and what the user wrote", () => {
    expect(check(known + "Amsterdam ".repeat(30), { vocabulary: vocabulary([["amsterdam", 6]]) })).toBeNull();
    expect(check(known + "1984 3e ".repeat(30))).toBeNull();
    expect(check(known + "onweer ".repeat(30), { written: ["Wat een Onweer!"] })).toBeNull();
  });

  it("skips names, except in languages where all nouns have capitals", () => {
    const text = known + "Het is Dina, Yasei. ".repeat(10);
    expect(check(text)).toBeNull();
    expect(check(text, { language: "de" })).toEqual(["dina", "yasei"]);
    // The start of a sentence says nothing
    expect(check(known + "Onweer! ".repeat(20))).toEqual(["onweer"]);
  });

  it("only counts words in the first reply that has them", () => {
    const text = known + "onweer ".repeat(20);
    expect(check(text, { earlier: ["Wat een onweer."] })).toBeNull();
    // 20 of 160
    expect(check("", { replies: [text, text], limit: 13 })).toBeNull();
    expect(check("", { replies: [text, text], limit: 12 })).toEqual(["onweer"]);
  });

  it("gives the most used words first", () => {
    expect(check(known + "bliksem " + "onweer ".repeat(20))).toEqual(["onweer", "bliksem"]);
  });

  it("needs enough text and words to tell", () => {
    expect(check("onweer ".repeat(59))).toBeNull();
    expect(check("onweer ".repeat(60))).toEqual(["onweer"]);
    expect(check("onweer ".repeat(60), { vocabulary: new Map([["het", 5]]) })).toBeNull();
    expect(check("天气很好".repeat(60), { language: "zh" })).toBeNull();
  });
});
