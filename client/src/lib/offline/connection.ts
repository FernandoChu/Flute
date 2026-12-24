import { useSyncExternalStore } from "react";

/**
 * Whether Flute can be reached, going by the last request. The browser only
 * knows whether there is a network, not whether the server answers.
 */
let offline = !navigator.onLine;
const listeners = new Set<() => void>();

export const isOffline = () => offline;

export function setOffline(value: boolean) {
  if (value === offline) return;
  offline = value;
  listeners.forEach((l) => l());
}

export function subscribeToConnection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useIsOffline = () =>
  useSyncExternalStore(subscribeToConnection, isOffline);
