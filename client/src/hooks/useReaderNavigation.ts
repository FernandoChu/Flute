import { useRef, useCallback, useEffect } from "react";
import { normalizeWord, WordStatus } from "shared";
import type { Word } from "shared";
import { useKeybindings, matchKeybinding } from "./useKeybindings";
import { getTextBlock } from "./useTextSelection";

interface Options {
  popup: { term: string; element: HTMLElement } | null;
  setPopup: (p: { term: string; element: HTMLElement } | null) => void;
  closePhrasePopup: () => void;
  hoveredTokenIdxRef: React.RefObject<number>;
  getWord: (term: string) => Word | undefined;
  onSetStatus: (term: string, status: number) => void;
  onExpandPopup?: () => void;
  onToggleTranslations?: () => void;
  onClearTranslations?: () => void;
  onPrevPage?: () => void;
  onNextPage?: () => void;
  onPlayTts?: () => void;
  onExplain?: () => void;
}

function getTokenElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>("[data-token-idx]"),
  );
}

function getWordElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>("[data-word-token]"),
  );
}

function extractWord(container: HTMLElement, anchorIdx: number): string {
  const allEls = getTokenElements(container);
  const el = allEls.find((el) => Number(el.dataset.tokenIdx) === anchorIdx);
  if (!el) return "";
  return (el.textContent ?? "").trim();
}

function isSentenceBoundary(el: HTMLElement): boolean {
  return /[.!?…。！？]/.test(el.textContent ?? "");
}

function isParagraphBoundary(el: HTMLElement): boolean {
  return /\n/.test(el.textContent ?? "");
}

function extractSentence(container: HTMLElement, anchorIdx: number): string {
  const allEls = getTokenElements(getTextBlock(container, anchorIdx));
  const pos = allEls.findIndex((el) => Number(el.dataset.tokenIdx) === anchorIdx);
  if (pos < 0) return "";

  let start = 0;
  for (let i = pos - 1; i >= 0; i--) {
    if (isSentenceBoundary(allEls[i])) {
      start = i + 1;
      break;
    }
  }
  let end = allEls.length - 1;
  for (let i = pos; i < allEls.length; i++) {
    if (isSentenceBoundary(allEls[i])) {
      end = i;
      break;
    }
  }
  return allEls
    .slice(start, end + 1)
    .map((el) => el.textContent ?? "")
    .join("")
    .trim();
}

function extractParagraph(container: HTMLElement, anchorIdx: number): string {
  const allEls = getTokenElements(getTextBlock(container, anchorIdx));
  const pos = allEls.findIndex((el) => Number(el.dataset.tokenIdx) === anchorIdx);
  if (pos < 0) return "";

  let start = 0;
  for (let i = pos - 1; i >= 0; i--) {
    if (isParagraphBoundary(allEls[i])) {
      start = i + 1;
      break;
    }
  }
  let end = allEls.length - 1;
  for (let i = pos + 1; i < allEls.length; i++) {
    if (isParagraphBoundary(allEls[i])) {
      end = i - 1;
      break;
    }
  }
  return allEls
    .slice(start, end + 1)
    .map((el) => el.textContent ?? "")
    .join("")
    .trim();
}

/** The words of the sentence that a word is in, within its paragraph. */
export function getSentenceWords(
  container: HTMLElement,
  anchorIdx: number,
): HTMLElement[] {
  let words: HTMLElement[] = [];
  let found = false;
  for (const el of getTokenElements(container)) {
    if (el.hasAttribute("data-word-token")) {
      words.push(el);
      if (Number(el.dataset.tokenIdx) === anchorIdx) found = true;
    } else if (isSentenceBoundary(el) || isParagraphBoundary(el)) {
      if (found) return words;
      words = [];
    }
  }
  return found ? words : [];
}

/** The first word of each sentence on the page. */
function getSentenceStarts(container: HTMLElement): HTMLElement[] {
  const starts: HTMLElement[] = [];
  let atStart = true;
  let block: Element | null = null;
  for (const el of getTokenElements(container)) {
    const itsBlock = el.closest("[data-text-block]");
    if (itsBlock !== block) atStart = true;
    block = itsBlock;
    if (el.hasAttribute("data-word-token")) {
      if (atStart) starts.push(el);
      atStart = false;
    } else if (isSentenceBoundary(el) || isParagraphBoundary(el)) {
      atStart = true;
    }
  }
  return starts;
}

function copyText(text: string) {
  // The clipboard is only available over HTTPS or on localhost
  navigator.clipboard?.writeText(text).catch(() => {});
}

