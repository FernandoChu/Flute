import { useState, useCallback, useRef, useEffect } from "react";

export interface PhraseSelection {
  phrase: string;
  rect: DOMRect;
  anchorWordIdx: number;
  wordTokenIndices: number[];
  allTokenIndices: number[];
}

/** A phrase that is being selected with a finger */
interface Drag {
  /** Where the finger is, in the window */
  x: number;
  y: number;
  /** The selected text: the word at the end that moves, and what's around it */
  before: string;
  word: string;
  after: string;
  /** Dragging towards the start of the text, so the first word moves */
  backwards: boolean;
  /** Back at the word where it started, so letting go selects nothing */
  cancels: boolean;
}

/** Outside of React state, because the finger moves more often than the page
 * can render */
function createDragStore() {
  let drag: Drag | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => drag,
    set(next: Drag | null) {
      if (next === drag) return;
      drag = next;
      listeners.forEach((l) => l());
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type DragStore = ReturnType<typeof createDragStore>;

function getTokenElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>("[data-token-idx]"),
  );
}

/**
 * The text that a token is in, for containers with several of them, or else the
 * whole container. A selection can't go beyond it.
 */
export function getTextBlock(container: HTMLElement, tokenIdx: number): HTMLElement {
  return (
    container
      .querySelector(`[data-token-idx="${tokenIdx}"]`)
      ?.closest<HTMLElement>("[data-text-block]") ?? container
  );
}

function tokenIdxOf(target: Element | null): number | null {
  const el = target?.closest<HTMLElement>("[data-token-idx]");
  if (!el) return null;
  return Number(el.dataset.tokenIdx);
}

function tokenIdxFromEvent(e: MouseEvent): number | null {
  return tokenIdxOf(e.target as Element);
}

/** How long to hold a finger still before it selects text instead of scrolling */
const HOLD_MS = 400;
/** How far a finger can move and still count as held still */
const HOLD_SLOP_PX = 10;

