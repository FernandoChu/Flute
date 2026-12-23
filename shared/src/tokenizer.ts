export interface Token {
  text: string;
  isWord: boolean;
}

// Scripts tokenized one character at a time
const CJK =
  "\\u4e00-\\u9fff" + // CJK Unified Ideographs
  "\\u3400-\\u4dbf" + // CJK Unified Ideographs Extension A
  "\\u{20000}-\\u{2a6df}" + // CJK Unified Ideographs Extension B
  "\\uf900-\\ufaff" + // CJK Compatibility Ideographs
  "\\u3040-\\u309f" + // Hiragana
  "\\u30a0-\\u30ff" + // Katakana
  "\\uac00-\\ud7af"; // Hangul Syllables

const LETTER = "\\p{L}\\p{M}\\p{N}";

const TOKEN_SOURCE = [
  `[${CJK}]`,
  // Letters, numbers, apostrophes and hyphens. A typographic apostrophe only
  // counts between letters, because it is also a closing quote.
  `(?:(?![${CJK}])[${LETTER}'-]|(?<=[${LETTER}])’(?=[${LETTER}]))+`,
  `\\s+`,
  `[^${LETTER}'\\-\\s]+`,
].join("|");

/**
 * Tokenize text into word and non-word tokens.
 * Words are sequences of letters, numbers, apostrophes, and hyphens; each CJK
 * character is its own word. Everything else is non-word.
 */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const [segment] of text.matchAll(new RegExp(TOKEN_SOURCE, "gu"))) {
    tokens.push({ text: segment, isWord: /[\p{L}\p{N}]/u.test(segment) });
  }
  return tokens;
}

/** Normalize a word for lookup: lowercase, trim, straight apostrophes */
export function normalizeWord(word: string): string {
  return word.toLowerCase().replace(/’/g, "'").trim();
}

function splitSentences(text: string): string[] {
  // Split after .!? followed by whitespace, after CJK sentence marks, and at
  // newlines
  return text
    .split(/(?<=[.!?])\s+|(?<=[。！？])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Map each normalized word in the text to the first sentence containing it. */
export function mapWordsToSentences(text: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const sentence of splitSentences(text)) {
    for (const token of tokenize(sentence)) {
      if (!token.isWord) continue;
      const term = normalizeWord(token.text);
      if (!result.has(term)) result.set(term, sentence);
    }
  }
  return result;
}

/**
 * Extract the first sentence containing the given term. Whole words are
 * preferred, so "an" doesn't match "want".
 */
export function extractSentence(text: string, term: string): string | null {
  const normalized = normalizeWord(term);
  if (!normalized) return null;
  return (
    mapWordsToSentences(text).get(normalized) ??
    splitSentences(text).find((s) => normalizeWord(s).includes(normalized)) ??
    null
  );
}

/**
 * Split a sentence around occurrences of a term. Odd entries are the matches.
 */
export function splitByTerm(sentence: string, term: string): string[] {
  const pattern = term
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/['’]/g, "['’]");
  if (!pattern) return [sentence];
  // CJK text has no word boundaries to check.
  const boundary = `(?![${CJK}])[${LETTER}]`;
  return sentence.split(
    new RegExp(
      `(?<!${boundary})(${pattern})(?!${boundary})`,
      "giu",
    ),
  );
}
