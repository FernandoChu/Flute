import { useEffect } from "react";
import type { StatusBar } from "./useReaderSettings";

/** iPhones can't do this */
export const canHideStatusBar = document.fullscreenEnabled === true;

/** Another way of hiding the bars can only start once the last one has ended */
let ended: Promise<unknown> = Promise.resolve();

/**
 * Hides the bar of phones and tablets with the time and battery, or that and the
 * one at the bottom. Swiping from the edge shows them for a moment, on top of
 * the page and see-through.
 */
export function useHiddenStatusBar(bars: StatusBar) {
  useEffect(() => {
    if (bars === "show" || !canHideStatusBar) return;
    let done = false;
    const show = () => {
      if (document.fullscreenElement) ended = document.exitFullscreen().catch(() => {});
    };
    const hide = async () => {
      await ended;
      if (done || document.fullscreenElement) return;
      document.documentElement
        // "show" keeps the navigation bar at the bottom
        .requestFullscreen({ navigationUI: bars === "both" ? "hide" : "show" })
        // The setting may have changed in the meantime
        .then(() => done && show())
        // Not allowed now. The next press tries again.
        .catch(() => {});
    };
    // Browsers only allow it right after a press, such as the one that chose
    // this. If there was none, or the bars came back, the next one does it.
    if (navigator.userActivation?.isActive) hide();
    const onClick = (e: MouseEvent) => {
      // Not while the keyboard opens
      if ((e.target as Element).closest("input, textarea, select")) return;
      // After what the press is for: choosing a file also needs one, and only
      // the first to ask gets it
      setTimeout(hide);
    };
    document.addEventListener("click", onClick, true);
    return () => {
      done = true;
      document.removeEventListener("click", onClick, true);
      show();
    };
  }, [bars]);
}
