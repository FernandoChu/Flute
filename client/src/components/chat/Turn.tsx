import { useMemo, useState, type ComponentProps, type CSSProperties, type ReactNode } from "react";
import { Link } from "wouter";
import { mapWordsToSentences, type Chat, type ChatTurn } from "shared";
import { findNewWords, unmarkKnown, type MarkedWords } from "../../hooks/useWordStatuses";
import { apiFetch } from "../../lib/api";
import PlayIcon from "../reader/PlayIcon";
import TokenizedText from "../reader/TokenizedText";
import { useToast } from "../Toast";
import Correction from "./Correction";
import { formatReset } from "./PlanUsage";

/** Tokens need a position that no other text on the page has */
const TOKENS_PER_TEXT = 10_000;

/** The position of the first token in a reply, or in its simpler version */
export const tokenOffsetOf = (index: number, simpler: boolean) =>
  (index * 2 + (simpler ? 1 : 0)) * TOKENS_PER_TEXT;

/** Which text a token is in, and its position there */
export const findText = (tokenIdx: number) => ({
  index: Math.floor(tokenIdx / TOKENS_PER_TEXT / 2),
  simpler: Math.floor(tokenIdx / TOKENS_PER_TEXT) % 2 === 1,
  token: tokenIdx % TOKENS_PER_TEXT,
});

const small =
  "sans tap inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-[12px] text-ink-faint hover:text-ink aria-expanded:text-ink disabled:cursor-default disabled:opacity-60";

const checkClass =
  "sans tap inline-flex h-5 cursor-pointer items-center rounded-full border-0 bg-paper-sunk px-2 py-0 align-middle text-[12px] leading-none text-ink-soft hover:text-ink disabled:cursor-default disabled:opacity-60";

type TextProps = Omit<ComponentProps<typeof TokenizedText>, "text" | "tokenOffset">;

/** A message from the user, and what Claude answered */
export default function Turn({
  chat,
  turn,
  index,
  textStyle,
  textProps,
  markKnown,
  onPlay,
  onEdit,
  onRetry,
  onTakeBack,
}: {
  chat: Pick<Chat, "id" | "language" | "nativeLanguage" | "settings">;
  turn: ChatTurn;
  index: number;
  /** The font of the reader */
  textStyle: CSSProperties;
  textProps: TextProps;
  /** Missing until the saved words are loaded */
  markKnown?: (words: ReturnType<typeof findNewWords>) => MarkedWords | null;
  onPlay: (text: string) => void;
  onEdit: (id: string, edit: (turn: ChatTurn) => ChatTurn) => void;
  onRetry: (turn: ChatTurn) => void;
  onTakeBack: (turn: ChatTurn) => void;
}) {
  const { toast } = useToast();
  const [translation, setTranslation] = useState<string | null>(null);
  const [showSimpler, setShowSimpler] = useState(false);
  const [waitingFor, setWaitingFor] = useState<"translation" | "simpler" | "check" | null>(null);
  /** What was last marked as known here, to undo it */
  const [marked, setMarked] = useState<MarkedWords | null>(null);
  const running = turn.state === "running";
  const url = `/chats/${chat.id}/turns/${turn.id}`;

  const request = async (kind: NonNullable<typeof waitingFor>, run: () => Promise<void>) => {
    setWaitingFor(kind);
    try {
      await run();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setWaitingFor(null);
    }
  };

  const translate = () => {
    if (translation !== null) return setTranslation(null);
    request("translation", async () => {
      const { data } = await apiFetch<{ data: { translation: string } }>("/translate/sentence", {
        method: "POST",
        body: JSON.stringify({
          sentence: turn.reply,
          sourceLang: chat.language.code,
          targetLang: chat.nativeLanguage.code,
        }),
      });
      setTranslation(data.translation);
    });
  };
  const simplify = () => {
    if (turn.simpler) return setShowSimpler((shown) => !shown);
    request("simpler", async () => {
      const { data } = await apiFetch<{ data: { text: string } }>(`${url}/simpler`, {
        method: "POST",
      });
      onEdit(turn.id, (t) => ({ ...t, simpler: data.text }));
      setShowSimpler(true);
    });
  };
  const check = () =>
    request("check", async () => {
      const { data } = await apiFetch<{ data: NonNullable<ChatTurn["correction"]> }>(
        `${url}/check`,
        { method: "POST" },
      );
      onEdit(turn.id, (t) => ({ ...t, correction: data }));
    });

  // Only of what is shown
  const sentences = useMemo(
    () =>
      mapWordsToSentences(
        running ? "" : [turn.reply, showSimpler && turn.simpler].filter(Boolean).join("\n"),
      ),
    [running, turn.reply, turn.simpler, showSimpler],
  );
  const newWords = markKnown ? findNewWords(sentences, textProps.getWord) : [];

  const readable = (text: string, offset: number): ReactNode => (
    <div data-text-block className="reader-text" style={textStyle}>
      <TokenizedText {...textProps} text={text} tokenOffset={offset} />
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      {(turn.text || turn.imageUrl) && (
        <div className="ml-auto max-w-[85%] rounded-[10px] border border-rule bg-paper-deep px-4 py-3">
          {turn.imageUrl && (
            <img
              src={turn.imageUrl}
              alt="Your picture"
              className={`block max-h-72 max-w-full rounded-md ${turn.text ? "mb-2.5" : ""}`}
            />
          )}
          {turn.text && (
            <div className="whitespace-pre-wrap [overflow-wrap:anywhere]" style={textStyle}>
              {turn.text}
            </div>
          )}
          {turn.correction ? (
            turn.correction.notes.length > 0 ? (
              <Correction text={turn.text} correction={turn.correction} />
            ) : (
              chat.settings.corrections === "ask" && (
                <div className="sans mt-1.5 text-[12px] text-success">✓ Nothing to correct</div>
              )
            )
          ) : (
            chat.settings.corrections === "ask" &&
            turn.text &&
            !running &&
            turn.error?.code !== "OFFLINE" && (
              <div className="mt-1.5 text-right">
                <button onClick={check} disabled={waitingFor === "check"} className={checkClass}>
                  {waitingFor === "check" ? "Checking…" : "Check"}
                </button>
              </div>
            )
          )}
        </div>
      )}

      {(turn.reply || running) && (
        <div>
          {running ? (
            <div aria-busy style={textStyle}>
              <span className="whitespace-pre-wrap">{turn.reply}</span>
              {!turn.reply && (
                <span className="mono animate-pulse text-[10px] uppercase tracking-[0.14em] text-ink-faint">
                  Claude is writing…
                </span>
              )}
            </div>
          ) : (
            readable(turn.reply, tokenOffsetOf(index, false))
          )}
          {!running && (
            <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 max-sm:gap-x-4">
              <button onClick={() => onPlay(turn.reply)} className={small}>
                <PlayIcon /> Listen
              </button>
              <button
                onClick={translate}
                disabled={waitingFor === "translation"}
                aria-expanded={translation !== null}
                className={small}
              >
                {waitingFor === "translation" ? "Translating…" : "Translate"}
              </button>
              <button
                onClick={simplify}
                disabled={waitingFor === "simpler"}
                aria-expanded={showSimpler}
                className={small}
              >
                {waitingFor === "simpler" ? "Simplifying…" : "Simplify"}
              </button>
              {markKnown && newWords.length > 0 ? (
                <button
                  onClick={() => setMarked(markKnown(newWords))}
                  title="Mark the new words of this message as known"
                  className={small}
                >
                  Mark {newWords.length} known
                </button>
              ) : (
                marked && (
                  <span className="sans text-[12px] text-ink-faint">
                    {marked.created.length + marked.updated.length} known ·{" "}
                    <button
                      onClick={() => {
                        unmarkKnown(marked);
                        setMarked(null);
                      }}
                      aria-label="Undo marking words as known"
                      className={small}
                    >
                      Undo
                    </button>
                  </span>
                )
              )}
              {turn.state === "stopped" && (
                <span className="sans text-[12px] text-ink-faint">Stopped</span>
              )}
            </div>
          )}
          {translation !== null && (
            <p className="m-0 mt-3 border-l-2 border-rule pl-3.5 text-[15px] italic text-accent">
              {translation}
            </p>
          )}
          {showSimpler && turn.simpler && (
            <div className="mt-3 border-l-2 border-rule pl-3.5">
              <div className="mono mb-1 text-[10px] uppercase tracking-[0.14em] text-ink-faint">
                More simply
              </div>
              {readable(turn.simpler, tokenOffsetOf(index, true))}
            </div>
          )}
        </div>
      )}

      {!running && !turn.reply && (
        <Unanswered turn={turn} onRetry={onRetry} onTakeBack={onTakeBack} />
      )}
    </div>
  );
}

