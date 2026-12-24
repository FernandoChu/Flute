import { useState, useCallback, useSyncExternalStore, useEffect } from "react";
import { normalizeWord } from "shared";
import type { Word } from "shared";
import { apiFetch } from "../lib/api";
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
    setWords(wordList: Word[]) {
      for (const w of wordList) words.set(w.term, w);
      notify();
    },
    removeWords(wordList: Word[]) {
      for (const w of wordList) words.delete(w.term);
      notify();
    },
    getWord: (term: string): Word | undefined => words.get(term),
  };
}

type WordStore = ReturnType<typeof createWordStore>;

/** The stores in use, by language. Undo can be pressed in the next lesson. */
const openStores = new Map<WordStore, number>();

/** Words that `markKnown` changed */
export interface MarkedWords {
  created: string[];
  updated: string[];
}

/** Undo `markKnown`. Returns how many words are new again. */
export async function unmarkKnown(changed: MarkedWords): Promise<number> {
  const { data } = await apiFetch<{ data: { deleted: Word[]; reset: Word[] } }>(
    "/words/unmark-known",
    { method: "POST", body: JSON.stringify(changed) },
  );
  for (const [store, languageId] of openStores) {
    const inLanguage = (w: Word) => w.languageId === languageId;
    store.removeWords(data.deleted.filter(inLanguage));
    store.setWords(data.reset.filter(inLanguage));
  }
  return data.deleted.length + data.reset.length;
}

export interface WordChanges {
  translation?: string | null;
  status?: number;
  notes?: string | null;
  contextSentence?: string;
}

export function useWordStatuses(languageId: number | null) {
  const [store] = useState(createWordStore);
  const [loadedLanguageId, setLoadedLanguageId] = useState<number | null>(null);
  const { toast } = useToast();

  // Subscribe to store version to trigger re-render when any word changes
  const version = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);

  useEffect(() => {
    if (!languageId) return;

    openStores.set(store, languageId);
    let cancelled = false;
    apiFetch<{ data: Word[] }>(`/words?languageId=${languageId}`).then(
      (res) => {
        if (cancelled) return;
        store.setAll(res.data);
        setLoadedLanguageId(languageId);
      },
      () => {
        if (!cancelled)
          toast("Couldn't load your saved words. Reload the page.", "error");
      },
    );

    return () => {
      cancelled = true;
      openStores.delete(store);
    };
  }, [languageId, store, toast]);

  const getWord = useCallback(
    (term: string): Word | undefined => store.getWord(normalizeWord(term)),
    [store],
  );

  const updateWord = useCallback(
    async (term: string, data: WordChanges): Promise<Word> => {
      const normalized = normalizeWord(term);
      const existing = store.getWord(normalized);
      const res = existing
        ? await apiFetch<{ data: Word }>(`/words/${existing.id}`, {
            method: "PUT",
            body: JSON.stringify(data),
          })
        : await apiFetch<{ data: Word }>("/words", {
            method: "POST",
            body: JSON.stringify({ languageId, term: normalized, ...data }),
          });
      store.setWords([res.data]);
      return res.data;
    },
    [languageId, store],
  );

  /**
   * Mark words as Known. The server leaves words with another status alone, and
   * tells which ones it changed.
   */
  const markKnown = useCallback(
    async (
      words: { term: string; contextSentence?: string }[],
    ): Promise<MarkedWords> => {
      if (words.length === 0) return { created: [], updated: [] };
      const { data } = await apiFetch<{
        data: { words: Word[]; changed: MarkedWords };
      }>("/words/mark-known", {
        method: "POST",
        body: JSON.stringify({ languageId, words }),
      });
      store.setWords(data.words);
      return data.changed;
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
