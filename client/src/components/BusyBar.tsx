import { useSyncExternalStore } from "react";
import { useIsFetching, useIsMutating } from "@tanstack/react-query";
import { getBusyCount, subscribeToBusy } from "../lib/busy";

/**
 * A line at the top while the user waits for the server: for each mutation, for
 * what is loaded for the first time, and for `whileBusy()`. Not for what is only
 * brought up to date. Mutations that take minutes, and say so themselves, have
 * `meta: { quiet: true }`.
 */
export default function BusyBar() {
  const changing = useIsMutating({ predicate: ({ meta }) => !meta?.quiet });
  const loading = useIsFetching({ predicate: ({ state }) => state.status === "pending" });
  const others = useSyncExternalStore(subscribeToBusy, getBusyCount);
  if (changing + loading + others === 0) return null;
  return <div role="progressbar" aria-label="Waiting for Flute" className="busy-bar" />;
}
