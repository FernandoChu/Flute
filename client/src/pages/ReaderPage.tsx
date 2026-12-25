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
  CHAT_LIMITS,
  tokenize,
  extractSentence,
  mapWordsToSentences,
  WordStatus,
} from "shared";
import { apiFetch, isOfflineError } from "../lib/api";
import { makeChange } from "../lib/offline/changes";
import {
  copiedLesson,
  copiedProgress,
  fetchOrCopy,
} from "../lib/offline/copy";
import { useToast } from "../components/Toast";
import TokenizedText from "../components/reader/TokenizedText";
import { useInteractiveText } from "../components/reader/InteractiveText";
import AudioPlayer from "../components/reader/AudioPlayer";
import ReadingControls from "../components/reader/ReadingControls";
import LessonPanel from "../components/reader/LessonPanel";
import GenerateAudioDialog from "../components/reader/GenerateAudioDialog";
import Menu, { type MenuItem } from "../components/Menu";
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
import {
  dismissUndone,
  rememberMarked,
  undoLastMarked,
  useLastMarked,
} from "../hooks/useLastMarked";
import { useReadingPosition } from "../hooks/useReadingPosition";
import { useChatStatus } from "../hooks/useChatStatus";
import { useExplanations, type Thread } from "../hooks/useExplanations";
import { hasRoom } from "../components/SidePanel";

/** Words above this are behind the bar at the top */
const TOP_BAR_PX = 58;

/** Whether the panel about the lesson stays open next to the text */
const ABOUT_OPEN_KEY = "lessonPanelOpen";

/** Where a selected text is, given where it was. Null if it's gone. */
function findPlace(text: string, selection: string, position: number): number | null {
  // Not all of it: the spaces in a phrase can be different
  if (text.startsWith(selection.split(/\s/)[0], position)) return position;
  let nearest: number | null = null;
  for (let at = text.indexOf(selection); at !== -1; at = text.indexOf(selection, at + 1))
    if (nearest === null || Math.abs(at - position) < Math.abs(nearest - position)) nearest = at;
  return nearest;
}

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

