import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { DEFAULT_CHAT_SETTINGS, type ChatStatus } from "shared";
import { apiFetch } from "../lib/api";
import { useAuth } from "./useAuth";

export const CHAT_STATUS_KEY = ["chat-status"];

/** Who can chat, so that the tab is there before the server has answered */
const STORAGE_KEY = "chatUser";

/** Whether this user can chat with Claude, and their settings for new chats */
export function useChatStatus(): ChatStatus {
  const { username } = useAuth();
  const { data } = useQuery({
    queryKey: CHAT_STATUS_KEY,
    queryFn: async () => (await apiFetch<{ data: ChatStatus }>("/chats/status")).data,
    enabled: !!username,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (!data || !username) return;
    if (data.enabled) localStorage.setItem(STORAGE_KEY, username);
    else localStorage.removeItem(STORAGE_KEY);
  }, [data, username]);

  const couldChat = !!username && localStorage.getItem(STORAGE_KEY) === username;
  return (
    data ?? {
      available: couldChat,
      enabled: couldChat,
      settings: DEFAULT_CHAT_SETTINGS,
      language: null,
      usage: null,
      login: null,
    }
  );
}