export function useReaderNavigation(
  textContainerRef: React.RefObject<HTMLDivElement | null>,
  { popup, setPopup, closePhrasePopup, hoveredTokenIdxRef, getWord, onSetStatus, onExpandPopup, onToggleTranslations, onClearTranslations, onPrevPage, onNextPage, onPlayTts, onExplain }: Options,
) {
  const { bindings } = useKeybindings();
  const selectedIdxRef = useRef<number>(-1);

  const syncSelectedIdx = useCallback((element: HTMLElement) => {
    const idx = element.dataset.tokenIdx;
    if (idx != null) selectedIdxRef.current = Number(idx);
  }, []);

  useEffect(() => {
    const container = textContainerRef.current;
    if (!container) return;

    function selectWordElement(el: HTMLElement) {
      const term = el.dataset.wordText ?? el.textContent ?? "";
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
      selectedIdxRef.current = Number(el.dataset.tokenIdx);
      // Status and copy keys act on the hovered word, which is now this one
      // until the mouse moves
      hoveredTokenIdxRef.current = selectedIdxRef.current;
      closePhrasePopup();
      setPopup({ term, element: el });
    }

    function handleKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement).tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const action = matchKeybinding(e, bindings);
      if (!action) return;
      // Leave Enter and Space to the focused button or link
      if (
        (e.key === "Enter" || e.key === " ") &&
        (e.target as HTMLElement).closest("button, a")
      )
        return;
      e.preventDefault();

      const wordEls = getWordElements(container!);
      if (wordEls.length === 0) return;

      const curIdx = wordEls.findIndex(
        (el) => Number(el.dataset.tokenIdx) === selectedIdxRef.current,
      );

      switch (action) {
        case "toggleTranslations":
          if (onToggleTranslations) onToggleTranslations();
          break;

        case "clearTranslations":
          if (onClearTranslations) onClearTranslations();
          break;

        case "prevPage":
          if (onPrevPage) onPrevPage();
          break;

        case "nextPage":
          if (onNextPage) onNextPage();
          break;

        case "expandPopup":
          if (popup && onExpandPopup) onExpandPopup();
          break;

        case "deselect":
          setPopup(null);
          closePhrasePopup();
          selectedIdxRef.current = -1;
          break;

        case "prevWord": {
          const next = curIdx > 0 ? curIdx - 1 : wordEls.length - 1;
          selectWordElement(wordEls[next]);
          break;
        }
        case "nextWord": {
          const next = curIdx < wordEls.length - 1 ? curIdx + 1 : 0;
          selectWordElement(wordEls[next]);
          break;
        }

        case "prevUnknown": {
          for (let i = 1; i <= wordEls.length; i++) {
            // Without a selection, start from the end
            const from = Math.max(curIdx, 0);
            const idx = (from - i + wordEls.length) % wordEls.length;
            const term = normalizeWord(wordEls[idx].textContent ?? "");
            const word = getWord(term);
            if (!word || word.status === WordStatus.New) {
              selectWordElement(wordEls[idx]);
              break;
            }
          }
          break;
        }
        case "nextUnknown": {
          for (let i = 1; i <= wordEls.length; i++) {
            const idx = (curIdx + i) % wordEls.length;
            const term = normalizeWord(wordEls[idx].textContent ?? "");
            const word = getWord(term);
            if (!word || word.status === WordStatus.New) {
              selectWordElement(wordEls[idx]);
              break;
            }
          }
          break;
        }

        case "prevSentence": {
          const starts = getSentenceStarts(container!);
          const before = starts.filter(
            (el) => Number(el.dataset.tokenIdx) < selectedIdxRef.current,
          );
          selectWordElement(before[before.length - 1] ?? starts[0]);
          break;
        }
        case "nextSentence": {
          const next = getSentenceStarts(container!).find(
            (el) => Number(el.dataset.tokenIdx) > selectedIdxRef.current,
          );
          selectWordElement(next ?? wordEls[wordEls.length - 1]);
          break;
        }

        case "setStatus1":
        case "setStatus2":
        case "setStatus3":
        case "setStatus4":
        case "setStatusKnown":
        case "setStatusIgnored": {
          let term: string | undefined;
          const hoveredEl = wordEls.find(
            (el) => Number(el.dataset.tokenIdx) === hoveredTokenIdxRef.current,
          );
          if (hoveredEl) term = hoveredEl.dataset.wordText ?? hoveredEl.textContent ?? "";
          if (!term) term = popup?.term;
          if (!term) break;
          const statusMap: Record<string, number> = {
            setStatus1: WordStatus.Learning1,
            setStatus2: WordStatus.Learning2,
            setStatus3: WordStatus.Learning3,
            setStatus4: WordStatus.Learning4,
            setStatusKnown: WordStatus.Known,
            setStatusIgnored: WordStatus.Ignored,
          };
          onSetStatus(term, statusMap[action]);
          break;
        }

        case "playTts": {
          if (onPlayTts) onPlayTts();
          break;
        }

        case "explain": {
          if (onExplain) onExplain();
          break;
        }

        case "copyWord": {
          const text = extractWord(container!, hoveredTokenIdxRef.current);
          if (text) copyText(text);
          break;
        }
        case "copySentence": {
          const text = extractSentence(container!, hoveredTokenIdxRef.current);
          if (text) copyText(text);
          break;
        }
        case "copyParagraph": {
          const text = extractParagraph(container!, hoveredTokenIdxRef.current);
          if (text) copyText(text);
          break;
        }
      }
    }

    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [bindings, popup, getWord, onSetStatus, closePhrasePopup, setPopup, textContainerRef, hoveredTokenIdxRef, onExpandPopup, onToggleTranslations, onClearTranslations, onPrevPage, onNextPage, onPlayTts, onExplain]);

  return { selectedIdxRef, syncSelectedIdx };
}
