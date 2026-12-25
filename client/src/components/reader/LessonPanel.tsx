import { useCallback, useState, type RefObject } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import { CHAT_LIMITS, type Chat, type ChatSummary } from "shared";
import { apiFetch } from "../../lib/api";
import { randomId } from "../../lib/chat-draft";
import { useIsOffline } from "../../lib/offline/connection";
import SidePanel from "../SidePanel";
import { useToast } from "../Toast";

interface Explanation {
  id: string;
  /** What was selected, or asked */
  about: string;
  isQuestion: boolean;
  text: string | null;
}

/** What Claude explained about a lesson. It's kept until the lesson is closed. */
export function useExplanations(lessonId: string, getPosition: () => number) {
  const [explanations, setExplanations] = useState<Explanation[]>([]);
  const { toast } = useToast();

  const explain = useCallback(
    async (about: string, isQuestion = false) => {
      const id = randomId();
      setExplanations((prev) => [{ id, about, isQuestion, text: null }, ...prev]);
      try {
        const { data } = await apiFetch<{ data: { explanation: string } }>("/chats/explain", {
          method: "POST",
          body: JSON.stringify({
            lessonId,
            position: getPosition(),
            [isQuestion ? "question" : "selection"]: about,
          }),
        });
        setExplanations((prev) =>
          prev.map((e) => (e.id === id ? { ...e, text: data.explanation } : e)),
        );
      } catch (err) {
        toast((err as Error).message, "error");
        setExplanations((prev) => prev.filter((e) => e.id !== id));
      }
    },
    [lessonId, getPosition, toast],
  );

  return { explanations, explain };
}

/** Help with a lesson from Claude, next to it */
export default function LessonPanel({
  lessonId,
  selected,
  explanations,
  onExplain,
  openerRef,
  onClose,
}: {
  lessonId: string;
  /** The selected word or phrase */
  selected: string | null;
  explanations: Explanation[];
  onExplain: (about: string, isQuestion?: boolean) => void;
  openerRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const offline = useIsOffline();
  const isExplained = explanations.some((e) => !e.isQuestion && e.about === selected);

  const { data: chats } = useQuery({
    queryKey: ["chats", lessonId],
    queryFn: async () =>
      (await apiFetch<{ data: ChatSummary[] }>(`/chats?lessonId=${lessonId}`)).data,
  });
  const start = useMutation({
    mutationFn: () =>
      apiFetch<{ data: Chat }>("/chats", {
        method: "POST",
        body: JSON.stringify({ kind: "lesson", lessonId }),
      }),
    onSuccess: ({ data }) => navigate(`/chat/${data.id}`),
    onError: (err: Error) => toast(err.message, "error"),
  });

  return (
    <SidePanel
      label="About this lesson"
      title={
        <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
          About this lesson
        </h2>
      }
      openerRef={openerRef}
      onClose={onClose}
      staysOpen
    >
      <div className="sans text-[13px] text-ink-soft">
        {selected && !isExplained ? (
          <button
            onClick={() => onExplain(selected.slice(0, CHAT_LIMITS.selection))}
            disabled={offline}
            className="btn w-full"
          >
            <span className="truncate">Explain “{selected}”</span>
          </button>
        ) : (
          explanations.length === 0 && (
            <p className="m-0">Select a word or phrase to have it explained.</p>
          )
        )}

        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!question.trim()) return;
            onExplain(question.trim(), true);
            setQuestion("");
          }}
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={CHAT_LIMITS.question}
            placeholder={offline ? "You're offline" : "Ask about this page…"}
            aria-label="Your question"
            className="input min-w-0 flex-1"
          />
          <button type="submit" disabled={!question.trim() || offline} className="btn">
            Ask
          </button>
        </form>

        {explanations.map((e) => (
          <div key={e.id} className="mt-4 border-t border-rule pt-3.5">
            <div className="line-clamp-3 text-[15px] font-[family-name:var(--font-body)] font-semibold leading-[1.4] text-ink">
              {e.about}
            </div>
            <p className="m-0 mt-1 whitespace-pre-wrap text-[14px] leading-[1.55]" aria-live="polite">
              {e.text ?? "Thinking…"}
            </p>
          </div>
        ))}

        <div className="mt-4 border-t border-rule pt-3.5">
          <button
            onClick={() => start.mutate()}
            disabled={start.isPending || offline}
            className="btn btn-primary w-full"
          >
            {start.isPending ? "Starting…" : "Talk about it in a chat →"}
          </button>
          {chats?.slice(0, 3).map((chat) => (
            <Link
              key={chat.id}
              href={`/chat/${chat.id}`}
              className="mt-2.5 block truncate text-ink-soft no-underline hover:text-ink"
            >
              {chat.preview || chat.title}
            </Link>
          ))}
        </div>
      </div>
    </SidePanel>
  );
}
