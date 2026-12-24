import { useSyncExternalStore } from "react";

// Whether the last press was made with a finger or pen. Until the first one,
// what the device mainly uses.
let touch = window.matchMedia("(pointer: coarse)").matches;
const listeners = new Set<() => void>();

document.addEventListener(
  "pointerdown",
  (e) => {
    const now = e.pointerType !== "mouse";
    if (now === touch) return;
    touch = now;
    for (const listener of listeners) listener();
  },
  true,
);

export function isTouch(): boolean {
  return touch;
}

export function useIsTouch(): boolean {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, isTouch);
}
