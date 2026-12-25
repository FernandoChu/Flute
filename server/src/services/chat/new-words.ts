import { normalizeWord, tokenize, WordStatus } from "shared";

/** The status of every word that the user has saved */
export type Vocabulary = Map<string, WordStatus>;

/** Flute splits these into characters, which says little about their words */
const SPLIT_INTO_CHARACTERS = /^(zh|ja|ko)/;
/** With fewer words than this, almost everything would look new */
const ENOUGH_WORDS = 300;
const ENOUGH_TEXT = 60;
const EXAMPLES = 8;

/** These write all nouns with a capital, so it doesn't show which are names */
const CAPITAL_NOUNS = /^(de|lb)\b/;

const wordsIn = (text: string) =>
  tokenize(text)
    .filter((token) => token.isWord)
    .map((token) => normalizeWord(token.text));

/**
 * Words in Claude's latest replies that the user hasn't met yet, if there were
 * too many. Forms of words that they do know count as new too.
 */
export function tooManyNewWords({
  replies,
  earlier,
  written,
  vocabulary,
  language,
  limit,
}: {
  /** The latest ones, oldest first */
  replies: string[];
  /** Replies from before those. Their words aren't new anymore. */
  earlier: string[];
  /** What the user wrote. They know those words. */
  written: string[];
  vocabulary: Vocabulary;
  language: string;
  /** In percent */
  limit: number;
}): string[] | null {
  if (SPLIT_INTO_CHARACTERS.test(language)) return null;
  let met = 0;
  for (const status of vocabulary.values()) if (status !== WordStatus.New) met++;
  if (met < ENOUGH_WORDS) return null;

  const familiar = new Set([...written, ...earlier].flatMap(wordsIn));
  let total = 0;
  let count = 0;
  const unknown = new Map<string, number>();
  for (const reply of replies) {
    let startsSentence = true;
    for (const { text, isWord } of tokenize(reply)) {
      if (!isWord) {
        // Also a quote or a new line
        if (/[^\s,;()-]|\n/.test(text)) startsSentence = true;
        continue;
      }
      const isName =
        !startsSentence && /^\p{Lu}/u.test(text) && !CAPITAL_NOUNS.test(language);
      startsSentence = false;
      if (/\p{N}/u.test(text)) continue;
      const term = normalizeWord(text);
      const status = vocabulary.get(term) ?? WordStatus.New;
      if (status === WordStatus.Ignored || (isName && status === WordStatus.New)) continue;
      total++;
      if (status !== WordStatus.New || familiar.has(term)) continue;
      count++;
      unknown.set(term, (unknown.get(term) ?? 0) + 1);
    }
    for (const term of wordsIn(reply)) familiar.add(term);
  }
  if (total < ENOUGH_TEXT || (count / total) * 100 <= limit) return null;
  return [...unknown]
    .sort(([, a], [, b]) => b - a)
    .slice(0, EXAMPLES)
    .map(([term]) => term);
}
