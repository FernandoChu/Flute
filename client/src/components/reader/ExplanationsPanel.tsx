import { useEffect, useRef, useState, type RefObject } from "react";
import { CHAT_LIMITS } from "shared";
import type { Thread, useExplanations } from "../../hooks/useExplanations";
import { useShortcut } from "../../hooks/useKeybindings";
import { useIsOffline } from "../../lib/offline/connection";
import { useIsTouch } from "../../lib/touch";
import Composer from "../chat/Composer";
import SidePanel from "../SidePanel";

/** A question that comes back if it couldn't be answered */
function QuestionField({
  onAsk,
  ...props
}: {
  onAsk: (question: string) => Promise<boolean>;
  placeholder: string;
  label: string;
  busy?: boolean;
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

export const EXPLANATIONS_PANEL_ID = "explanations-panel";

const quietButton =
  "tap cursor-pointer border-0 bg-transparent p-0 text-[13px] text-ink-soft hover:text-ink";

function ThreadView({
  thread,
  open,
  onToggle,
  onReply,
  onDelete,
  onUndo,
  back,
}: {
  thread: Thread;
  open: boolean;
  onToggle: () => void;
  onReply: (question: string) => Promise<boolean>;
  onDelete: () => void;
  onUndo: () => void;
  /** Goes back to the page that was read before this was looked up */
  back?: { label: string; onClick: () => void };
}) {
  const { selection, exchanges } = thread;
  const title = selection || exchanges[0].question;
  const threadRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const busy = exchanges.some((e) => e.explanation === null);
  // Keeps what was being written when another one is opened
  const wasOpen = useRef(open);
  wasOpen.current ||= open;

  useEffect(() => {
    if (open) threadRef.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  // Follow the conversation, so that the next question can be written
  const wasBusy = useRef(false);
  useEffect(() => {
    if (exchanges.length > 1 && busy !== wasBusy.current)
      fieldRef.current?.scrollIntoView({ block: "nearest" });
    wasBusy.current = busy;
  }, [exchanges.length, busy]);

  if (thread.deleted)
    return (
      <div className="flex items-center gap-3 border-t border-rule py-3">
        <span className="min-w-0 truncate text-ink-faint">Deleted “{title}”</span>
        <button onClick={onUndo} className={`${quietButton} shrink-0 font-medium`}>
          Undo
        </button>
      </div>
    );

  return (
    <div ref={threadRef} className="scroll-my-4 border-t border-rule">
      <h3 className="m-0">
        <button
          onClick={onToggle}
          aria-expanded={open}
          className="flex w-full cursor-pointer items-start gap-2 border-0 bg-transparent px-0 py-3 text-left text-[15px] font-semibold leading-[1.4] text-ink hover:text-accent"
        >
          <span
            className={`min-w-0 flex-1 font-[family-name:var(--font-body)] ${open ? "line-clamp-3" : "truncate"}`}
          >
            {title}
          </span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`mt-1 shrink-0 text-ink-faint ${open ? "rotate-180" : ""}`}
            aria-hidden
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </h3>
      {wasOpen.current && (
        <div hidden={!open} className="pb-4">
          <div aria-live="polite" className="-mt-2">
            {exchanges.map(({ question, explanation }, i) => (
              <div key={i}>
                {i > 0 && (
                  <div className="mt-3 whitespace-pre-wrap break-words rounded-md border border-rule bg-paper-sunk px-2.5 py-1.5 text-[14px] leading-[1.5] text-ink">
                    <span className="sr-only">You: </span>
                    {question}
                  </div>
                )}
                <p
                  className={`m-0 whitespace-pre-wrap text-[14px] leading-[1.55] ${i > 0 ? "mt-2" : ""}`}
                >
                  {explanation ?? "Thinking…"}
                </p>
              </div>
            ))}
          </div>
          <div ref={fieldRef} className="mt-3 scroll-mb-4">
            <QuestionField
              onAsk={onReply}
              placeholder="Ask more…"
              label="Ask more about this"
              busy={busy}
            />
            <div className="mt-2.5 flex justify-between gap-3">
              {back && (
                <button onClick={back.onClick} className={`${quietButton} font-medium`}>
                  {back.label}
                </button>
              )}
              <button
                onClick={onDelete}
                disabled={busy}
                className={`${quietButton} ml-auto disabled:cursor-default disabled:opacity-50`}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Help with a lesson or chat from Claude, next to it */
export default function ExplanationsPanel({
  about,
  title,
  explanations,
  selected,
  onExplain,
  onAsk,
  onShow,
  back,
  openerRef,
  onClose,
}: {
  about: "chapter" | "chat";
  /** Of the lesson or chat */
  title: string;
  explanations: ReturnType<typeof useExplanations>;
  /** The selected word or phrase */
  selected: string | undefined;
  onExplain: () => void;
  onAsk: (question: string) => Promise<boolean>;
  /** Show what a thread is about in the text */
  onShow: (thread: Thread) => void;
  back?: { label: string; onClick: () => void };
  openerRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const { threads, loaded, failed, openId, setOpenId, reply, setDeleted } = explanations;
  const shortcut = useShortcut("explain");
  const touch = useIsTouch();
  const offline = useIsOffline();

  return (
    <SidePanel
      id={EXPLANATIONS_PANEL_ID}
      label={`About this ${about}`}
      title={
        <div className="min-w-0">
          <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
            About this {about}
          </h2>
          <div className="sans mt-0.5 truncate text-[13px] text-ink-soft">{title}</div>
        </div>
      }
      openerRef={openerRef}
      onClose={onClose}
      docked
    >
      <div className="sans text-[13px] text-ink-soft">
        {/* Always there next to the text, or the rest would move with each word */}
        {(selected || !touch || threads.length === 0) && (
          <div className="mb-2.5 flex min-h-6 items-center">
            {selected ? (
              <button
                onClick={onExplain}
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
        <QuestionField
          onAsk={onAsk}
          placeholder={about === "chat" ? "Ask about this chat…" : "Ask about this page…"}
          label="Your question"
        />
        <div className="mt-4">
          {threads.map((thread) => (
            <ThreadView
              key={thread.id}
              thread={thread}
              open={thread.id === openId}
              onToggle={() => {
                if (thread.id === openId) return setOpenId(null);
                setOpenId(thread.id);
                onShow(thread);
              }}
              onReply={(question) => reply(thread, question)}
              onDelete={() => setDeleted(thread, true)}
              onUndo={() => setDeleted(thread, false)}
              back={back}
            />
          ))}
          {!loaded && !failed && threads.length === 0 && (
            <p className="m-0 border-t border-rule pt-3 text-ink-faint">Loading explanations…</p>
          )}
          {(failed || (loaded && threads.length === 0)) && (
            <p className="m-0 border-t border-rule pt-3 text-ink-faint">
              {!failed
                ? `No explanations yet for this ${about}.`
                : offline
                  ? "Your explanations are there again when you're online."
                  : "Couldn't load your explanations."}
            </p>
          )}
        </div>
      </div>
    </SidePanel>
  );
}
