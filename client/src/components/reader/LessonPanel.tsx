import { useEffect, useRef, useState, type RefObject } from "react";
import { CHAT_LIMITS } from "shared";
import { useShortcut } from "../../hooks/useKeybindings";
import { apiFetch } from "../../lib/api";
import { randomId } from "../../lib/chat-draft";
import { useIsOffline } from "../../lib/offline/connection";
import { useIsTouch } from "../../lib/touch";
import Composer from "../chat/Composer";
import SidePanel from "../SidePanel";
import { useToast } from "../Toast";

/** Something that was explained, and what was asked about it after that */
interface Thread {
  id: string;
  /** Empty if it started with a question */
  selection: string;
  /** Where in the lesson it was asked */
  position: number;
  /** The first question is empty if there's a selection */
  exchanges: { question: string; explanation: string | null }[];
}

/** What Claude explained about a lesson. It's kept until the lesson is closed. */
export function useExplanations(lessonId: string, getPosition: () => number) {
  /** The newest first */
  const [threads, setThreads] = useState<Thread[]>([]);
  /** The one with a field to ask more */
  const [activeId, setActiveId] = useState<string | null>(null);
  const { toast } = useToast();

  /** False if there's no answer, and then the question isn't kept either */
  const send = async (thread: Thread, question: string): Promise<boolean> => {
    const { id, selection, position, exchanges } = thread;
    const update = (change: (exchanges: Thread["exchanges"]) => Thread["exchanges"]) =>
      setThreads((prev) =>
        prev
          .map((t) => (t.id === id ? { ...t, exchanges: change(t.exchanges) } : t))
          .filter((t) => t.exchanges.length > 0),
      );
    update((all) => [...all, { question, explanation: null }]);
    try {
      const { data } = await apiFetch<{ data: { explanation: string } }>("/chats/explain", {
        method: "POST",
        body: JSON.stringify({
          lessonId,
          position,
          selection,
          question,
          earlier: exchanges.slice(-CHAT_LIMITS.followUps),
        }),
      });
      update((all) => [...all.slice(0, -1), { question, explanation: data.explanation }]);
      return true;
    } catch (err) {
      toast((err as Error).message, "error");
      update((all) => all.slice(0, -1));
      return false;
    }
  };

  const start = (selection: string, question: string) => {
    const thread = { id: randomId(), selection, position: getPosition(), exchanges: [] };
    // `send` adds the first exchange before this is shown
    setThreads((prev) => [thread, ...prev]);
    setActiveId(thread.id);
    return send(thread, question);
  };

  return {
    threads,
    activeId,
    onActivate: setActiveId,
    explain: (selection: string) => {
      const known = threads.find((t) => t.selection === selection);
      if (!known) return void start(selection, "");
      setThreads((prev) => [known, ...prev].filter((t, i) => i === 0 || t.id !== known.id));
      setActiveId(known.id);
    },
    ask: (question: string) => start("", question),
    reply: send,
  };
}

/** A question that comes back if it couldn't be answered */
function QuestionField({
  onAsk,
  ...props
}: {
  onAsk: (question: string) => Promise<boolean>;
  placeholder: string;
  label: string;
  busy?: boolean;
  autoFocus?: boolean;
}) {
  const [text, setText] = useState("");
  return (
    <Composer
      text={text}
      onTextChange={setText}
      maxLength={CHAT_LIMITS.question}
      onSend={async ({ text: question }) => {
        setText("");
        if (!(await onAsk(question))) setText((now) => now || question);
      }}
      {...props}
    />
  );
}