export function useTextSelection(
  textContainerRef: React.RefObject<HTMLDivElement | null>,
  onClearWordPopup: () => void,
  /** A word was held with a finger, without dragging to another one */
  onHoldWord: (element: HTMLElement) => void,
) {
  const [phrasePopup, setPhrasePopup] = useState<PhraseSelection | null>(null);
  const [dragStore] = useState(createDragStore);
  const hoveredTokenIdxRef = useRef<number>(-1);
  const dragStartIdx = useRef<number | null>(null);
  const isDragging = useRef(false);
  const hold = useRef<{
    startIdx: number | null;
    x: number;
    y: number;
    timer: number;
    /** Held for long enough, so moving selects text */
    selecting: boolean;
    /** Dragged to another word, even if it's back at the first one now */
    dragged: boolean;
    /** The word or space that the finger is on */
    idx: number | null;
  } | null>(null);

  const TRAILING_PUNCT = /^[.?!…。！？]+$/;

  function applyHighlight(container: HTMLElement, startIdx: number, endIdx: number) {
    const lo = Math.min(startIdx, endIdx);
    const hi = Math.max(startIdx, endIdx);
    const tokens = getTokenElements(getTextBlock(container, startIdx));

    // Extend past hi to include trailing sentence-ending punctuation tokens.
    // Non-word tokens may contain punctuation + space (e.g. ". "), so check
    // the raw text without trimming — only match pure punctuation tokens.
    let extHi = hi;
    for (const el of tokens) {
      const idx = Number(el.dataset.tokenIdx);
      if (idx <= hi) continue;
      if (!el.hasAttribute("data-word-token") && TRAILING_PUNCT.test(el.textContent ?? "")) {
        extHi = idx;
      } else {
        break;
      }
    }

    for (const el of tokens) {
      const idx = Number(el.dataset.tokenIdx);
      el.classList.toggle("phrase-selected", idx >= lo && idx <= extHi);
    }
  }

  function clearHighlightFrom(container: HTMLElement) {
    for (const el of getTokenElements(container)) {
      el.classList.remove("phrase-selected");
    }
  }

  const clearHighlight = useCallback(() => {
    if (textContainerRef.current) {
      clearHighlightFrom(textContainerRef.current);
    }
  }, [textContainerRef]);

  const closePhrasePopup = useCallback(() => {
    clearHighlight();
    setPhrasePopup(null);
  }, [clearHighlight]);

  function finalizeSelection(container: HTMLElement) {
    const highlighted = getTokenElements(container).filter((el) =>
      el.classList.contains("phrase-selected"),
    );
    const wordTokens = highlighted.filter((el) => el.hasAttribute("data-word-token"));
    if (wordTokens.length < 2) {
      clearHighlightFrom(container);
      return;
    }

    const first = highlighted[0].getBoundingClientRect();
    const last = highlighted[highlighted.length - 1].getBoundingClientRect();
    onClearWordPopup();
    setPhrasePopup({
      phrase: highlighted.map((el) => el.textContent ?? "").join("").trim(),
      rect: new DOMRect(
        first.left,
        first.top,
        last.right - first.left,
        last.bottom - first.top,
      ),
      anchorWordIdx: Number(wordTokens[0].dataset.tokenIdx),
      wordTokenIndices: wordTokens.map((el) => Number(el.dataset.tokenIdx)),
      allTokenIndices: highlighted.map((el) => Number(el.dataset.tokenIdx)),
    });
  }

  /** Select a phrase, given the positions of its first and last word */
  function selectPhrase(startIdx: number, endIdx: number) {
    const container = textContainerRef.current;
    if (!container) return;
    applyHighlight(container, startIdx, endIdx);
    finalizeSelection(container);
  }

  /** The selected text, for showing it next to the finger */
  function describeSelection(
    container: HTMLElement,
    backwards: boolean,
  ): Omit<Drag, "x" | "y" | "cancels"> {
    const tokens = getTokenElements(container).filter((el) =>
      el.classList.contains("phrase-selected"),
    );
    const isWord = (el: HTMLElement) => el.hasAttribute("data-word-token");
    const at = backwards ? tokens.findIndex(isWord) : tokens.findLastIndex(isWord);
    const textOf = (els: HTMLElement[]) =>
      els.map((el) => el.textContent ?? "").join("");
    return {
      before: textOf(tokens.slice(0, Math.max(at, 0))).trimStart(),
      word: tokens[at]?.textContent ?? "",
      after: textOf(tokens.slice(at + 1)).trimEnd(),
      backwards,
    };
  }

  useEffect(() => () => window.clearTimeout(hold.current?.timer), []);

  useEffect(() => {
    const container = textContainerRef.current;
    if (!container) return;

    function onMouseDown(e: MouseEvent) {
      if (e.button !== 0) return; // Only handle left-click
      const idx = tokenIdxFromEvent(e);
      if (idx === null) {
        // Clicking whitespace dismisses word and phrase selections
        onClearWordPopup();
        clearHighlightFrom(container!);
        setPhrasePopup(null);
        return;
      }
      clearHighlightFrom(container!);
      dragStartIdx.current = idx;
      isDragging.current = false;
    }

    function onMouseMove(e: MouseEvent) {
      if (dragStartIdx.current === null) return;
      const idx = tokenIdxFromEvent(e);
      if (idx === null) return;
      if (idx !== dragStartIdx.current) {
        isDragging.current = true;
      }
      if (isDragging.current) {
        window.getSelection()?.removeAllRanges();
        applyHighlight(container!, dragStartIdx.current, idx);
      }
    }

    function onMouseUp(_e: MouseEvent) {
      if (isDragging.current) {
        finalizeSelection(container!);
      }
      dragStartIdx.current = null;
      isDragging.current = false;
    }

    function onMouseOver(e: MouseEvent) {
      const idx = tokenIdxFromEvent(e);
      if (idx !== null) hoveredTokenIdxRef.current = idx;
    }

    // Fingers: a tap clicks and a swipe scrolls, as usual. Holding a word and
    // then dragging selects a phrase.
    function cancelHold() {
      window.clearTimeout(hold.current?.timer);
      if (hold.current?.selecting) clearHighlightFrom(container!);
      hold.current = null;
      dragStore.set(null);
    }

    function onTouchStart(e: TouchEvent) {
      cancelHold();
      if (e.touches.length !== 1) return; // Zooming in
      const { clientX, clientY } = e.touches[0];
      const startIdx = tokenIdxOf(e.target as Element);
      hold.current = {
        startIdx,
        x: clientX,
        y: clientY,
        timer: window.setTimeout(() => {
          if (!hold.current || startIdx === null) return;
          hold.current.selecting = true;
          applyHighlight(container!, startIdx, startIdx);
          dragStore.set({
            x: clientX,
            y: clientY,
            ...describeSelection(container!, false),
            cancels: false,
          });
          navigator.vibrate?.(10);
        }, HOLD_MS),
        selecting: false,
        dragged: false,
        idx: startIdx,
      };
    }

    function onTouchMove(e: TouchEvent) {
      const h = hold.current;
      if (!h) return;
      const { clientX, clientY } = e.touches[0];
      if (!h.selecting) {
        if (Math.hypot(clientX - h.x, clientY - h.y) > HOLD_SLOP_PX) cancelHold();
        return;
      }
      e.preventDefault(); // Don't scroll
      const idx = tokenIdxOf(document.elementFromPoint(clientX, clientY));
      if (idx !== null && idx !== h.idx) {
        h.idx = idx;
        applyHighlight(container!, h.startIdx!, idx);
        const words = container!.querySelectorAll(
          ".phrase-selected[data-word-token]",
        ).length;
        h.dragged ||= words > 1;
        dragStore.set({
          x: clientX,
          y: clientY,
          ...describeSelection(container!, idx < h.startIdx!),
          cancels: h.dragged && words < 2,
        });
        return;
      }
      const drag = dragStore.get();
      if (drag) dragStore.set({ ...drag, x: clientX, y: clientY });
    }

    function onTouchEnd(e: TouchEvent) {
      const h = hold.current;
      if (!h) return;
      window.clearTimeout(h.timer);
      hold.current = null;
      dragStore.set(null);
      if (h.selecting) {
        e.preventDefault(); // Don't click as well
        if (h.dragged) {
          finalizeSelection(container!);
          return;
        }
        clearHighlightFrom(container!);
        const word = container!.querySelector<HTMLElement>(
          `[data-word-token][data-token-idx="${h.startIdx}"]`,
        );
        if (word) onHoldWord(word);
      } else if (h.startIdx === null && !(e.target as Element).closest(".word-slot")) {
        // iPhones don't send mouse events for taps next to the text
        onClearWordPopup();
        setPhrasePopup(null);
      }
    }

    container.addEventListener("touchstart", onTouchStart, { passive: true });
    container.addEventListener("touchmove", onTouchMove, { passive: false });
    container.addEventListener("touchend", onTouchEnd);
    container.addEventListener("touchcancel", cancelHold);
    container.addEventListener("mousedown", onMouseDown);
    container.addEventListener("mouseover", onMouseOver);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mouseup", onMouseUp);
    return () => {
      container.removeEventListener("touchstart", onTouchStart);
      container.removeEventListener("touchmove", onTouchMove);
      container.removeEventListener("touchend", onTouchEnd);
      container.removeEventListener("touchcancel", cancelHold);
      container.removeEventListener("mousedown", onMouseDown);
      container.removeEventListener("mouseover", onMouseOver);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mouseup", onMouseUp);
    };
  });

  return {
    phrasePopup,
    closePhrasePopup,
    selectPhrase,
    hoveredTokenIdxRef,
    dragStore,
  };
}
