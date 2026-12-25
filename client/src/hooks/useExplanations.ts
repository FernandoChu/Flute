import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Explanation } from "shared";
import { useToast } from "../components/Toast";
import { apiFetch } from "../lib/api";
import { randomId } from "../lib/chat-draft";

/** Something that was explained, and what was asked about it after that */
export interface Thread extends Omit<Explanation, "exchanges"> {
  /** Without an explanation while Claude is writing it */
  exchanges: { question: string; explanation: string | null }[];
  deleted?: boolean;
}

/** What Claude explained about a lesson or a chat. In a chat, always give the `turnId`. */
export function useExplanations(
  about: { lessonId: string } | { chatId: string },
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const queryKey = ["explanations", about];
  const { data: saved, isError } = useQuery({
    queryKey,
    queryFn: async () =>
      (await apiFetch<{ data: Explanation[] }>(`/chats/explanations?${new URLSearchParams(about)}`)).data,
    enabled,
  });

  /** Those that changed here since the page was opened. They replace the saved ones. */
  const [changed, setChanged] = useState<Thread[]>([]);
  /** The one that is open. Undefined for the newest one. */
  const [openId, setOpenId] = useState<string | null>();

  const threads = useMemo<Thread[]>(() => {
    const ids = new Set(changed.map((t) => t.id));
    const others: Thread[] = saved?.filter((t) => !ids.has(t.id)) ?? [];
    return [...changed, ...others].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [changed, saved]);

  const put = (thread: Thread, replaces = thread.id) =>
    setChanged((prev) => [thread, ...prev.filter((t) => t.id !== thread.id && t.id !== replaces)]);
  // For the next time that the page is opened
  const reload = () => void queryClient.invalidateQueries({ queryKey });

  /** False if there's no answer. Then the question isn't kept either. */
  const send = async (thread: Thread, question: string): Promise<boolean> => {
    const { id, selection, turnId, position, exchanges } = thread;
    put({ ...thread, exchanges: [...exchanges, { question, explanation: null }] });
    try {
      const { data } =
        exchanges.length > 0
          ? await apiFetch<{ data: Explanation }>(`/chats/explanations/${id}/questions`, {
              method: "POST",
              body: JSON.stringify({ question }),
            })
          : await apiFetch<{ data: Explanation }>("/chats/explanations", {
              method: "POST",
              body: JSON.stringify({
                id,
                ...about,
                turnId: turnId ?? undefined,
                selection,
                position,
                question,
              }),
            });
      put(data, id);
      // Another one, if this was explained before on another device
      if (data.id !== id) setOpenId((open) => (open === id ? data.id : open));
      return true;
    } catch (err) {
      toast((err as Error).message, "error");
      if (exchanges.length > 0) put(thread);
      else setChanged((prev) => prev.filter((t) => t.id !== id));
      return false;
    } finally {
      reload();
    }
  };

  const start = (
    selection: string,
    question: string,
    position: number,
    turnId: string | null,
  ) => {
    const id = randomId();
    setOpenId(id);
    return send(
      { id, selection, turnId, position, exchanges: [], createdAt: new Date().toISOString() },
      question,
    );
  };

  const setDeleted = async (thread: Thread, deleted: boolean) => {
    put({ ...thread, deleted });
    setOpenId(deleted ? null : thread.id);
    try {
      await (deleted
        ? apiFetch(`/chats/explanations/${thread.id}`, { method: "DELETE" })
        : apiFetch(`/chats/explanations/${thread.id}/restore`, { method: "POST" }));
    } catch (err) {
      toast((err as Error).message, "error");
      put({ ...thread, deleted: !deleted });
    }
    reload();
  };

  return {
    /** The newest first */
    threads,
    loaded: !!saved,
    failed: isError && !saved,
    openId: openId === undefined ? threads.find((t) => !t.deleted)?.id : openId,
    setOpenId,
    /** Shows what was explained before, if it's the same text */
    explain: (selection: string, position: number, turnId: string | null = null) => {
      const known = threads.find(
        (t) => !t.deleted && t.selection === selection && t.turnId === turnId,
      );
      if (known) setOpenId(known.id);
      else void start(selection, "", position, turnId);
    },
    ask: (question: string, position: number, turnId: string | null = null) =>
      start("", question, position, turnId),
    reply: send,
    setDeleted,
  };
}
