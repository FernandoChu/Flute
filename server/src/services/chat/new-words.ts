import { normalizeWord, tokenize, WordStatus, type Difficulty } from "shared";

/** The status of every word that the user has saved */
export type Vocabulary = Map<string, WordStatus>;

/** Flute splits these into characters, which says little about their words */
const SPLIT_INTO_CHARACTERS = /^(zh|ja|ko)/;
/** With fewer words than this, almost everything would look new */
const ENOUGH_WORDS = 300;
const ENOUGH_TEXT = 60;
const EXAMPLES = 8;

/** The share of new words in a text that's still comfortable to read */
const COMFORTABLE: Record<Difficulty, number> = { easy: 0.08, right: 0.15, hard: 0.25 };

/**
 * Words in Claude's latest replies that the user hasn't met yet, if there were
 * too many. Forms of words that they do know count as new too, so this needs
 * some margin.
 */
export function tooManyNewWords(
  replies: string[],
  /** What the user wrote. They know those words. */
  written: string[],
  vocabulary: Vocabulary,
  language: string,
  difficulty: Difficulty,
): string[] | null {
  if (SPLIT_INTO_CHARACTERS.test(language)) return null;
  let met = 0;
  for (const status of vocabulary.values()) if (status !== WordStatus.New) met++;
  if (met < ENOUGH_WORDS) return null;

  const used = new Set(
    written.flatMap((text) => tokenize(text).map((token) => normalizeWord(token.text))),
  );
  let total = 0;
  let count = 0;
  const unknown = new Set<string>();
  for (const reply of replies) {
    for (const { text, isWord } of tokenize(reply)) {
      if (!isWord || /\p{N}/u.test(text)) continue;
      const term = normalizeWord(text);
      const status = vocabulary.get(term) ?? WordStatus.New;
      if (status === WordStatus.Ignored) continue;
      total++;
      if (status !== WordStatus.New || used.has(term)) continue;
      count++;
      unknown.add(term);
    }
  }
  if (total < ENOUGH_TEXT || count / total <= COMFORTABLE[difficulty]) return null;
  return [...unknown].slice(0, EXAMPLES);
}
