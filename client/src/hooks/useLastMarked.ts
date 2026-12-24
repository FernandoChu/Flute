import { useSyncExternalStore } from "react";
import { getLoggedInUser } from "../lib/current-user";
import { unmarkKnown, type MarkedWords } from "./useWordStatuses";

/**
 * The words that were last marked as known by turning a page, so that it can be
 * undone. This is kept outside of the reader, because finishing a lesson opens
 * the next one.
 */
interface LastMarked {
  username: string | null;
  words: MarkedWords;
  state: "marked" | "undoing" | "undone";
  /** How many words were marked, or are new again */
  count: number;
}

let last: LastMarked | null = null;
const listeners = new Set<() => void>();

function set(next: LastMarked | null) {
  last = next;
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function rememberMarked(words: MarkedWords) {
  const count = words.created.length + words.updated.length;
  if (count === 0) return;
  set({ username: getLoggedInUser(), words, state: "marked", count });
}

export async function undoLastMarked(): Promise<void> {
  const marked = last;
  if (marked?.state !== "marked") return;
  const undoing: LastMarked = { ...marked, state: "undoing" };
  set(undoing);
  try {
    const count = await unmarkKnown(marked.words);
    // Another page may have been turned in the meantime
    if (last === undoing) set({ ...marked, state: "undone", count });
  } catch (err) {
    if (last === undoing) set(marked);
    throw err;
  }
}

/** Forget it once it's undone and that has been seen */
export function dismissUndone() {
  if (last?.state === "undone") set(null);
}

export function useLastMarked(): LastMarked | null {
  const marked = useSyncExternalStore(subscribe, () => last);
  return marked?.username === getLoggedInUser() ? marked : null;
}
