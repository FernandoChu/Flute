import { useEffect } from "react";

/** iPhones can't do this */
export const canHideStatusBar = document.fullscreenEnabled === true;

/** Hides the bar with the time and battery of phones, while `hidden` */
export function useHiddenStatusBar(hidden: boolean) {
  useEffect(() => {
    if (!hidden || !canHideStatusBar) return;
    let done = false;
    const show = () => {
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
    const hide = () => {
      if (document.fullscreenElement) return;
      // "show" keeps the navigation bar at the bottom, and hides only the one at
      // the top. Swiping down shows that for a moment.
      document.documentElement
        .requestFullscreen({ navigationUI: "show" })
        // The same press may have left the reader
        .then(() => done && show())
        // Not allowed now. The next press tries again.
        .catch(() => {});
    };
    // Browsers only allow it right after a press, such as the one that opened
    // the lesson. If there was none, or the bar came back, the next one does it.
    if (navigator.userActivation?.isActive) hide();
    document.addEventListener("click", hide, true);
    return () => {
      done = true;
      document.removeEventListener("click", hide, true);
      show();
    };
  }, [hidden]);
}
