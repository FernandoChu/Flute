import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, isOfflineError } from "../../lib/api";
import { copiedDictionaries, fetchOrCopy } from "../../lib/offline/copy";
import { isTouch, useIsTouch } from "../../lib/touch";
import {
  useReaderSettings,
  FONT_FAMILY_FOR_BODY_FONT,
} from "../../hooks/useReaderSettings";
import { useSpeech } from "../../hooks/useSpeech";
import { getTextBlock, useTextSelection } from "../../hooks/useTextSelection";
import {
  getSentenceWords,
  useReaderNavigation,
} from "../../hooks/useReaderNavigation";
import { useWordStatuses, type WordChanges } from "../../hooks/useWordStatuses";
import { useToast } from "../Toast";
import SelectionBar from "./SelectionBar";
import SelectionBubble from "./SelectionBubble";
import WordPopup from "./WordPopup";

/** Shown above a word or phrase while its translation loads */
const PENDING = "\u2026";

interface Target {
  term: string;
  element: HTMLElement;
}

/**
 * What can be done with the words of a text: translate, listen, save. For the
 * `TokenizedText`s in `containerRef`, which get `textProps`. Tokens need
 * different positions in each of them. Put `popups` next to the container.
 */
export function useInteractiveText({
  containerRef,
  languageId,
  sourceLang,
  targetLang,
  findSentence,
  onPrevPage,
  onNextPage,
  onExplain,
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  languageId: number | null;
  sourceLang: string | undefined;
  targetLang: string | undefined;
  /** The sentence that is saved with a word */
  findSentence: (term: string) => string | null;
  onPrevPage?: () => void;
  onNextPage?: () => void;
  /** Adds a shortcut and buttons for this */
  onExplain?: (text: string, tokenIdx: number) => void;
}) {
  const [popup, setPopup] = useState<Target | null>(null);
  const [wordPopupTarget, setWordPopupTarget] = useState<Target | null>(null);
  // The last phrase that was selected
  const [phraseTarget, setPhraseTarget] = useState<{
    phrase: string;
    anchorIdx: number;
  } | null>(null);
  const showBar = useIsTouch();
  const [persistedTranslations, setPersistedTranslations] = useState<
    Map<number, string>
  >(new Map());
  const [showTranslations, setShowTranslations] = useState(true);
  const [phraseGroups, setPhraseGroups] = useState<Map<number, number[]>>(
    new Map(),
  );
  const { settings: readerSettings } = useReaderSettings();
  const { toast } = useToast();
  const showError = useCallback(
    (err: unknown) =>
      toast(err instanceof Error ? err.message : "Something went wrong", "error"),
    [toast],
  );

  const { data: dictionaryData } = useQuery({
    queryKey: ["dictionaries"],
    queryFn: () =>
      fetchOrCopy<{ languageId: number; label: string; urlTemplate: string }[]>(
        "/settings/dictionaries",
        copiedDictionaries,
      ),
  });
  const dictionaryLinks = useMemo(
    () =>
      dictionaryData?.data.filter((d) => d.languageId === languageId) ?? [],
    [dictionaryData, languageId],
  );
  const {
    getWord,
    updateWord,
    markKnown,
    version: wordVersion,
    loaded: wordsLoaded,
  } = useWordStatuses(languageId);

  // Save changes to a word, along with the sentence it was first seen in
  const saveWord = useCallback(
    (term: string, data: WordChanges) => {
      const needsSentence = wordsLoaded && !getWord(term)?.contextSentence;
      updateWord(term, {
        ...data,
        contextSentence: needsSentence
          ? (findSentence(term) ?? undefined)
          : undefined,
      });
    },
    [getWord, updateWord, wordsLoaded, findSentence],
  );

  const handleSetStatus = useCallback(
    (term: string, status: number) => {
      saveWord(term, { status });
    },
    [saveWord],
  );

  const handleSetPopup = useCallback((p: Target | null) => {
    setPopup(p);
    setWordPopupTarget(null);
    setPhraseTarget(null);
  }, []);

  const {
    phrasePopup,
    closePhrasePopup,
    selectPhrase,
    hoveredTokenIdxRef,
    dragStore,
  } = useTextSelection(
    containerRef,
    () => {
      setPopup(null);
      setWordPopupTarget(null);
      setPhraseTarget(null);
    },
    (element) => openDetails(element),
  );

  const closeSelection = useCallback(() => {
    setPopup(null);
    setWordPopupTarget(null);
    setPhraseTarget(null);
    closePhrasePopup();
  }, [closePhrasePopup]);

  const handleExpandPopup = useCallback(() => {
    if (!popup) return;
    // Showing the translation re-created the word's element
    const idx = popup.element.dataset.tokenIdx;
    const element =
      containerRef.current?.querySelector<HTMLElement>(
        `[data-word-token][data-token-idx="${idx}"]`,
      ) ?? popup.element;
    setWordPopupTarget({ term: popup.term, element });
  }, [popup, containerRef]);

  const toggleTranslations = useCallback(() => {
    setShowTranslations((prev) => !prev);
  }, []);

  const clearTranslations = useCallback(() => {
    setPersistedTranslations(new Map());
    setPhraseGroups(new Map());
    // So that clicking the same word translates it again
    setPopup(null);
  }, []);

  const handleRemoveTranslation = useCallback((idx: number) => {
    setPersistedTranslations((prev) => {
      const next = new Map(prev);
      next.delete(idx);
      return next;
    });
    setPhraseGroups((prev) => {
      if (!prev.has(idx)) return prev;
      const next = new Map(prev);
      next.delete(idx);
      return next;
    });
    setPopup((prev) =>
      Number(prev?.element.dataset.tokenIdx) === idx ? null : prev,
    );
  }, []);

  const lastPhraseRef = useRef<string | null>(null);
  const playTtsText = useSpeech(sourceLang, showError);

  const handlePlayTts = useCallback(
    () => playTtsText(lastPhraseRef.current),
    [playTtsText],
  );

  // The word that "p" reads out, however it was selected
  useEffect(() => {
    if (popup) lastPhraseRef.current = popup.term;
  }, [popup]);

  const selected = popup
    ? { text: popup.term, tokenIdx: Number(popup.element.dataset.tokenIdx) }
    : phraseTarget && { text: phraseTarget.phrase, tokenIdx: phraseTarget.anchorIdx };
  const { syncSelectedIdx } = useReaderNavigation(containerRef, {
    popup,
    setPopup: handleSetPopup,
    closePhrasePopup,
    hoveredTokenIdxRef,
    getWord,
    onSetStatus: handleSetStatus,
    onExpandPopup: handleExpandPopup,
    onToggleTranslations: toggleTranslations,
    onClearTranslations: clearTranslations,
    onPrevPage,
    onNextPage,
    onPlayTts: handlePlayTts,
    onExplain: () => {
      if (selected) onExplain?.(selected.text, selected.tokenIdx);
    },
  });

  function openDetails(element: HTMLElement) {
    const term = element.dataset.wordText ?? element.textContent ?? "";
    syncSelectedIdx(element);
    closePhrasePopup();
    setPhraseTarget(null);
    setPopup({ term, element });
    setWordPopupTarget({ term, element });
  }

  const toldOffline = useRef(false);
  const persistedTranslationsRef = useRef(persistedTranslations);
  persistedTranslationsRef.current = persistedTranslations;
  const phraseGroupsRef = useRef(phraseGroups);
  phraseGroupsRef.current = phraseGroups;

  useEffect(() => {
    // A saved word may already have a translation, so wait for them to load
    if (!popup || !wordsLoaded) return;
    const idx = Number(popup.element.dataset.tokenIdx);
    // A phrase's translation is stored at its first word. Keep it there.
    const startsPhrase = phraseGroupsRef.current.has(idx);
    if (persistedTranslationsRef.current.has(idx) && !startsPhrase) return;

    const { term } = popup;
    const saved = getWord(term)?.translation;
    if (saved && startsPhrase) return;
    if (saved) {
      setPersistedTranslations((prev) => new Map(prev).set(idx, saved));
      return;
    }

    if (!sourceLang || !targetLang) return;

    // Replace the placeholder, unless it was removed in the meantime. This runs
    // even if another word was selected since, or the placeholder would stay.
    const resolvePlaceholder = (translation: string | null) =>
      setPersistedTranslations((prev) => {
        if (startsPhrase || prev.get(idx) !== PENDING) return prev;
        const next = new Map(prev);
        if (translation) next.set(idx, translation);
        else next.delete(idx);
        return next;
      });

    if (!startsPhrase)
      setPersistedTranslations((prev) => new Map(prev).set(idx, PENDING));
    apiFetch<{ data: { translation: string } }>("/translate/word", {
      method: "POST",
      body: JSON.stringify({ term, sourceLang, targetLang }),
    })
      .then(({ data: { translation } }) => {
        resolvePlaceholder(translation);
        // Don't replace a translation typed in while waiting
        if (translation && !getWord(term)?.translation)
          saveWord(term, { translation });
      })
      .catch((err) => {
        resolvePlaceholder(null);
        // Once is enough: the reader may just want to see or change the status
        if (isOfflineError(err)) {
          if (toldOffline.current) return;
          toldOffline.current = true;
          toast("New words can't be translated offline.", "info");
        } else showError(err);
      });
  }, [popup, getWord, saveWord, sourceLang, targetLang, wordsLoaded, showError, toast]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    function handleContextMenu(e: MouseEvent) {
      // Holding a finger is handled by useTextSelection
      if (isTouch()) {
        e.preventDefault();
        return;
      }
      const el = (e.target as HTMLElement).closest<HTMLElement>(
        "[data-word-token]",
      );
      if (!el) return;
      e.preventDefault();
      openDetails(el);
    }

    container.addEventListener("contextmenu", handleContextMenu);
    return () =>
      container.removeEventListener("contextmenu", handleContextMenu);
  });

  const phrasePopupRef = useRef(phrasePopup);
  useEffect(() => {
    if (!phrasePopup || languageId === null) return;
    if (phrasePopup === phrasePopupRef.current) return;
    phrasePopupRef.current = phrasePopup;

    const { anchorWordIdx, allTokenIndices, phrase } = phrasePopup;
    lastPhraseRef.current = phrase;
    setPhraseTarget({ phrase, anchorIdx: anchorWordIdx });

    if (!sourceLang || !targetLang) return;

    setPhraseGroups((prev) =>
      new Map(prev).set(anchorWordIdx, allTokenIndices),
    );
    setPersistedTranslations((prev) =>
      new Map(prev).set(anchorWordIdx, PENDING),
    );
    closePhrasePopup();

    apiFetch<{ data: { translation: string } }>("/translate/sentence", {
      method: "POST",
      body: JSON.stringify({ sentence: phrase, sourceLang, targetLang }),
    })
      .then((res) => {
        setPersistedTranslations((prev) =>
          // Unless it was removed in the meantime
          prev.get(anchorWordIdx) === PENDING
            ? new Map(prev).set(anchorWordIdx, res.data.translation)
            : prev,
        );
      })
      .catch((err) => {
        showError(err);
        setPersistedTranslations((prev) => {
          const next = new Map(prev);
          next.delete(anchorWordIdx);
          return next;
        });
        setPhraseGroups((prev) => {
          const next = new Map(prev);
          next.delete(anchorWordIdx);
          return next;
        });
      });
  }, [phrasePopup, languageId, sourceLang, targetLang, closePhrasePopup, showError]);

  const handleWordClick = useCallback(
    (term: string, element: HTMLElement) => {
      closePhrasePopup();
      syncSelectedIdx(element);
      setWordPopupTarget(null);
      setPhraseTarget(null);
      setShowTranslations(true);
      // Clicking the same word again deselects it. Compare positions, because
      // the text can contain the word more than once.
      const idx = element.dataset.tokenIdx;
      setPopup((prev) =>
        prev?.element.dataset.tokenIdx === idx ? null : { term, element },
      );
    },
    [closePhrasePopup, syncSelectedIdx],
  );

  const handleUpdateWord = useCallback(
    (data: WordChanges) => {
      if (wordPopupTarget) saveWord(wordPopupTarget.term, data);
    },
    [wordPopupTarget, saveWord],
  );

  const popupIdx = Number(popup?.element.dataset.tokenIdx);
  const findWord = (idx: number) =>
    containerRef.current?.querySelector<HTMLElement>(
      `[data-word-token][data-token-idx="${idx}"]`,
    );
  const sentence =
    showBar && popup && containerRef.current
      ? getSentenceWords(getTextBlock(containerRef.current, popupIdx), popupIdx)
      : [];
  const selectedPhrase =
    phraseTarget && persistedTranslations.has(phraseTarget.anchorIdx)
      ? phraseTarget
      : null;

  const popups = (
    <>
      {showBar && popup && !wordPopupTarget && (
        <SelectionBar
          key={popupIdx}
          text={popup.term}
          translation={
            getWord(popup.term)?.translation ??
            (phraseGroups.has(popupIdx)
              ? undefined
              : persistedTranslations.get(popupIdx))
          }
          getElement={() => findWord(popupIdx)}
          onPlay={() => playTtsText(popup.term)}
          onClose={() => setPopup(null)}
          status={getWord(popup.term)?.status}
          onSetStatus={(status) => handleSetStatus(popup.term, status)}
          onDetails={handleExpandPopup}
          onTranslateSentence={
            sentence.length > 1
              ? () =>
                  selectPhrase(
                    Number(sentence[0].dataset.tokenIdx),
                    Number(sentence[sentence.length - 1].dataset.tokenIdx),
                  )
              : undefined
          }
          onExplain={onExplain && (() => onExplain(popup.term, popupIdx))}
        />
      )}

      {showBar && !popup && selectedPhrase && (
        <SelectionBar
          key={`phrase-${selectedPhrase.anchorIdx}`}
          text={selectedPhrase.phrase}
          getElement={() => findWord(selectedPhrase.anchorIdx)}
          onPlay={() => playTtsText(selectedPhrase.phrase)}
          onClose={() => setPhraseTarget(null)}
          onRemove={() => handleRemoveTranslation(selectedPhrase.anchorIdx)}
          onExplain={onExplain && (() => onExplain(selectedPhrase.phrase, selectedPhrase.anchorIdx))}
        />
      )}

      <SelectionBubble
        store={dragStore}
        fontFamily={FONT_FAMILY_FOR_BODY_FONT[readerSettings.bodyFont]}
        fontSize={readerSettings.fontSize}
      />

      {wordPopupTarget && (
        <WordPopup
          key={wordPopupTarget.element.dataset.tokenIdx}
          term={wordPopupTarget.term}
          word={getWord(wordPopupTarget.term)}
          anchorEl={wordPopupTarget.element}
          dictionaryLinks={dictionaryLinks}
          onUpdateWord={handleUpdateWord}
          onClose={() => setWordPopupTarget(null)}
          onPlay={() => playTtsText(wordPopupTarget.term)}
          onExplain={
            onExplain &&
            (() =>
              onExplain(wordPopupTarget.term, Number(wordPopupTarget.element.dataset.tokenIdx)))
          }
        />
      )}
    </>
  );

  return {
    textProps: {
      getWord,
      wordVersion,
      onWordClick: handleWordClick,
      persistedTranslations,
      onRemoveTranslation: handleRemoveTranslation,
      phraseGroups,
      hideTranslations: !showTranslations,
    },
    popups,
    getWord,
    markKnown,
    /** Until this is true, words can look new that aren't */
    wordsLoaded,
    /** Read a text out loud */
    play: playTtsText,
    /** The selected word or phrase, and its first word */
    selected,
    closeSelection,
    translationsShown: showTranslations,
    toggleTranslations,
    hasTranslations: persistedTranslations.size > 0,
    clearTranslations,
  };
}