export default function ReaderPage({
  lessonId,
  toolsSlot,
}: {
  lessonId: string;
  /** The place for reading controls in the bar at the top */
  toolsSlot: HTMLElement | null;
}) {
  const [showEditModal, setShowEditModal] = useState(false);
  const [showAudioDialog, setShowAudioDialog] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const aboutButtonRef = useRef<HTMLButtonElement>(null);
  const { enabled: canChat } = useChatStatus();
  // On phones it covers the text, so there it starts closed
  const [aboutOpen, setAboutOpen] = useState(
    () => hasRoom() && localStorage.getItem(ABOUT_OPEN_KEY) === "true",
  );
  const showAbout = aboutOpen && canChat;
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

  const { settings: readerSettings } = useReaderSettings();
  const { toast } = useToast();
  const showError = useCallback(
    (err: unknown) =>
      toast(err instanceof Error ? err.message : "Something went wrong", "error"),
    [toast],
  );
  const generateTts = useGenerateTts(lessonId, showError);

  const { data: lesson, isLoading, error: lessonError } = useQuery({
    queryKey: ["lesson", lessonId],
    queryFn: () =>
      fetchOrCopy<LessonDetail>(`/lessons/${lessonId}`, copiedLesson(lessonId)),
  });

  const { data: progressData } = useQuery({
    queryKey: ["lesson-progress", lessonId],
    queryFn: () =>
      fetchOrCopy<SavedPlace | null>(
        `/lessons/${lessonId}/progress`,
        copiedProgress(lessonId),
      ),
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
  const fullText = lesson?.data.textContent ?? "";
  const {
    page,
    initialPage,
    currentPage,
    totalPages,
    goNext,
    goPrev,
    goToPage,
    pageAt,
    perPage,
  } = useReaderPagination(fullText, savedPlace);

  // The place that is in view, and has been saved
  const [position, setPosition] = useState(0);
  const savePlace = useCallback(
    (position: number) => {
      setPosition(position);
      // Reopening the lesson restores the place from this cache
      queryClient.setQueryData(["lesson-progress", lessonId], {
        data: { currentPage, position },
      });
      makeChange({ type: "progress", lessonId, currentPage, position });
    },
    [currentPage, lessonId, queryClient],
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

  const positionRef = useRef(position);
  positionRef.current = position;
  const explanations = useExplanations(lessonId, showAbout);

  const findSentence = useCallback(
    (term: string) => extractSentence(page.text, term),
    [page.text],
  );
  // Turning pages needs what this returns
  const turnPage = useRef({ previous: () => {}, next: () => {} });
  const text = useInteractiveText({
    containerRef: textContainerRef,
    languageId,
    sourceLang: lesson?.data.collection.sourceLanguage?.code,
    targetLang: lesson?.data.collection.targetLanguage?.code,
    findSentence,
    onPrevPage: useCallback(() => turnPage.current.previous(), []),
    onNextPage: useCallback(() => turnPage.current.next(), []),
    onExplain: canChat ? (text, tokenIdx) => explainSelected(text, tokenIdx) : undefined,
  });
  const { getWord, markKnown, closeSelection, clearTranslations } = text;

  // The text gets narrower next to the panel, so the same words can end up
  // higher or lower. Scroll along with them.
  const topWord = useRef<{ element: Element; top: number } | null>(null);
  const openAbout = (open: boolean) => {
    const element = [
      ...(textContainerRef.current?.querySelectorAll("[data-word-token]") ?? []),
    ].find((el) => el.getBoundingClientRect().top > TOP_BAR_PX);
    topWord.current = element
      ? { element, top: element.getBoundingClientRect().top }
      : null;
    setAboutOpen(open);
    if (hasRoom()) localStorage.setItem(ABOUT_OPEN_KEY, String(open));
    // They are in the same place
    else if (open) setShowAppearance(false);
  };
  useLayoutEffect(() => {
    if (window.scrollY === 0 || !topWord.current?.element.isConnected) return;
    const { element, top } = topWord.current;
    window.scrollBy({ top: element.getBoundingClientRect().top - top, behavior: "instant" });
  }, [showAbout]);
  const explainSelected = (selected: string, tokenIdx: number) => {
    closeSelection();
    openAbout(true);
    const before = tokenize(page.text).slice(0, tokenIdx - page.tokenOffset);
    explanations.explain(
      selected.trim().slice(0, CHAT_LIMITS.selection),
      before.reduce((at, token) => at + token.text.length, page.start),
    );
  };

  /** A place in the lesson to go to, once its page is there */
  const [place, setPlace] = useState<{ position: number; length: number } | null>(null);
  /** What was being read before an explanation on another page was opened */
  const [cameFrom, setCameFrom] = useState<{ position: number; left: number } | null>(null);
  const goToPlace = (position: number, length = 0) => {
    const target = pageAt(position);
    if (target === currentPage && length === 0) return;
    closeSelection();
    goToPage(target);
    setPlace({ position, length });
  };
  const showThread = ({ selection, position }: Thread) => {
    const at = selection
      ? findPlace(fullText, selection, position)
      : Math.min(position, fullText.length);
    if (at === null) return;
    const target = pageAt(at);
    if (target !== currentPage)
      setCameFrom((prev) => ({
        // The first of them, when looking at several
        position: prev?.left === currentPage ? prev.position : positionRef.current,
        left: target,
      }));
    goToPlace(at, selection.length);
  };
  useEffect(() => {
    if (!place || pageAt(place.position) !== currentPage) return;
    setPlace(null);
    const { position, length } = place;
    if (length === 0) return scrollToPosition(position);

    const elements = textContainerRef.current?.querySelectorAll<HTMLElement>("[data-token-idx]");
    let at = page.start;
    const found = tokenize(page.text).flatMap(({ text }, i) => {
      const start = at;
      at += text.length;
      return start < position + length && at > position ? (elements?.[i] ?? []) : [];
    });
    if (found.length === 0) return;
    // In the middle of what the panel leaves free
    const top = found[0].getBoundingClientRect().top;
    const bottom = hasRoom()
      ? window.innerHeight
      : (document.querySelector("[role=dialog]")?.getBoundingClientRect().top ?? window.innerHeight);
    if (top < TOP_BAR_PX + 20 || top > bottom - 60)
      window.scrollBy({ top: top - (TOP_BAR_PX + bottom) / 2, behavior: "instant" });
    for (const element of found) element.classList.add("place-found");
    setTimeout(() => found.forEach((element) => element.classList.remove("place-found")), 2000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place, currentPage]);

  useEffect(closeSelection, [currentPage, closeSelection]);

  // Translations are stored by position, which these change
  useEffect(() => {
    clearTranslations();
    closeSelection();
  }, [fullText, perPage, clearTranslations, closeSelection]);

  const lastMarked = useLastMarked();

  const handlePrevPage = useCallback(() => {
    closeSelection();
    goPrev();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [goPrev, closeSelection]);

  const handleGoToPage = useCallback(
    (n: number) => {
      closeSelection();
      goToPage(n);
      window.scrollTo({ top: 0 });
    },
    [goToPage, closeSelection],
  );

  // Finishing a page marks its remaining new words as known
  const handleDone = useCallback(() => {
    const words = [...mapWordsToSentences(page.text)]
      .filter(([term]) => (getWord(term)?.status ?? WordStatus.New) === WordStatus.New)
      .map(([term, contextSentence]) => ({ term, contextSentence }));
    const marked = markKnown(words);
    if (marked) rememberMarked(marked);
  }, [page.text, getWord, markKnown]);

  const handleNextPage = useCallback(() => {
    handleDone();
    closeSelection();
    goNext();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [goNext, closeSelection, handleDone]);

  turnPage.current = { previous: handlePrevPage, next: handleNextPage };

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
          {isLoading
            ? "Loading lesson…"
            : isOfflineError(lessonError)
              ? "You're offline, and this lesson isn't saved on this device yet"
              : "Lesson not found"}
        </div>
        <TabBar />
      </>
    );
  }

  const { data: lessonData } = lesson;
  const lessons = lessonData.collection.lessons;
  const currentIdx = lessons.findIndex((l) => l.id === lessonId);
  const prevLesson = currentIdx > 0 ? lessons[currentIdx - 1] : null;
  const nextLesson =
    currentIdx < lessons.length - 1 ? lessons[currentIdx + 1] : null;

  const fontFamily = FONT_FAMILY_FOR_BODY_FONT[bodyFont];
  const colMax = COL_WIDTH_VAR[colWidth];

  const readingMinutes = Math.max(1, Math.round(wordCount / 180));

  const slim = currentPage > 0;

  // Turning a page marks words as known without a message, as it happens often
  const undoItems: MenuItem[] = [];
  if (lastMarked?.state === "undone") {
    undoItems.push({
      note:
        lastMarked.count === 0
          ? "These words were changed since"
          : lastMarked.count === 1
            ? "✓ 1 word is new again"
            : `✓ ${lastMarked.count} words are new again`,
    });
  } else if (lastMarked) {
    undoItems.push({
      label: `Undo ${lastMarked.count} ${lastMarked.count === 1 ? "word" : "words"} marked known`,
      keepOpen: true,
      onClick: undoLastMarked,
    });
  }
  if (undoItems.length > 0) undoItems.push("sep");

  return (
    <div
      className={showAbout ? "lg:pr-[var(--docked-panel)]" : ""}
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
        translationsShown={text.translationsShown}
        onToggleTranslations={text.toggleTranslations}
        onClearTranslations={text.hasTranslations ? clearTranslations : undefined}
        appearanceOpen={showAppearance}
        onAppearanceOpenChange={(open) => {
          setShowAppearance(open);
          if (open && !hasRoom()) setAboutOpen(false);
        }}
        about={
          canChat
            ? { open: showAbout, onToggle: () => openAbout(!showAbout), ref: aboutButtonRef }
            : undefined
        }
      />
      {showAbout && (
        <LessonPanel
          title={lessonData.title}
          explanations={explanations}
          selected={text.selected?.text}
          onExplain={() =>
            text.selected && explainSelected(text.selected.text, text.selected.tokenIdx)
          }
          onAsk={(question) => explanations.ask(question, positionRef.current)}
          onShow={showThread}
          back={
            cameFrom?.left === currentPage
              ? {
                  label: `← Back to page ${pageAt(cameFrom.position) + 1}`,
                  onClick: () => {
                    goToPlace(cameFrom.position);
                    setCameFrom(null);
                  },
                }
              : undefined
          }
          openerRef={aboutButtonRef}
          onClose={() => openAbout(false)}
        />
      )}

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
                onClose={dismissUndone}
                items={[
                  ...undoItems,
                  ...(canChat
                    ? [{ label: "About this lesson", onClick: () => openAbout(true) }]
                    : []),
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
          data-beside-panel={(showAppearance && !showAbout) || undefined}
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
              tokenOffset={page.tokenOffset}
              {...text.textProps}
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

      {text.popups}
    </div>
  );
}
