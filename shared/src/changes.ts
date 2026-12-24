import { WordStatus, type Word } from "./types.js";

/** What can be changed about a word while reading */
export interface WordFields {
  status: number;
  translation: string | null;
  notes: string | null;
  contextSentence: string | null;
}

export type WordFieldChanges = {
  [K in keyof WordFields]?: {
    /** What it was before, to notice when another device changed it too */
    from: WordFields[K];
    to: WordFields[K];
  };
};

/**
 * A change made while reading. The browser keeps it until the server has it,
 * which can be days later, or more than once if the answer got lost.
 */
export type Change = {
  /** So that the server makes the change only once */
  id: string;
  /** When it was made, by the clock of the device */
  at: number;
} & ChangeContent;

export type WordChange =
  | { type: "word"; languageId: number; term: string; fields: WordFieldChanges }
  /** Turning a page. Only words that are New change. */
  | {
      type: "mark-known";
      languageId: number;
      words: { term: string; contextSentence?: string }[];
    }
  /** Undo a `mark-known`, which added some words and updated others */
  | { type: "unmark-known"; languageId: number; created: string[]; updated: string[] };

export type ChangeContent =
  | WordChange
  | { type: "progress"; lessonId: string; currentPage: number; position: number };

/** The words that a change is about */
export function termsOf(change: ChangeContent): string[] {
  switch (change.type) {
    case "word":
      return [change.term];
    case "mark-known":
      return change.words.map((w) => w.term);
    case "unmark-known":
      return [...change.created, ...change.updated];
    case "progress":
      return [];
  }
}

/** A word that the server doesn't have yet. It has no id. */
function newWord(languageId: number, term: string): Word {
  const never = new Date(0).toISOString() as unknown as Date;
  return {
    id: "",
    userId: "",
    languageId,
    term,
    translation: null,
    status: WordStatus.New,
    notes: null,
    contextSentence: null,
    contextSentenceTranslation: null,
    createdAt: never,
    updatedAt: never,
  };
}

/**
 * What the server will do with a change, to show it right away. Returns the
 * words that change, with null for those that are deleted.
 */
export function previewChange(
  change: WordChange,
  getWord: (term: string) => Word | undefined,
): Map<string, Word | null> {
  const result = new Map<string, Word | null>();
  const { languageId } = change;
  switch (change.type) {
    case "word": {
      const word = { ...(getWord(change.term) ?? newWord(languageId, change.term)) };
      for (const [field, value] of Object.entries(change.fields))
        Object.assign(word, { [field]: value.to });
      result.set(change.term, word);
      break;
    }
    case "mark-known":
      for (const { term, contextSentence } of change.words) {
        const word = getWord(term);
        if (word && word.status !== WordStatus.New) continue;
        result.set(term, {
          ...(word ?? {
            ...newWord(languageId, term),
            contextSentence: contextSentence ?? null,
          }),
          status: WordStatus.Known,
        });
      }
      break;
    case "unmark-known": {
      const created = new Set(change.created);
      for (const term of termsOf(change)) {
        const word = getWord(term);
        if (word?.status !== WordStatus.Known) continue;
        const isEmpty = word.translation === null && word.notes === null;
        result.set(
          term,
          created.has(term) && isEmpty ? null : { ...word, status: WordStatus.New },
        );
      }
      break;
    }
  }
  return result;
}