const TITLES: Record<NonNullable<ChatTurn["error"]>["code"], string> = {
  PLAN_LIMIT: "Your Claude plan's limit is used up.",
  CLAUDE_LOGIN: "Flute isn't logged in to Claude.",
  INTERRUPTED: "Not answered yet.",
  CLAUDE_FAILED: "Not answered yet.",
  OFFLINE: "You're offline.",
};

function describe({ error }: ChatTurn): string {
  if (!error) return "You stopped the answer before it started.";
  switch (error.code) {
    case "PLAN_LIMIT":
      return error.resetsAt
        ? `It resets at ${formatReset(error.resetsAt)}. Your message is saved, so you can send it again then.`
        : "Your message is saved, so you can send it again later.";
    case "OFFLINE":
      return "Claude needs a connection. Your message may not have arrived yet.";
    default:
      return error.message;
  }
}

function Unanswered({
  turn,
  onRetry,
  onTakeBack,
}: {
  turn: ChatTurn;
  onRetry: (turn: ChatTurn) => void;
  onTakeBack: (turn: ChatTurn) => void;
}) {
  const code = turn.error?.code;
  return (
    <div role="status" className="rounded-[10px] border border-rule bg-paper-deep px-5 py-4">
      <div className="display text-[18px] font-medium text-ink">
        {code ? TITLES[code] : "Stopped."}
      </div>
      <p className="sans m-0 mt-1 text-[13px] text-ink-soft">{describe(turn)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={() => onRetry(turn)} className="btn">
          Try again
        </button>
        {code === "OFFLINE" && turn.text && (
          <button onClick={() => onTakeBack(turn)} className="btn btn-ghost">
            Edit
          </button>
        )}
        {code === "CLAUDE_LOGIN" && (
          <Link href="/settings?tab=chat" className="btn btn-ghost no-underline">
            Open settings
          </Link>
        )}
        {code === "PLAN_LIMIT" && (
          <Link href="/review" className="btn btn-ghost no-underline">
            Review words
          </Link>
        )}
      </div>
    </div>
  );
}
