import { useMemo, useSyncExternalStore } from "react";

/** Which cards to review. Empty for all of them. */
export interface ReviewFilters {
  languageId: string;
  wordStatus: string;
}

const STORAGE_KEY = "reviewFilters";

export const NO_FILTERS: ReviewFilters = { languageId: "", wordStatus: "" };

const getStored = () => localStorage.getItem(STORAGE_KEY);

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  return () => window.removeEventListener("storage", callback);
}

function parse(stored: string | null): ReviewFilters {
  try {
    const { languageId, wordStatus } = JSON.parse(stored ?? "{}");
    return {
      languageId: typeof languageId === "string" ? languageId : "",
      wordStatus: typeof wordStatus === "string" ? wordStatus : "",
    };
  } catch {
    return NO_FILTERS;
  }
}

/** What was last chosen on the review page, on this device */
export function useReviewFilters(): ReviewFilters {
  const stored = useSyncExternalStore(subscribe, getStored);
  return useMemo(() => parse(stored), [stored]);
}

export function setReviewFilters(filters: ReviewFilters): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(filters));
  // The browser only notifies other tabs
  window.dispatchEvent(new Event("storage"));
}
