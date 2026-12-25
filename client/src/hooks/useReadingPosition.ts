import { useCallback, useEffect, useMemo, useRef, type RefObject } from "react";
import { tokenize } from "shared";
import type { PageData } from "./useReaderPagination";

/** Wait until scrolling has stopped for this long */
const SETTLED_MS = 600;
/** Between the top of the view and the line that is scrolled to */
const MARGIN_PX = 8;

/**
 * The top of what can be read: below the navigation bar, if there is one, and
 * the strip for the clock and camera, which is as high as the body's padding
 */
function viewTop(): number {
  const header = document.querySelector("header");
  const strip = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
  return Math.max(strip, header?.getBoundingClientRect().bottom ?? 0);
}

/**
 * Follows which part of the page is in view, as the number of characters
 * between the start of the lesson and the first visible word. Unlike a scroll
 * position, that stays right with another font, screen or page size.
 *
 * Returns a function that scrolls to such a position.
 */
export function useReadingPosition(
  containerRef: RefObject<HTMLElement | null>,
  page: PageData,
  position: number,
  onChange: (position: number) => void,
) {
  // Where each token of the page starts
  const starts = useMemo(() => {
    let start = page.start;
    return tokenize(page.text).map((token) => {
      const at = start;
      start += token.text.length;
      return at;
    });
  }, [page]);

  const latest = useRef({ page, starts, position, onChange });
  latest.current = { page, starts, position, onChange };

  // The last place that was scrolled to from here. Until the reader scrolls,
  // that is the place, even if its line starts with an earlier word: measuring
  // it again each time that the text moves would drift towards the start.
  const target = useRef<{ position: number; scrollY: number } | null>(null);

  const scrollTo = useCallback(
    (position: number) => {
      const scroll = () => {
        const { page, starts } = latest.current;
        const words = containerRef.current?.querySelectorAll<HTMLElement>(
          "[data-word-token]",
        );
        const word = [...(words ?? [])].findLast(
          (w) => starts[Number(w.dataset.tokenIdx) - page.tokenOffset] <= position,
        );
        const top =
          !word || word === words?.[0]
            ? 0
            : window.scrollY +
              word.getBoundingClientRect().top -
              viewTop() -
              MARGIN_PX;
        window.scrollTo({ top, behavior: "instant" });
        target.current = { position, scrollY: window.scrollY };
      };
      scroll();
      // The text moves when its font arrives
      const scrolledTo = window.scrollY;
      document.fonts.ready.then(() => {
        if (Math.abs(window.scrollY - scrolledTo) < 2) scroll();
      });
    },
    [containerRef],
  );

  useEffect(() => {
    let timer: number | undefined;
    let found: number | null = null;

    const getPosition = () => {
      const { page, starts } = latest.current;
      const { current } = target;
      if (
        current &&
        Math.abs(window.scrollY - current.scrollY) < 2 &&
        current.position >= page.start &&
        current.position < page.start + page.text.length
      )
        return current.position;
      target.current = null;
      const words =
        containerRef.current?.querySelectorAll("[data-word-token]") ?? [];
      const top = viewTop();
      // Words are in order from top to bottom
      let low = 0;
      let high = words.length;
      while (low < high) {
        const mid = (low + high) >> 1;
        if (words[mid].getBoundingClientRect().top < top) low = mid + 1;
        else high = mid;
      }
      if (words.length === 0) return null;
      if (low === 0) return page.start;
      const word = words[Math.min(low, words.length - 1)] as HTMLElement;
      return starts[Number(word.dataset.tokenIdx) - page.tokenOffset] ?? null;
    };

    const report = () => {
      window.clearTimeout(timer);
      timer = undefined;
      const position = found;
      found = null;
      if (position !== null && position !== latest.current.position)
        latest.current.onChange(position);
    };
    const onScroll = () => {
      found = getPosition() ?? found;
      window.clearTimeout(timer);
      timer = window.setTimeout(report, SETTLED_MS);
    };
    // Turning a phone or resizing the window moves the text. Keep the place.
    let width = window.innerWidth;
    const onResize = () => {
      if (window.innerWidth === width) return;
      width = window.innerWidth;
      const place = found ?? latest.current.position;
      if (place > latest.current.page.start) scrollTo(place);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") report();
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onHide);
      report();
    };
  }, [containerRef, scrollTo]);

  // The browser's own way to restore a scroll position would get in between
  useEffect(() => {
    const before = history.scrollRestoration;
    history.scrollRestoration = "manual";
    return () => {
      history.scrollRestoration = before;
    };
  }, []);

  return scrollTo;
}