function ThreadView({
  thread,
  active,
  focus,
  onActivate,
  onReply,
}: {
  thread: Thread;
  active: boolean;
  /** Start writing right away */
  focus: boolean;
  onActivate: () => void;
  onReply: (question: string) => Promise<boolean>;
}) {
  const { selection, exchanges } = thread;
  const fieldRef = useRef<HTMLDivElement>(null);
  const busy = exchanges.some((e) => e.explanation === null);

  // Follow the conversation, so that the next question can be written
  useEffect(() => {
    if (exchanges.length > 1) fieldRef.current?.scrollIntoView({ block: "nearest" });
  }, [exchanges]);

  return (
    <div className="mt-4 border-t border-rule pt-3.5">
      <div className="line-clamp-3 text-[15px] font-[family-name:var(--font-body)] font-semibold leading-[1.4] text-ink">
        {selection || exchanges[0].question}
      </div>
      <div aria-live="polite">
        {exchanges.map(({ question, explanation }, i) => (
          <div key={i}>
            {i > 0 && (
              <div className="mt-3 whitespace-pre-wrap break-words rounded-md border border-rule bg-paper-sunk px-2.5 py-1.5 text-[14px] leading-[1.5] text-ink">
                <span className="sr-only">You: </span>
                {question}
              </div>
            )}
            <p
              className={`m-0 whitespace-pre-wrap text-[14px] leading-[1.55] ${i > 0 ? "mt-2" : "mt-1"}`}
            >
              {explanation ?? "Thinking…"}
            </p>
          </div>
        ))}
      </div>
      {active ? (
        <div ref={fieldRef} className="mt-3 scroll-mb-4">
          <QuestionField
            onAsk={onReply}
            placeholder="Ask more…"
            label="Ask more about this"
            busy={busy}
            autoFocus={focus}
          />
        </div>
      ) : (
        <button
          onClick={onActivate}
          className="tap mt-2 cursor-pointer border-0 bg-transparent p-0 text-[13px] font-medium text-ink-soft hover:text-ink"
        >
          Reply
        </button>
      )}
    </div>
  );
}

/** Help with a lesson from Claude, next to it */
export default function LessonPanel({
  threads,
  activeId,
  onActivate,
  ask,
  reply,
  selected,
  onExplain,
  openerRef,
  onClose,
}: Omit<ReturnType<typeof useExplanations>, "explain"> & {
  /** The selected word or phrase */
  selected: string | null;
  onExplain: (text: string) => void;
  openerRef: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const topRef = useRef<HTMLDivElement>(null);
  const shortcut = useShortcut("explain");
  const touch = useIsTouch();
  const offline = useIsOffline();
  // Chosen with "Reply", unlike new ones: those leave the keyboard to the text
  const [replyingTo, setReplyingTo] = useState<string | null>(null);

  const newest = threads[0]?.id;
  useEffect(() => {
    if (newest) topRef.current?.scrollIntoView({ block: "nearest" });
  }, [newest]);

  // The active one is gone if it couldn't be explained
  const active = threads.some((t) => t.id === activeId) ? activeId : newest;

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
      docked
    >
      <div className="sans text-[13px] text-ink-soft">
        <div ref={topRef} className="scroll-mt-20">
          {/* Always there next to the text, or the rest would move with each word */}
          {(selected || !touch || threads.length === 0) && (
            <div className="mb-2.5 flex min-h-6 items-center">
              {selected ? (
                <button
                  onClick={() => onExplain(selected)}
                  disabled={offline}
                  className="tap flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-[13px] font-medium text-ink hover:text-accent disabled:cursor-default disabled:opacity-50"
                >
                  <span className="truncate">Explain “{selected}”</span>
                  {shortcut && (
                    <kbd className="mono shrink-0 rounded border border-rule px-1.5 text-[11px] uppercase leading-[18px] text-ink-soft pointer-coarse:hidden">
                      {shortcut}
                    </kbd>
                  )}
                </button>
              ) : (
                <span className="text-ink-faint">Select a word or phrase to have it explained.</span>
              )}
            </div>
          )}
          <QuestionField onAsk={ask} placeholder="Ask about this page…" label="Your question" />
        </div>
        {threads.map((thread) => (
          <ThreadView
            key={thread.id}
            thread={thread}
            active={thread.id === active}
            focus={thread.id === replyingTo}
            onActivate={() => {
              setReplyingTo(thread.id);
              onActivate(thread.id);
            }}
            onReply={(question) => reply(thread, question)}
          />
        ))}
      </div>
    </SidePanel>
  );
}
