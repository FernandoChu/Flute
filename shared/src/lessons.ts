import { normalizeWord, tokenize } from "./tokenizer.js";

/** How many different words of a text have each status */
export function countStatuses(
  text: string,
  statusOf: (term: string) => number | undefined,
): Record<number, number> {
  const counts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  const terms = new Set<string>();
  for (const token of tokenize(text)) if (token.isWord) terms.add(normalizeWord(token.text));
  for (const term of terms) counts[statusOf(term) ?? 0]++;
  return counts;
}

const PREVIEW_LENGTH = 180;

/** The start of a text, on one line */
export function previewText(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > PREVIEW_LENGTH
    ? line.slice(0, PREVIEW_LENGTH).trimEnd() + "…"
    : line;
}
