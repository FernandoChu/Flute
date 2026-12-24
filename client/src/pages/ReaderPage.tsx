import {
  useState,
  useCallback,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
} from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation, useSearch } from "wouter";
import {
  tokenize,
  extractSentence,
  mapWordsToSentences,
  WordStatus,
} from "shared";
import { apiFetch, apiRequest } from "../lib/api";
import { useToast } from "../components/Toast";
import {
  unmarkKnown,
  useWordStatuses,
  type WordChanges,
} from "../hooks/useWordStatuses";
import { useTextSelection } from "../hooks/useTextSelection";
import {
  getSentenceWords,
  useReaderNavigation,
} from "../hooks/useReaderNavigation";
import { isTouch, useIsTouch } from "../lib/touch";
import TokenizedText from "../components/reader/TokenizedText";
import WordPopup from "../components/reader/WordPopup";
import SelectionBar from "../components/reader/SelectionBar";
import AudioPlayer from "../components/reader/AudioPlayer";
import ReadingControls from "../components/reader/ReadingControls";
import GenerateAudioDialog from "../components/reader/GenerateAudioDialog";
import Menu from "../components/Menu";
import { TabBar } from "../components/NavBar";
import EditLessonModal from "../components/EditLessonModal";
import {
  useReaderSettings,
  FONT_FAMILY_FOR_BODY_FONT,
  COL_WIDTH_VAR,
} from "../hooks/useReaderSettings";
import {
  useReaderPagination,
  type SavedPlace,
} from "../hooks/useReaderPagination";
import { useReadingPosition } from "../hooks/useReadingPosition";

interface SiblingLesson {
  id: string;
  title: string;
  position: number;
}

interface LessonDetail {
  id: string;
  title: string;
  textContent: string;
  audioUrl: string | null;
  collection: {
    id: string;
    title: string;
    sourceLanguageId: number;
    targetLanguageId: number;
    sourceLanguage?: { code: string };
    targetLanguage?: { code: string };
    lessons: SiblingLesson[];
  };
}

