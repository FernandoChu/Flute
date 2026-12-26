import { useState, useCallback, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../lib/api";
import { whileBusy } from "../lib/busy";
import { endSession } from "../lib/offline/changes";
import {
  getLoggedInUser,
  setLoggedInUser,
  subscribeToLoggedInUser,
} from "../lib/current-user";

export function useAuth() {
  const username = useSyncExternalStore(subscribeToLoggedInUser, getLoggedInUser);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const queryClient = useQueryClient();

  const login = useCallback(
    async (name: string, password: string) => {
      setIsLoggingIn(true);
      try {
        const res = await apiFetch<{ data: { username: string } }>("/auth/login", {
          method: "POST",
          body: JSON.stringify({ username: name, password }),
        });
        // Don't show this user anything cached for the previous one
        queryClient.clear();
        setLoggedInUser(res.data.username);
      } finally {
        setIsLoggingIn(false);
      }
    },
    [queryClient],
  );

  /**
   * Also removes what was kept for reading offline. Throws if the server can't
   * be reached, because the session goes on then.
   */
  const logout = useCallback(async () => {
    await whileBusy(endSession(() => apiFetch("/auth/logout", { method: "POST" })));
    queryClient.clear();
  }, [queryClient]);

  return { username, isLoggedIn: !!username, login, logout, isLoggingIn };
}
