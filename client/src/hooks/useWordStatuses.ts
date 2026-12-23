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
    getWord: (term: string): Word | undefined => words.get(term),
  };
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

  /** Mark words as Known. The server leaves words with another status alone. */
  const markKnown = useCallback(
    async (words: { term: string; contextSentence?: string }[]) => {
      if (words.length === 0) return;
      const res = await apiFetch<{ data: Word[] }>("/words/mark-known", {
        method: "POST",
        body: JSON.stringify({ languageId, words }),
      });
      store.setWords(res.data);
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
