import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Chat, ChatEvent, ChatStatus, ChatTurn } from "shared";
import { ApiError, apiFetch, apiRequest } from "../lib/api";
import { whileBusy } from "../lib/busy";
import { randomId, takeFirstMessage, type Message } from "../lib/chat-draft";
import { isOffline, subscribeToConnection } from "../lib/offline/connection";
import { useToast } from "../components/Toast";
import { CHAT_STATUS_KEY } from "./useChatStatus";

/** The events in an answer from the server, which has one per line */
async function* readEvents(res: Response): AsyncGenerator<ChatEvent> {
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) return;
    const lines = (rest + decoder.decode(value, { stream: true })).split("\n");
    rest = lines.pop()!;
    // Empty ones only keep the connection open
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

const newTurn = (id: string, { text, picture }: Message): ChatTurn => ({
  id,
  text,
  imageUrl: picture ?? null,
  reply: "",
  correction: null,
  simpler: null,
  state: "running",
  error: null,
  createdAt: new Date().toISOString(),
});

/** A chat, and what can be said in it */
export function useChat(
  chatId: string,
  /** The message couldn't be sent, so it can be changed */
  onRejected: (message: Message) => void,
) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: chat, error } = useQuery({
    queryKey: ["chat", chatId],
    queryFn: async () => (await apiFetch<{ data: Chat }>(`/chats/${chatId}`)).data,
    // From then on, it's kept up to date here. Loading it again would undo what
    // has arrived of an answer.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const editChat = useCallback(
    (edit: (chat: Chat) => Chat) =>
      queryClient.setQueryData<Chat>(["chat", chatId], (chat) => chat && edit(chat)),
    [queryClient, chatId],
  );
  const editTurn = useCallback(
    (id: string, edit: (turn: ChatTurn) => ChatTurn) =>
      editChat((chat) => ({
        ...chat,
        turns: chat.turns.map((t) => (t.id === id ? edit(t) : t)),
      })),
    [editChat],
  );

  const onRejectedRef = useRef(onRejected);
  onRejectedRef.current = onRejected;
  const connection = useRef<AbortController | null>(null);
  /** The messages of this visit, to send them again */
  const sent = useRef(new Map<string, Message>());
  /** Turns that the server has, but whose answer was cut off here */
  const lost = useRef(new Set<string>());

  /** Send a message, or join the answer that's being given to it */
  const follow = useCallback(
    async (id: string, message: Message) => {
      connection.current?.abort();
      const { signal } = (connection.current = new AbortController());
      let arrived = false;
      let finished = false;
      lost.current.delete(id);
      try {
        const res = await apiRequest(`/chats/${chatId}/turns`, {
          method: "POST",
          body: JSON.stringify({
            id,
            text: message.text,
            picture: message.picture?.replace(/^data:[^,]*,/, ""),
          }),
          signal,
        });
        for await (const event of readEvents(res)) {
          if (signal.aborted) return;
          if (event.type === "start") {
            arrived = true;
            editChat((chat) => ({ ...chat, title: event.title }));
            editTurn(id, () => event.turn);
          } else if (event.type === "delta")
            editTurn(id, (t) => ({ ...t, reply: t.reply + event.text }));
          else if (event.type === "correction")
            editTurn(id, (t) => ({ ...t, correction: event.correction }));
          else if (event.type === "usage")
            queryClient.setQueryData<ChatStatus>(
              CHAT_STATUS_KEY,
              (status) => status && { ...status, usage: event.usage },
            );
          else {
            finished = true;
            editTurn(id, () => event.turn);
          }
        }
        if (!finished) throw new ApiError("The connection was lost.", 0, "OFFLINE");
      } catch (err) {
        if (signal.aborted) return;
        // Only its correction is missing
        if (finished) return;
        if (err instanceof ApiError && err.code !== "OFFLINE") {
          toast(err.message, "error");
          editChat((chat) => ({ ...chat, turns: chat.turns.filter((t) => t.id !== id) }));
          onRejectedRef.current(message);
          return;
        }
        if (arrived) lost.current.add(id);
        editTurn(id, (t) => ({
          ...t,
          state: "failed",
          reply: "",
          error: arrived
            ? { code: "INTERRUPTED", message: "The connection was lost while Claude was answering." }
            : { code: "OFFLINE", message: "Flute can't be reached." },
        }));
      }
      queryClient.invalidateQueries({ queryKey: ["chats"] });
    },
    [chatId, editChat, editTurn, queryClient, toast],
  );

  const send = useCallback(
    (message: Message) => {
      const id = randomId();
      sent.current.set(id, message);
      editChat((chat) => ({
        ...chat,
        finished: false,
        turns: [...chat.turns, newTurn(id, message)],
      }));
      follow(id, message);
    },
    [editChat, follow],
  );

  const retry = useCallback(
    (turn: ChatTurn) => {
      editTurn(turn.id, (t) => ({ ...t, state: "running", error: null, reply: "" }));
      follow(turn.id, sent.current.get(turn.id) ?? { text: turn.text });
    },
    [editTurn, follow],
  );

  /** Take back a message that never reached Flute */
  const takeBack = useCallback(
    (turn: ChatTurn) => {
      editChat((chat) => ({ ...chat, turns: chat.turns.filter((t) => t.id !== turn.id) }));
      onRejectedRef.current(sent.current.get(turn.id) ?? { text: turn.text });
    },
    [editChat],
  );

  const stop = useCallback(
    (turn: ChatTurn) => {
      whileBusy(
        apiFetch(`/chats/${chatId}/turns/${turn.id}/stop`, { method: "POST" }),
      ).catch((err: Error) => toast(err.message, "error"));
    },
    [chatId, toast],
  );

  const loaded = !!chat;
  useEffect(() => {
    if (!loaded) return;
    const { turns, kind } = queryClient.getQueryData<Chat>(["chat", chatId])!;
    const last = turns.at(-1);
    const first = takeFirstMessage(chatId);
    if (last?.state === "running")
      follow(last.id, sent.current.get(last.id) ?? { text: last.text });
    else if (!last && first) send(first);
    // Claude knows what it's about, so it starts
    else if (!last && kind !== "chat") send({ text: "" });

    // Phones drop the connection while they are locked, sometimes without an
    // error. This doesn't ask Claude anything again.
    const getLast = () => queryClient.getQueryData<Chat>(["chat", chatId])?.turns.at(-1);
    const onVisible = () => {
      const last = getLast();
      if (document.visibilityState !== "visible" || !last) return;
      if (last.state === "running" || lost.current.has(last.id)) retry(last);
    };
    const onConnection = async () => {
      const last = getLast();
      if (isOffline() || !last) return;
      if (last.error?.code === "OFFLINE") {
        // It may have arrived, if the connection was lost just after that
        const saved = await apiFetch<{ data: Chat }>(`/chats/${chatId}`).catch(() => null);
        if (!saved?.data.turns.some((t) => t.id === last.id)) return;
        // Not if it was sent again or taken back in the meantime
        if (getLast()?.id === last.id && getLast()?.state === "failed") retry(last);
      } else if (lost.current.has(last.id)) retry(last);
    };
    document.addEventListener("visibilitychange", onVisible);
    const unsubscribe = subscribeToConnection(onConnection);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe();
      connection.current?.abort();
    };
  }, [loaded, chatId, queryClient, follow, send, retry]);

  return { chat, error, editChat, editTurn, send, retry, takeBack, stop };
}