function PageProgressBar({
  currentPage,
  totalPages,
  pageFraction,
  lessonFraction,
  onGoToPage,
}: {
  currentPage: number;
  totalPages: number;
  /** How much of the page, and of the lesson, comes before what's in view */
  pageFraction: number;
  lessonFraction: number;
  onGoToPage: (n: number) => void;
}) {
  if (totalPages <= 1) {
    return (
      <div
        style={{
          margin: "24px 0 0",
          display: "flex",
          alignItems: "center",
          gap: 12,
          color: "var(--rule)",
        }}
      >
        <div style={{ flex: 1, height: 1, background: "var(--rule)" }} />
        <div
          className="display"
          style={{
            fontSize: 16,
            color: "var(--ink-faint)",
            letterSpacing: "0.3em",
          }}
        >
          ❧
        </div>
        <div style={{ flex: 1, height: 1, background: "var(--rule)" }} />
      </div>
    );
  }

  return (
    <div className={`mt-[26px] ${currentPage > 0 ? "max-sm:mt-1.5" : ""}`}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          marginBottom: 8,
        }}
      >
        <div
          className="mono"
          style={{
            fontSize: 10,
            letterSpacing: "0.14em",
            color: "var(--ink-faint)",
            textTransform: "uppercase",
          }}
        >
          Page {currentPage + 1} of {totalPages}
        </div>
        <div
          className="mono"
          style={{
            fontSize: 10,
            color: "var(--ink-faint)",
            letterSpacing: "0.08em",
          }}
        >
          {Math.floor(lessonFraction * 100)}% through
        </div>
      </div>
      <div style={{ display: "flex", gap: 3, height: 4 }}>
        {Array.from({ length: totalPages }).map((_, i) => {
          const read = i < currentPage;
          const current = i === currentPage;
          return (
            <button
              key={i}
              onClick={() => onGoToPage(i)}
              title={`Page ${i + 1}`}
              style={{
                flex: 1,
                height: "100%",
                background: read
                  ? "var(--ink)"
                  : current
                    ? "color-mix(in oklch, var(--accent) 35%, var(--paper))"
                    : "var(--rule-soft)",
                border: 0,
                padding: 0,
                borderRadius: 1,
                position: "relative",
                overflow: "hidden",
                cursor: "pointer",
              }}
            >
              {current && (
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: `${pageFraction * 100}%`,
                    background: "var(--accent)",
                    borderRadius: 1,
                  }}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function LessonSelector({
  lessons,
  currentLessonId,
}: {
  lessons: SiblingLesson[];
  currentLessonId: string;
}) {
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const currentIndex = lessons.findIndex((l) => l.id === currentLessonId);

  useEffect(() => {
    if (!open) return;
    const handleClick = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", handleClick);
    return () => document.removeEventListener("pointerdown", handleClick);
  }, [open]);

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      <button
        onClick={() => {
          if (lessons.length > 1) setOpen((v) => !v);
        }}
        className="mono tap"
        style={{
          fontSize: 10,
          letterSpacing: "0.14em",
          color: "var(--ink-faint)",
          textTransform: "uppercase",
          background: "transparent",
          border: 0,
          cursor: lessons.length > 1 ? "pointer" : "default",
          padding: 0,
        }}
      >
        Lesson {currentIndex + 1} of {lessons.length}
        {lessons.length > 1 && (
          <span style={{ marginLeft: 6, opacity: 0.6 }}>▾</span>
        )}
      </button>
      {open && (
        <div
          className="nice-scroll absolute left-0 top-full max-sm:fixed max-sm:inset-x-4 max-sm:top-auto"
          style={{
            marginTop: 6,
            minWidth: 280,
            maxHeight: 320,
            overflowY: "auto",
            background: "var(--paper-deep)",
            border: "1px solid var(--rule)",
            borderRadius: 8,
            boxShadow: "var(--shadow-md)",
            zIndex: 50,
            padding: 4,
          }}
        >
          {lessons.map((lesson, i) => (
            <button
              key={lesson.id}
              onClick={() => {
                setOpen(false);
                if (lesson.id !== currentLessonId)
                  navigate(`/reader/${lesson.id}?fresh=1`);
              }}
              className="sans"
              style={{
                display: "block",
                width: "100%",
                textAlign: "left",
                padding: "8px 12px",
                fontSize: 13,
                background:
                  lesson.id === currentLessonId ? "var(--paper-sunk)" : "transparent",
                color:
                  lesson.id === currentLessonId ? "var(--ink)" : "var(--ink-soft)",
                fontWeight: lesson.id === currentLessonId ? 600 : 400,
                border: 0,
                borderRadius: 4,
                cursor: "pointer",
              }}
            >
              <span
                className="mono"
                style={{
                  color: "var(--ink-faint)",
                  marginRight: 8,
                  fontSize: 11,
                }}
              >
                {String(i + 1).padStart(2, "0")}
              </span>
              {lesson.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


function useGenerateTts(lessonId: string, onError: (err: unknown) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<{ data: { audioUrl: string } }>(`/tts/generate/${lessonId}`, {
        method: "POST",
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["lesson", lessonId] });
    },
    onError,
  });
}

/** Shown above a word or phrase while its translation loads */
const PENDING = "\u2026";

export default function ReaderPage({
  lessonId,
  toolsSlot,
}: {
  lessonId: string;
  /** The place for reading controls in the bar at the top */
  toolsSlot: HTMLElement | null;
}) {
  const [popup, setPopup] = useState<{
    term: string;
    element: HTMLElement;
  } | null>(null);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAudioDialog, setShowAudioDialog] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [wordPopupTarget, setWordPopupTarget] = useState<{
    term: string;
    element: HTMLElement;
  } | null>(null);
  // The last phrase that was selected
  const [phraseTarget, setPhraseTarget] = useState<{
    phrase: string;
    anchorIdx: number;
  } | null>(null);
  const showBar = useIsTouch();
  const textContainerRef = useRef<HTMLDivElement>(null);

  const [, navigate] = useLocation();
  const search = useSearch();
  // Captured once on mount — the dropdown navigates with `?fresh=1` to signal
  // "open this lesson at page 1 regardless of stored progress."
  const startFreshRef = useRef(new URLSearchParams(search).has("fresh"));

  useEffect(() => {
    if (!startFreshRef.current) return;
    // Strip ?fresh=1 so a refresh doesn't keep re-resetting to page 1.
    navigate(`/reader/${lessonId}`, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  const generateTts = useGenerateTts(lessonId, showError);

  const { data: lesson, isLoading } = useQuery({
    queryKey: ["lesson", lessonId],
    queryFn: () => apiFetch<{ data: LessonDetail }>(`/lessons/${lessonId}`),
  });

  const progressKey = ["lesson-progress", lessonId];
  const { data: progressData } = useQuery({
    queryKey: progressKey,
    queryFn: () =>
      apiFetch<{ data: SavedPlace | null }>(`/lessons/${lessonId}/progress`),
    // After that, the lesson may have been read further on another device
    gcTime: 60_000,
  });
  // undefined while the lesson or its progress is still loading (without the
  // text there is only one page to restore to); once resolved, treat a missing
  // row as the start so the "touch on open" effect below still fires for fresh
  // lessons and the library banner picks them up.
  // When the user opened this lesson via the in-reader dropdown (`?fresh=1`),
  // start over regardless of any stored progress.
  const lessonStart: SavedPlace = { currentPage: 0, position: 0 };
  const savedPlace = !lesson
    ? undefined
    : startFreshRef.current
      ? lessonStart
      : progressData && (progressData.data ?? lessonStart);

  const queryClient = useQueryClient();
  const saveProgress = useMutation({
    mutationFn: (place: SavedPlace) =>
      apiFetch(`/lessons/${lessonId}/progress`, {
        method: "PUT",
        body: JSON.stringify(place),
        keepalive: true, // Also when the app is being closed
      }),
    // Send one at a time, so the last place is the one that's kept
    scope: { id: `lesson-progress-${lessonId}` },
    onMutate: (place) => {
      // Reopening the lesson restores the place from this cache
      queryClient.setQueryData(progressKey, { data: place });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["progress-recent"] });
    },
  });

  const fullText = lesson?.data.textContent ?? "";
  const {
    page,
    initialPage,
    currentPage,
    totalPages,
    goNext,
    goPrev,
    goToPage,
    perPage,
  } = useReaderPagination(fullText, savedPlace);

  // The place that is in view, and has been saved
  const [position, setPosition] = useState(0);
  const savePlace = useCallback(
    (position: number) => {
      setPosition(position);
      saveProgress.mutate({ currentPage, position });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentPage],
  );
  const scrollToPosition = useReadingPosition(
    textContainerRef,
    page,
    position,
    savePlace,
  );

  // Persist page changes. Nothing is saved until the stored place has been
  // restored, so that opening a lesson can't reset its progress. The first save
  // also marks this lesson as the most recent.
  const lastSavedRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (initialPage === undefined) return; // wait for progress to load
    if (lastSavedRef.current === currentPage) return;
    let start = page.start;
    if (lastSavedRef.current === null) {
      if (currentPage !== Math.min(initialPage, totalPages - 1)) return;
      start = Math.max(start, savedPlace?.position ?? 0);
      scrollToPosition(start);
    }
    lastSavedRef.current = currentPage;
    savePlace(start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, initialPage, totalPages]);

  // Keep the place while these change
  const { fontSize, lineHeight, bodyFont, colWidth, textAlign } = readerSettings;
  useLayoutEffect(() => {
    if (position > page.start) scrollToPosition(position);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontSize, lineHeight, bodyFont, colWidth, textAlign]);

  const languageId = lesson?.data.collection.sourceLanguageId ?? null;

  const { data: dictionaryData } = useQuery({
    queryKey: ["dictionaries"],
    queryFn: () =>
      apiFetch<{
        data: { languageId: number; label: string; urlTemplate: string }[];
      }>("/settings/dictionaries"),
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
    async (term: string, data: WordChanges) => {
      const needsSentence = wordsLoaded && !getWord(term)?.contextSentence;
      try {
        await updateWord(term, {
          ...data,
          contextSentence: needsSentence
            ? (extractSentence(page.text, term) ?? undefined)
            : undefined,
        });
      } catch (err) {
        showError(err);
      }
    },
    [getWord, updateWord, wordsLoaded, page.text, showError],
  );

  const handleSetStatus = useCallback(
    (term: string, status: number) => {
      saveWord(term, { status });
    },
    [saveWord],
  );

  const handleSetPopup = useCallback(
    (p: { term: string; element: HTMLElement } | null) => {
      setPopup(p);
      setWordPopupTarget(null);
    },
    [],
  );

  const { phrasePopup, closePhrasePopup, selectPhrase, hoveredTokenIdxRef } =
    useTextSelection(
      textContainerRef,
      () => {
        setPopup(null);
        setWordPopupTarget(null);
        setPhraseTarget(null);
      },
      (element) => openDetails(element),
    );

  const handleExpandPopup = useCallback(() => {
    if (!popup) return;
    // Showing the translation re-created the word's element
    const idx = popup.element.dataset.tokenIdx;
    const element =
      textContainerRef.current?.querySelector<HTMLElement>(
        `[data-word-token][data-token-idx="${idx}"]`,
      ) ?? popup.element;
    setWordPopupTarget({ term: popup.term, element });
  }, [popup]);

  const handleToggleTranslations = useCallback(() => {
    setShowTranslations((prev) => !prev);
  }, []);

  const handleClearTranslations = useCallback(() => {
    setPersistedTranslations(new Map());
    setPhraseGroups(new Map());
    // So that clicking the same word translates it again
    setPopup(null);
  }, []);

  useEffect(() => {
    setPopup(null);
    setWordPopupTarget(null);
    setPhraseTarget(null);
  }, [currentPage]);

  // Translations are stored by position, which these change
  useEffect(() => {
    handleClearTranslations();
    setWordPopupTarget(null);
  }, [fullText, perPage, handleClearTranslations]);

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

  const ttsAudioCache = useRef(new Map<string, string>());
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastPhraseRef = useRef<string | null>(null);
  const ttsRequestRef = useRef(0);

  // Stop playback and free the audio when leaving the reader
  useEffect(() => {
    const cache = ttsAudioCache.current;
    return () => {
      ttsRequestRef.current++;
      ttsAudioRef.current?.pause();
      for (const url of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, []);

  const sourceLangCode = lesson?.data.collection.sourceLanguage?.code;
  const playTtsText = useCallback(
    async (text: string | null | undefined) => {
      if (!text || !sourceLangCode) return;

      const request = ++ttsRequestRef.current;
      ttsAudioRef.current?.pause();
      ttsAudioRef.current = null;

      const cacheKey = `${sourceLangCode}|${text}`;
      try {
        let blobUrl = ttsAudioCache.current.get(cacheKey);
        if (!blobUrl) {
          const res = await apiRequest("/tts/speak", {
            method: "POST",
            body: JSON.stringify({ text, lang: sourceLangCode }),
          });
          const blob = await res.blob();
          // Something else was played, or the reader was closed
          if (request !== ttsRequestRef.current) return;
          blobUrl = URL.createObjectURL(blob);
          ttsAudioCache.current.set(cacheKey, blobUrl);
        }

        const audio = new Audio(blobUrl);
        ttsAudioRef.current = audio;
        await audio.play();
      } catch (err) {
        // Pausing before playback starts rejects play() with an AbortError
        if (request === ttsRequestRef.current) showError(err);
      }
    },
    [sourceLangCode, showError],
  );

  const handlePlayTts = useCallback(
    () => playTtsText(lastPhraseRef.current),
    [playTtsText],
  );

  const handlePrevPage = useCallback(() => {
    setPopup(null);
    setWordPopupTarget(null);
    closePhrasePopup();
    goPrev();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [goPrev, closePhrasePopup]);

  const handleGoToPage = useCallback(
    (n: number) => {
      closePhrasePopup();
      goToPage(n);
      window.scrollTo({ top: 0 });
    },
    [goToPage, closePhrasePopup],
  );

  // Finishing a page marks its remaining new words as known
  const handleDone = useCallback(() => {
    const words = [...mapWordsToSentences(page.text)]
      .filter(([term]) => (getWord(term)?.status ?? WordStatus.New) === WordStatus.New)
      .map(([term, contextSentence]) => ({ term, contextSentence }));
    markKnown(words).then((changed) => {
      const count = changed.created.length + changed.updated.length;
      if (count === 0) return;
      toast(`${count} ${count === 1 ? "word" : "words"} marked known`, "info", {
        label: "Undo",
        onClick: () => unmarkKnown(changed).catch(showError),
      });
    }, showError);
  }, [page.text, getWord, markKnown, showError, toast]);

  const handleNextPage = useCallback(() => {
    handleDone();
    setPopup(null);
    setWordPopupTarget(null);
    closePhrasePopup();
    goNext();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [goNext, closePhrasePopup, handleDone]);

  // The word that "p" reads out, however it was selected
  useEffect(() => {
    if (popup) lastPhraseRef.current = popup.term;
  }, [popup]);

  const { syncSelectedIdx } = useReaderNavigation(textContainerRef, {
    popup,
    setPopup: handleSetPopup,
    closePhrasePopup,
    hoveredTokenIdxRef,
    getWord,
    onSetStatus: handleSetStatus,
    onExpandPopup: handleExpandPopup,
    onToggleTranslations: handleToggleTranslations,
    onClearTranslations: handleClearTranslations,
    onPrevPage: handlePrevPage,
    onNextPage: handleNextPage,
    onPlayTts: handlePlayTts,
  });

  function openDetails(element: HTMLElement) {
    const term = element.dataset.wordText ?? element.textContent ?? "";
    syncSelectedIdx(element);
    closePhrasePopup();
    setPopup({ term, element });
    setWordPopupTarget({ term, element });
  }

  const persistedTranslationsRef = useRef(persistedTranslations);
  persistedTranslationsRef.current = persistedTranslations;
  const phraseGroupsRef = useRef(phraseGroups);
  phraseGroupsRef.current = phraseGroups;

  useEffect(() => {
    // A saved word may already have a translation, so wait for them to load
    if (!popup || !lesson?.data || !wordsLoaded) return;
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

    const sourceLang = lesson.data.collection.sourceLanguage?.code;
    const targetLang = lesson.data.collection.targetLanguage?.code;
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
        showError(err);
      });
  }, [popup, getWord, saveWord, lesson, wordsLoaded, showError]);

  useEffect(() => {
    const container = textContainerRef.current;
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
    if (!phrasePopup || !lesson?.data) return;
    if (phrasePopup === phrasePopupRef.current) return;
    phrasePopupRef.current = phrasePopup;

    const { anchorWordIdx, allTokenIndices, phrase } = phrasePopup;
    lastPhraseRef.current = phrase;
    setPhraseTarget({ phrase, anchorIdx: anchorWordIdx });
    const sourceLang = lesson.data.collection.sourceLanguage?.code;
    const targetLang = lesson.data.collection.targetLanguage?.code;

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
  }, [phrasePopup, lesson, closePhrasePopup, showError]);

  const handleWordClick = useCallback(
    (term: string, element: HTMLElement) => {
      closePhrasePopup();
      syncSelectedIdx(element);
      setWordPopupTarget(null);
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
    async (data: WordChanges) => {
      if (wordPopupTarget) await saveWord(wordPopupTarget.term, data);
    },
    [wordPopupTarget, saveWord],
  );

  const wordCount = useMemo(() => {
    if (!page?.text) return 0;
    let n = 0;
    for (const t of tokenize(page.text)) if (t.isWord) n++;
    return n;
  }, [page?.text]);

  if (!lesson?.data) {
    return (
      <>
        <div
          className="mono"
          style={{
            padding: "80px 48px",
            textAlign: "center",
            color: "var(--ink-faint)",
            fontSize: 12,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          {isLoading ? "Loading lesson…" : "Lesson not found"}
        </div>
        <TabBar />
      </>
    );
  }

  const { data: lessonData } = lesson;
  const currentWordForPopup = wordPopupTarget
    ? getWord(wordPopupTarget.term)
    : undefined;

  const popupIdx = Number(popup?.element.dataset.tokenIdx);
  const findWord = (idx: number) =>
    textContainerRef.current?.querySelector<HTMLElement>(
      `[data-word-token][data-token-idx="${idx}"]`,
    );
  const sentence =
    showBar && popup && textContainerRef.current
      ? getSentenceWords(textContainerRef.current, popupIdx)
      : [];

  const lessons = lessonData.collection.lessons;
  const currentIdx = lessons.findIndex((l) => l.id === lessonId);
  const prevLesson = currentIdx > 0 ? lessons[currentIdx - 1] : null;
  const nextLesson =
    currentIdx < lessons.length - 1 ? lessons[currentIdx + 1] : null;

  const fontFamily = FONT_FAMILY_FOR_BODY_FONT[bodyFont];
  const colMax = COL_WIDTH_VAR[colWidth];

  const readingMinutes = Math.max(1, Math.round(wordCount / 180));

  const slim = currentPage > 0;

  return (
    <div
      style={{
        minHeight: "calc(100dvh - 58px - var(--bottom-bar))",
        position: "relative",
        zIndex: 1,
      }}
      data-status-viz={readerSettings.statusViz}
    >
      <ReadingControls
        toolsSlot={toolsSlot}
        currentPage={currentPage}
        totalPages={totalPages}
        onGoToPage={handleGoToPage}
        translationsShown={showTranslations}
        onToggleTranslations={handleToggleTranslations}
        onClearTranslations={
          persistedTranslations.size > 0 ? handleClearTranslations : undefined
        }
        appearanceOpen={showAppearance}
        onAppearanceOpenChange={setShowAppearance}
      />

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
        }}
      >
        {/* Breadcrumb / lesson header. Small on phones, after the first page. */}
        <div
          className={`px-12 pt-7 max-sm:px-5 ${slim ? "max-sm:pt-2" : "max-sm:pt-5"}`}
          style={{
            maxWidth: 1100,
            width: "100%",
            margin: "0 auto",
          }}
        >
          <div
            className={`mono mb-2.5 flex flex-wrap items-center gap-2.5 ${slim ? "max-sm:hidden" : ""}`}
            style={{
              fontSize: 10,
              letterSpacing: "0.14em",
              color: "var(--ink-faint)",
              textTransform: "uppercase",
            }}
          >
            <Link
              href="/"
              className="tap"
              style={{ color: "var(--ink-faint)", textDecoration: "none" }}
            >
              Library
            </Link>
            <span>·</span>
            <Link
              href={`/collection/${lessonData.collection.id}`}
              className="tap"
              style={{ color: "var(--ink-faint)", textDecoration: "none" }}
            >
              {lessonData.collection.title}
            </Link>
            <span>·</span>
            <LessonSelector
              lessons={lessons}
              currentLessonId={lessonId}
            />
          </div>

          <div
            className={`flex items-start gap-3 ${slim ? "max-sm:items-center" : ""}`}
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-[18px] gap-y-1.5">
              <h1
                className={`display page-title-small ${slim ? "max-sm:max-w-full max-sm:truncate max-sm:text-[17px]!" : ""}`}
                style={{
                  margin: 0,
                  fontWeight: 500,
                  letterSpacing: "-0.02em",
                  color: "var(--ink)",
                }}
              >
                {lessonData.title}
              </h1>
              <div
                className={`mono ${slim && !generateTts.isPending ? "max-sm:hidden" : ""}`}
                style={{
                  fontSize: 11,
                  color: "var(--ink-faint)",
                  letterSpacing: "0.06em",
                }}
              >
                {wordCount.toLocaleString()} words · ~{readingMinutes} min
                {generateTts.isPending && " · generating audio…"}
              </div>
            </div>
            <div className="mt-1 max-sm:mt-0">
              <Menu
                label="Lesson menu"
                items={[
                  { label: "Edit lesson", onClick: () => setShowEditModal(true) },
                  {
                    label: generateTts.isPending
                      ? "Generating audio…"
                      : lessonData.audioUrl
                        ? "Regenerate audio…"
                        : "Generate audio…",
                    disabled: generateTts.isPending,
                    onClick: () => setShowAudioDialog(true),
                  },
                ]}
              />
            </div>
          </div>

          <PageProgressBar
            currentPage={currentPage}
            totalPages={totalPages}
            pageFraction={Math.min(
              Math.max(position - page.start, 0) / (page.text.length || 1),
              1,
            )}
            lessonFraction={position / (fullText.length || 1)}
            onGoToPage={handleGoToPage}
          />
        </div>

        {lessonData.audioUrl && (
          <div
            className="px-12 pt-5 max-sm:px-5"
            style={{
              maxWidth: 1100,
              width: "100%",
              margin: "0 auto",
            }}
          >
            <AudioPlayer src={lessonData.audioUrl} />
          </div>
        )}

        {/* Reader body */}
        <div
          className="reader-column px-12 pb-[120px] pt-9 max-sm:px-5 max-sm:pt-6"
          data-beside-panel={showAppearance || undefined}
          style={{
            "--col": colMax,
            maxWidth: colMax,
            fontFamily,
            fontSize: `${readerSettings.fontSize}px`,
            lineHeight: readerSettings.lineHeight,
            color: "var(--ink)",
            position: "relative",
          } as React.CSSProperties}
        >
          <div
            ref={textContainerRef}
            className={`reader-text ${currentPage === 0 ? "dropcap" : ""}`}
            style={{
              textAlign: readerSettings.textAlign,
              hyphens: "auto",
              WebkitHyphens: "auto",
            }}
          >
            <TokenizedText
              text={page.text}
              getWord={getWord}
              wordVersion={wordVersion}
              onWordClick={handleWordClick}
              persistedTranslations={persistedTranslations}
              onRemoveTranslation={handleRemoveTranslation}
              phraseGroups={phraseGroups}
              hideTranslations={!showTranslations}
              tokenOffset={page.tokenOffset}
            />
          </div>

          {/* Footer ornament */}
          <div
            style={{
              marginTop: 48,
              display: "flex",
              alignItems: "center",
              gap: 16,
              color: "var(--ink-faint)",
            }}
          >
            <div style={{ flex: 1, height: 1, background: "var(--rule)" }} />
            <div
              className="mono"
              style={{ fontSize: 10, letterSpacing: "0.2em" }}
            >
              § {currentPage + 1} / {totalPages} ·{" "}
              {currentPage === totalPages - 1 ? "END" : "CONTINUES"}
            </div>
            <div style={{ flex: 1, height: 1, background: "var(--rule)" }} />
          </div>

          {/* Previous/Next */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              marginTop: 28,
              gap: 12,
              alignItems: "center",
            }}
          >
            {currentPage > 0 ? (
              <button
                onClick={handlePrevPage}
                className="btn btn-ghost sans"
                style={{ color: "var(--ink-faint)" }}
              >
                ← Previous page
              </button>
            ) : prevLesson ? (
              <Link
                href={`/reader/${prevLesson.id}`}
                className="btn btn-ghost sans"
                style={{
                  color: "var(--ink-faint)",
                  textDecoration: "none",
                }}
              >
                ← {prevLesson.title}
              </Link>
            ) : (
              <span />
            )}

            {currentPage < totalPages - 1 ? (
              <button onClick={handleNextPage} className="btn sans">
                Next page →
              </button>
            ) : nextLesson ? (
              <Link
                href={`/reader/${nextLesson.id}`}
                onClick={handleDone}
                className="btn btn-primary sans"
                style={{ textDecoration: "none" }}
              >
                Next lesson →
              </Link>
            ) : (
              <button
                onClick={handleDone}
                className="btn btn-primary sans"
              >
                Done ✓
              </button>
            )}
          </div>
        </div>
      </div>

      {showAudioDialog && (
        <GenerateAudioDialog
          onClose={() => setShowAudioDialog(false)}
          onGenerate={() => generateTts.mutate()}
        />
      )}

      {showEditModal && (
        <EditLessonModal
          lessonId={lessonId}
          initialTitle={lessonData.title}
          initialTextContent={lessonData.textContent}
          onClose={() => setShowEditModal(false)}
        />
      )}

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
        />
      )}

      {showBar &&
        !popup &&
        phraseTarget &&
        persistedTranslations.has(phraseTarget.anchorIdx) && (
          <SelectionBar
            key={`phrase-${phraseTarget.anchorIdx}`}
            text={phraseTarget.phrase}
            getElement={() => findWord(phraseTarget.anchorIdx)}
            onPlay={() => playTtsText(phraseTarget.phrase)}
            onClose={() => setPhraseTarget(null)}
            onRemove={() => handleRemoveTranslation(phraseTarget.anchorIdx)}
          />
        )}

      {wordPopupTarget && (
        <WordPopup
          key={wordPopupTarget.element.dataset.tokenIdx}
          term={wordPopupTarget.term}
          word={currentWordForPopup}
          anchorEl={wordPopupTarget.element}
          dictionaryLinks={dictionaryLinks}
          onUpdateWord={handleUpdateWord}
          onClose={() => setWordPopupTarget(null)}
          onPlay={() => playTtsText(wordPopupTarget.term)}
        />
      )}
    </div>
  );
}
