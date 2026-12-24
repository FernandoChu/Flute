import { describe, it, expect } from "bun:test";
import {
  tokenize,
  normalizeWord,
  extractSentence,
  mapWordsToSentences,
  splitByTerm,
} from "./tokenizer";

describe("tokenize", () => {
  it("splits simple English text into word and non-word tokens", () => {
    const tokens = tokenize("Hello world");
    expect(tokens).toEqual([
      { text: "Hello", isWord: true },
      { text: " ", isWord: false },
      { text: "world", isWord: true },
    ]);
  });

  it("handles punctuation as separate non-word tokens", () => {
    const tokens = tokenize("Hello, world!");
    expect(tokens).toHaveLength(5);
    expect(tokens[0]).toEqual({ text: "Hello", isWord: true });
    expect(tokens[1]).toEqual({ text: ",", isWord: false });
    expect(tokens[2]).toEqual({ text: " ", isWord: false });
    expect(tokens[3]).toEqual({ text: "world", isWord: true });
    expect(tokens[4]).toEqual({ text: "!", isWord: false });
  });

  it("handles apostrophes and hyphens within words", () => {
    const tokens = tokenize("don't well-known");
    const words = tokens.filter((t) => t.isWord);
    expect(words.map((w) => w.text)).toEqual(["don't", "well-known"]);
  });

  it("handles accented characters", () => {
    const tokens = tokenize("café résumé");
    const words = tokens.filter((t) => t.isWord);
    expect(words.map((w) => w.text)).toEqual(["café", "résumé"]);
  });

  it("tokenizes CJK characters individually", () => {
    const tokens = tokenize("你好世界");
    expect(tokens).toHaveLength(4);
    expect(tokens.every((t) => t.isWord)).toBe(true);
    expect(tokens.map((t) => t.text)).toEqual(["你", "好", "世", "界"]);
  });

  it("handles mixed CJK and Latin text", () => {
    const tokens = tokenize("Hello 你好");
    const words = tokens.filter((t) => t.isWord);
    expect(words.map((t) => t.text)).toEqual(["Hello", "你", "好"]);
  });

  it("handles Japanese hiragana and katakana", () => {
    const tokens = tokenize("こんにちは");
    expect(tokens).toHaveLength(5);
    expect(tokens.every((t) => t.isWord)).toBe(true);
  });

  it("returns empty array for empty string", () => {
    expect(tokenize("")).toEqual([]);
  });

  it("handles multiline text", () => {
    const tokens = tokenize("line one\nline two");
    const words = tokens.filter((t) => t.isWord);
    expect(words.map((t) => t.text)).toEqual(["line", "one", "line", "two"]);
  });
});

describe("normalizeWord", () => {
  it("lowercases text", () => {
    expect(normalizeWord("Hello")).toBe("hello");
  });

  it("trims whitespace", () => {
    expect(normalizeWord("  hello  ")).toBe("hello");
  });

  it("handles already-normalized text", () => {
    expect(normalizeWord("hello")).toBe("hello");
  });

});

describe("typographic apostrophes", () => {
  const words = (text: string) =>
    tokenize(text)
      .filter((t) => t.isWord)
      .map((t) => t.text);

  it("keeps them inside words", () => {
    expect(words("zo’n don’t")).toEqual(["zo’n", "don’t"]);
  });

  it("treats them as quotes at the edge of a word", () => {
    expect(words("‘Hello there’ she said")).toEqual([
      "Hello",
      "there",
      "she",
      "said",
    ]);
  });

  it("matches words saved with a straight apostrophe", () => {
    expect(normalizeWord("Don’t")).toBe(normalizeWord("don't"));
  });

  it("keeps leading straight apostrophes, as in Dutch", () => {
    expect(words("'t is 's avonds")).toEqual(["'t", "is", "'s", "avonds"]);
  });
});

describe("tokenize edge cases", () => {
  it("doesn't count lone punctuation as a word", () => {
    expect(tokenize("你 - '").filter((t) => t.isWord)).toHaveLength(1);
  });

  it("never loses text", () => {
    const text = "“Zo’n’ dag” — l’homme’s 3½ 你好-x, e\u0301te\n’’ 'a’";
    expect(tokenize(text).map((t) => t.text).join("")).toBe(text);
  });
});

describe("extractSentence", () => {
  it("matches whole words", () => {
    expect(extractSentence("I want it. It is an egg.", "an")).toBe(
      "It is an egg.",
    );
  });

  it("finds phrases", () => {
    expect(extractSentence("One. Two big dogs. Three.", "big dogs")).toBe(
      "Two big dogs.",
    );
  });

  it("splits CJK sentences", () => {
    expect(extractSentence("你好。世界很大。", "世")).toBe("世界很大。");
  });

  it("returns null when the term is absent", () => {
    expect(extractSentence("One. Two.", "three")).toBeNull();
  });
});

describe("mapWordsToSentences", () => {
  it("uses the first sentence and handles object property names", () => {
    const map = mapWordsToSentences("The constructor ran. The end.");
    expect(map.get("the")).toBe("The constructor ran.");
    expect(map.get("constructor")).toBe("The constructor ran.");
    expect(map.get("tostring")).toBeUndefined();
  });
});

describe("splitByTerm", () => {
  it("puts whole-word matches at odd positions", () => {
    expect(splitByTerm("An ant wants an egg", "an")).toEqual([
      "",
      "An",
      " ant wants ",
      "an",
      " egg",
    ]);
  });

  it("accepts either apostrophe", () => {
    expect(splitByTerm("Ik zie zo’n hond", "zo'n")[1]).toBe("zo’n");
  });

  it("matches inside CJK text", () => {
    expect(splitByTerm("你好世界", "好")).toEqual(["你", "好", "世界"]);
  });

  it("escapes special characters", () => {
    expect(splitByTerm("a+b", "(")).toEqual(["a+b"]);
  });
});
