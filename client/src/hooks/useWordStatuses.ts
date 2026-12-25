import { useState, useCallback, useSyncExternalStore, useEffect } from "react";
import {
  normalizeWord,
  previewChange,
  WordStatus,
  type Word,
  type WordChange,
  type WordFieldChanges,
  type WordFields,
} from "shared";
import {
  getLastOrder,
  makeChange,
  subscribeToSavedWords,
  withChangesSince,
} from "../lib/offline/changes";
import { copiedWords, fetchOrCopy } from "../lib/offline/copy";
import { useToast } from "../components/Toast";

/**
 * External store for word statuses.
 * Avoids O(n) re-renders by letting each WordToken subscribe to its own term.
 */

type Listener = () => void;

function createWordStore() {
  // A Map, because text contains words like "constructor" that exist on
  // every plain object
  let words = new Map<string, Word>();
  let version = 0;
  const listeners = new Set<Listener>();

  function notify() {
    version++;
    listeners.forEach((l) => l());
  }

  return {
    getSnapshot: () => version,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setAll(wordList: Word[]) {
      words = new Map(wordList.map((w) => [w.term, w]));
      notify();
    },
    /** Null for words that no longer exist */
    update(changed: Map<string, Word | null>) {
      for (const [term, word] of changed)
        if (word) words.set(term, word);
        else words.delete(term);
      notify();
    },
    getWord: (term: string): Word | undefined => words.get(term),
  };
}

type WordStore = ReturnType<typeof createWordStore>;

/** The stores in use, by language. Undo can be pressed in the next lesson. */
const openStores = new Map<WordStore, number>();

/** Show a change to words right away, and save it. Returns how many changed. */
function changeWords(change: WordChange): number {
  let count = 0;
  for (const [store, languageId] of openStores) {
    if (languageId !== change.languageId) continue;
    const changed = previewChange(change, store.getWord);
    store.update(changed);
    count = Math.max(count, changed.size);
  }
  makeChange(change);
  return count;
}

/** Words that `markKnown` changed: some were added, others updated */
export interface MarkedWords {
  languageId: number;
  created: string[];
  updated: string[];
}

/** Undo `markKnown`. Returns how many words are new again. */
export const unmarkKnown = (marked: MarkedWords): number =>
  changeWords({ type: "unmark-known", ...marked });

/** The words of a text that are still New, for `markKnown` */
export const findNewWords = (
  /** From `mapWordsToSentences` */
  sentences: Map<string, string>,
  getWord: (term: string) => Word | undefined,
) =>
  [...sentences]
    .filter(([term]) => (getWord(term)?.status ?? WordStatus.New) === WordStatus.New)
    .map(([term, contextSentence]) => ({ term, contextSentence }));

export type WordChanges = Partial<WordFields>;

export function useWordStatuses(languageId: number | null) {
  const [store] = useState(createWordStore);
  const [loadedLanguageId, setLoadedLanguageId] = useState<number | null>(null);
  const { toast } = useToast();

  // Subscribe to store version to trigger re-render when any word changes
  const version = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => {
    if (!languageId) return;

    let cancelled = false;
    const order = getLastOrder();
    fetchOrCopy<Word[]>(`/words?languageId=${languageId}`, copiedWords(languageId)).then(
      (res) => {
        if (cancelled) return;
        store.setAll(withChangesSince(res.data, languageId, order));
        openStores.set(store, languageId);
        setLoadedLanguageId(languageId);
      },
      () => {
        if (!cancelled)
          toast("Couldn't load your saved words. Reload the page.", "error");
      },
    );
    const unsubscribe = subscribeToSavedWords((saved) => {
      if (openStores.get(store) === saved.languageId) store.update(saved.words);
    });

    return () => {
      cancelled = true;
      unsubscribe();
      openStores.delete(store);
    };
  }, [languageId, store, toast]);

  const getWord = useCallback(
    (term: string): Word | undefined => store.getWord(normalizeWord(term)),
    [store],
  );

  const updateWord = useCallback(
    (term: string, data: WordChanges) => {
      if (!languageId) return;
      const normalized = normalizeWord(term);
      const current = store.getWord(normalized);
      const before: WordFields = {
        status: current?.status ?? WordStatus.New,
        translation: current?.translation ?? null,
        notes: current?.notes ?? null,
        contextSentence: current?.contextSentence ?? null,
      };
      const fields: WordFieldChanges = Object.fromEntries(
        Object.entries(data)
          .map(([field, to]) => ({ field, from: before[field as keyof WordFields], to }))
          .filter(({ from, to }) => to !== undefined && from !== to)
          .map(({ field, from, to }) => [field, { from, to }]),
      );
      if (current && Object.keys(fields).length === 0) return;
      changeWords({ type: "word", languageId, term: normalized, fields });
    },
    [languageId, store],
  );

  /**
   * Mark words as Known. Only words that are New or not saved yet change.
   * Returns what changed, or null if that isn't known.
   */
  const markKnown = useCallback(
    (words: { term: string; contextSentence?: string }[]): MarkedWords | null => {
      if (!languageId || words.length === 0) return null;
      const isLoaded = openStores.has(store);
      const isSaved = ({ term }: { term: string }) => store.getWord(term) !== undefined;
      const marked = {
        languageId,
        created: words.filter((w) => !isSaved(w)).map((w) => w.term),
        updated: words.filter(isSaved).map((w) => w.term),
      };
      changeWords({ type: "mark-known", languageId, words });
      return isLoaded ? marked : null;
    },
    [languageId, store],
  );

  return {
    getWord,
    updateWord,
    markKnown,
    version,
    /** Until this is true, a missing word may just not be loaded yet. */
    loaded: languageId !== null && loadedLanguageId === languageId,
  };
}
