import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import {
  CHAT_LIMITS,
  extractSentence,
  mapWordsToSentences,
  type Chat,
  type ChatSettings,
  type SuggestedReply,
} from "shared";
import ChatOptions from "../components/chat/ChatOptions";
import Composer from "../components/chat/Composer";
import PlanUsage from "../components/chat/PlanUsage";
import Recap from "../components/chat/Recap";
import SaveLessonDialog from "../components/chat/SaveLessonDialog";
import Turn, { findText, tokenOffsetOf } from "../components/chat/Turn";
import Menu from "../components/Menu";
import OfflineNotice from "../components/OfflineNotice";
import ReadingAppearance, { ReadingAppearanceTitle } from "../components/ReadingAppearance";
import RenameModal from "../components/RenameModal";
import SidePanel from "../components/SidePanel";
import ExplanationsPanel from "../components/reader/ExplanationsPanel";
import { useInteractiveText } from "../components/reader/InteractiveText";
import { useToast } from "../components/Toast";
import { useChat } from "../hooks/useChat";
import { useChatStatus } from "../hooks/useChatStatus";
import { useExplanations, type Thread } from "../hooks/useExplanations";
import { FONT_FAMILY_FOR_BODY_FONT, useReaderSettings } from "../hooks/useReaderSettings";
import { apiFetch, isOfflineError } from "../lib/api";
import { useDraft, type Message } from "../lib/chat-draft";
import { useIsOffline } from "../lib/offline/connection";
import { findPlace, showPlace, startOfToken } from "../lib/place";

const eyebrow = "mono text-[10px] uppercase tracking-[0.14em] text-ink-faint";

/** Closer to the end than this, the page follows what Claude writes */
const NEAR_END_PX = 120;

function useStayAtEnd(contents: unknown, textStyle: unknown) {
  const atEnd = useRef(true);
  useEffect(() => {
    const onScroll = () => {
      const { scrollHeight } = document.documentElement;
      atEnd.current = window.innerHeight + window.scrollY > scrollHeight - NEAR_END_PX;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    if (atEnd.current) window.scrollTo({ top: document.documentElement.scrollHeight });
  }, [contents, textStyle]);
  return useCallback(() => {
    atEnd.current = true;
  }, []);
}

/** Keyboards are higher than this, and the address bar of the browser isn't */
const KEYBOARD_PX = 120;

/**
 * Keep what is above the composer there when a keyboard opens or closes. It
 * changes the height of the page, but browsers don't scroll by themselves.
 */
function useKeepAboveKeyboard() {
  useEffect(() => {
    let height = window.innerHeight;
    /** What the end of the view was at */
    let bottom = window.scrollY + height;
    let moved = false;
    const onScroll = () => {
      // Otherwise it's from the change that `onResize` is about to handle
      if (window.innerHeight === height) bottom = window.scrollY + height;
    };
    const onResize = () => {
      const change = window.innerHeight - height;
      height = window.innerHeight;
      // Not for the fields in panels, which are next to what they're about
      const opened = change < -KEYBOARD_PX && !!document.activeElement?.closest(".chat-composer");
      if (opened || (moved && change > KEYBOARD_PX)) {
        window.scrollTo({ top: bottom - height, behavior: "instant" });
        moved = opened;
      }
      bottom = window.scrollY + height;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
    };
  }, []);
}

export default function ConversationPage({ chatId }: { chatId: string }) {
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const { usage, enabled: canChat } = useChatStatus();
  const offline = useIsOffline();
  const { settings: reader } = useReaderSettings();
  const [text, setText] = useDraft(chatId);
  const [picture, setPicture] = useState<string>();
  const [suggestions, setSuggestions] = useState<SuggestedReply[] | null>(null);
  const [showOptions, setShowOptions] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const appearanceButtonRef = useRef<HTMLButtonElement>(null);
  const [showSave, setShowSave] = useState(false);
  const [showRename, setShowRename] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const showExplanations = explaining && canChat;
  const textRef = useRef<HTMLDivElement>(null);
  const onError = (err: Error) => toast(err.message, "error");

  const { chat, error, editChat, editTurn, send, retry, takeBack, stop } = useChat(
    chatId,
    (message) => {
      setText(message.text);
      setPicture(message.picture);
    },
  );
  const turns = chat?.turns;
  const last = turns?.at(-1);
  const running = last?.state === "running";

  const findSentence = useCallback(
    (term: string) => {
      for (const turn of [...(turns ?? [])].reverse()) {
        const sentence =
          extractSentence(turn.reply, term) ?? extractSentence(turn.simpler ?? "", term);
        if (sentence) return sentence;
      }
      return null;
    },
    [turns],
  );
  const words = useInteractiveText({
    containerRef: textRef,
    languageId: chat?.language.id ?? null,
    sourceLang: chat?.language.code,
    targetLang: chat?.nativeLanguage.code,
    findSentence,
    onExplain: canChat ? (text, tokenIdx) => explainSelected(text, tokenIdx) : undefined,
  });

  const explanations = useExplanations({ chatId }, showExplanations);
  /** A part of a message to show, once the panel is there */
  const [place, setPlace] = useState<{
    text: string;
    tokenOffset: number;
    position: number;
    length: number;
  } | null>(null);
  useLayoutEffect(() => {
    if (place) showPlace(textRef.current, place.text, place.tokenOffset, place);
  }, [place]);
  const explainSelected = (selected: string, tokenIdx: number) => {
    const { index, simpler, token } = findText(tokenIdx);
    const turn = turns?.[index];
    const text = simpler ? turn?.simpler : turn?.reply;
    if (!turn || !text) return;
    const selection = selected.trim().slice(0, CHAT_LIMITS.selection);
    const position = startOfToken(text, token);
    words.closeSelection();
    setExplaining(true);
    explanations.explain(selection, position, turn.id);
    setPlace({
      text,
      tokenOffset: tokenOffsetOf(index, simpler),
      position,
      length: selection.length,
    });
  };
  const showThread = ({ selection, turnId, position }: Thread) => {
    const index = turns?.findIndex((t) => t.id === turnId) ?? -1;
    if (!selection || !turns || index < 0) return;
    for (const simpler of [false, true]) {
      const text = simpler ? turns[index].simpler : turns[index].reply;
      const at = text ? findPlace(text, selection, position) : null;
      if (!text || at === null) continue;
      const tokenOffset = tokenOffsetOf(index, simpler);
      return setPlace({ text, tokenOffset, position: at, length: selection.length });
    }
  };

  const textStyle = useMemo(
    () => ({
      fontFamily: FONT_FAMILY_FOR_BODY_FONT[reader.bodyFont],
      fontSize: reader.fontSize,
      lineHeight: reader.lineHeight,
    }),
    [reader.bodyFont, reader.fontSize, reader.lineHeight],
  );
  const goToEnd = useStayAtEnd(turns, textStyle);
  useKeepAboveKeyboard();
  const { closeSelection } = words;
  const say = (message: Message) => {
    closeSelection();
    setText("");
    setPicture(undefined);
    setSuggestions(null);
    goToEnd();
    send(message);
  };

  const suggest = useMutation({
    mutationFn: () =>
      apiFetch<{ data: SuggestedReply[] }>(`/chats/${chatId}/suggestions`, { method: "POST" }),
    onSuccess: ({ data }) => {
      goToEnd();
      setSuggestions(data);
    },
    onError,
  });

  const change = useMutation({
    mutationFn: (changes: { title?: string; settings?: Partial<ChatSettings> }) =>
      apiFetch<{ data: Chat }>(`/chats/${chatId}`, {
        method: "PUT",
        body: JSON.stringify(changes),
      }),
    onSuccess: ({ data: { title, settings, words } }) => {
      editChat((chat) => ({ ...chat, title, settings, words }));
      setShowRename(false);
    },
    onError,
  });
  const changeSettings = (settings: Partial<ChatSettings>) => {
    editChat((chat) => ({ ...chat, settings: { ...chat.settings, ...settings } }));
    change.mutate({ settings });
  };

  const finish = useMutation({
    mutationFn: () => apiFetch(`/chats/${chatId}/finish`, { method: "POST" }),
    onSuccess: () => {
      goToEnd();
      queryClient.removeQueries({ queryKey: ["chat-recap", chatId] });
      editChat((chat) => ({ ...chat, finished: true, turns: [...chat.turns] }));
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => apiFetch(`/chats/${chatId}`, { method: "DELETE" }),
    onSuccess: () => navigate("/chat"),
    onError,
  });

  const said = useMemo(() => {
    const all = (turns ?? [])
      .map((t) => `${t.text}\n${t.state === "running" ? "" : t.reply}`)
      .join("\n");
    return { all, terms: mapWordsToSentences(all) };
  }, [turns]);
  const cameUp = (term: string) =>
    said.terms.has(term) || (term.includes(" ") && extractSentence(said.all, term) !== null);

  if (!chat || !turns) {
    if (isOfflineError(error))
      return <OfflineNotice>Claude needs a connection. You can still read your chapters.</OfflineNotice>;
    return (
      <div className="mono px-12 py-20 text-center text-[12px] uppercase tracking-[0.12em] text-ink-faint">
        {error ? "Chat not found" : "Loading chat…"}
        {error && (
          <div className="mt-5">
            <Link href="/chat" className="btn no-underline">
              ← Chats
            </Link>
          </div>
        )}
      </div>
    );
  }

  const canFinish = !chat.finished && !running && turns.some((t) => t.text || t.imageUrl);
  const canSave = !running && turns.some((t) => t.reply);
  const canSuggest = !!last?.reply && !running && !chat.finished;
  const answered = turns.findLast((t) => t.reply && t.state !== "running");
  const options = (
    <ChatOptions
      settings={chat.settings}
      language={chat.language.name}
      onChange={changeSettings}
      words={chat.words}
      cameUp={cameUp}
    />
  );

  return (
    // Room for the panel: next to this, or below it to still see what it's about
    <div className={showExplanations ? "max-lg:pb-[52dvh] lg:pr-[var(--docked-panel)]" : ""}>
      <div
        className={`relative z-[1] mx-auto grid w-full gap-12 px-12 max-sm:px-5 ${
          showExplanations
            ? "max-w-[772px] grid-cols-1"
            : "max-w-[1100px] grid-cols-[minmax(0,1fr)_280px] max-lg:grid-cols-1"
        }`}
        data-status-viz={reader.statusViz}
      >
        <div className="flex min-h-[calc(100dvh-58px)] min-w-0 flex-col max-sm:min-h-[calc(100dvh-env(safe-area-inset-top))]">
          {/* On phones it stays in view, because there is no navigation bar */}
          <div className="pb-5 pt-7 max-sm:sticky max-sm:top-[env(safe-area-inset-top)] max-sm:z-30 max-sm:-mx-5 max-sm:border-b max-sm:border-rule max-sm:bg-paper max-sm:px-3 max-sm:py-1.5">
            <div className={`${eyebrow} mb-2.5 flex flex-wrap items-center gap-2.5 max-sm:hidden`}>
              <Link href="/chat" className="tap text-ink-faint no-underline">
                Chats
              </Link>
              <span>·</span>
              <span>{chat.language.name}</span>
              {chat.lesson && (
                <>
                  <span>·</span>
                  <Link
                    href={`/reader/${chat.lesson.id}`}
                    className="tap text-ink-faint no-underline"
                  >
                    {chat.lesson.title}
                  </Link>
                </>
              )}
            </div>
            <div className="flex items-start gap-3 max-sm:items-center max-sm:gap-1">
              <Link
                href="/chat"
                aria-label="Chats"
                className="flex h-10 w-10 shrink-0 items-center justify-center text-[20px] leading-none text-ink no-underline sm:hidden"
              >
                ←
              </Link>
              <h1 className="display m-0 min-w-0 flex-1 text-[30px] font-medium leading-[1.15] tracking-[-0.02em]! text-ink max-sm:truncate max-sm:text-[17px]">
                {chat.title}
              </h1>
              <div className="mt-1 max-sm:mt-0">
                <Menu
                  label="Chat menu"
                  items={[
                    { label: "Chat settings", onClick: () => setShowOptions(true) },
                    { label: "Rename", onClick: () => setShowRename(true) },
                    ...(canChat
                      ? [
                          {
                            label: "Explanations",
                            disabled: !answered,
                            onClick: () => setExplaining(true),
                          },
                        ]
                      : []),
                    "sep",
                    {
                      label: "Save as chapter…",
                      disabled: !canSave,
                      onClick: () => setShowSave(true),
                    },
                    {
                      label: "Finish chat",
                      disabled: !canFinish,
                      onClick: () => finish.mutate(),
                    },
                    "sep",
                    {
                      label: "Delete chat",
                      danger: true,
                      onClick: () => {
                        if (confirm("Delete this chat? This cannot be undone.")) remove.mutate();
                      },
                    },
                  ]}
                />
              </div>
            </div>
            {chat.scenario && (
              <p className="m-0 mt-2 text-[14px] italic text-ink-soft max-sm:hidden">
                {chat.scenario}
              </p>
            )}
          </div>

          <div ref={textRef} className="flex flex-1 flex-col gap-8 pb-8 pt-4 text-ink">
            {turns.length === 0 && (
              <p className="m-0 text-ink-faint">
                Write in {chat.language.name}, or in {chat.nativeLanguage.name} if you're stuck.
              </p>
            )}
            {turns.map((turn, i) => (
              <Turn
                key={turn.id}
                chat={chat}
                turn={turn}
                index={i}
                textStyle={textStyle}
                textProps={words.textProps}
                markKnown={words.wordsLoaded ? words.markKnown : undefined}
                onPlay={words.play}
                onEdit={editTurn}
                onRetry={retry}
                onTakeBack={takeBack}
              />
            ))}
            {chat.finished && (
              <Recap
                // Its words and corrections can change while it's open
                key={turns.length}
                chatId={chatId}
                onSaveLesson={() => setShowSave(true)}
              />
            )}
          </div>

          <div className="chat-composer before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-5 before:bg-linear-to-t before:from-paper max-sm:before:hidden sticky bottom-0 z-20 -mx-1 bg-paper px-1 pb-[calc(16px+env(safe-area-inset-bottom))] pt-2 max-sm:-mx-5 max-sm:border-t max-sm:border-rule max-sm:px-5 max-sm:pb-[calc(12px+env(safe-area-inset-bottom))] max-sm:pt-3">
            {canSuggest && suggestions ? (
              <div className="mb-2 flex flex-col gap-2">
                {suggestions.map((s) => (
                  <button
                    key={s.text}
                    onClick={() => {
                      setText(s.text);
                      setSuggestions(null);
                    }}
                    className="cursor-pointer rounded-[10px] border border-rule bg-paper-deep px-4 py-2.5 text-left text-[15px] leading-[1.4] text-ink hover:border-ink-ghost"
                  >
                    {s.text}
                    <span className="mt-0.5 block text-[13px] italic text-ink-faint">
                      {s.translation}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              // Makes room for what is being written
              !text && (
                <div className="mb-2 flex items-center">
                  {canSuggest && (
                    <button
                      onClick={() => suggest.mutate()}
                      disabled={suggest.isPending || offline}
                      className="btn btn-ghost -ml-3.5 text-ink-soft!"
                    >
                      {suggest.isPending ? "Thinking of replies…" : "Help me reply"}
                    </button>
                  )}
                  <button
                    ref={appearanceButtonRef}
                    onClick={() => setShowAppearance((shown) => !shown)}
                    aria-label="Reading appearance"
                    title="Reading appearance"
                    aria-expanded={showAppearance}
                    className="btn btn-ghost -mr-3.5 ml-auto text-ink-soft!"
                  >
                    <span className="display text-[19px] font-medium leading-none">Aa</span>
                  </button>
                </div>
              )
            )}
            <Composer
              text={text}
              onTextChange={setText}
              picture={picture}
              onPictureChange={setPicture}
              onSend={say}
              onStop={running ? () => stop(last) : undefined}
              // It isn't on the server, so what comes next couldn't refer to it
              busy={last?.error?.code === "OFFLINE"}
              placeholder={`Write in ${chat.language.name}…`}
              autoFocus
            />
          </div>
        </div>

        {!showExplanations && (
          <aside className="max-lg:hidden">
            <div className="nice-scroll sticky top-[82px] mt-7 max-h-[calc(100dvh-98px)] overflow-y-auto rounded-xl border border-rule bg-paper-deep p-[18px]">
              <h2 className="display m-0 mb-3.5 text-[20px] font-medium leading-tight text-ink">
                This chat
              </h2>
              {options}
              {(usage?.fiveHour || usage?.sevenDay) && (
                <div className="mt-[18px] border-t border-rule pt-3.5">
                  <div className="sans mb-2.5 text-[13px] text-ink-soft">Claude plan</div>
                  <PlanUsage usage={usage} />
                </div>
              )}
              <div className="mt-[18px] flex flex-col gap-2 border-t border-rule pt-3.5">
                <button onClick={() => setShowSave(true)} disabled={!canSave} className="btn">
                  Save as chapter
                </button>
                <button
                  onClick={() => finish.mutate()}
                  disabled={!canFinish || finish.isPending}
                  className="btn"
                >
                  Finish chat
                </button>
              </div>
            </div>
          </aside>
        )}

        {showOptions && (
          <SidePanel
            label="Chat settings"
            title={
              <div>
                <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
                  Chat settings
                </h2>
                <div className="sans mt-0.5 text-[13px] text-ink-soft">For this chat only</div>
              </div>
            }
            onClose={() => setShowOptions(false)}
          >
            {options}
            {usage && (
              <div className="mt-[18px] border-t border-rule pt-3.5">
                <div className="sans mb-2.5 text-[13px] text-ink-soft">Claude plan</div>
                <PlanUsage usage={usage} />
              </div>
            )}
          </SidePanel>
        )}
        {showAppearance && (
          <SidePanel
            label="Reading appearance"
            title={<ReadingAppearanceTitle inChat />}
            openerRef={appearanceButtonRef}
            onClose={() => setShowAppearance(false)}
          >
            <ReadingAppearance inChat className="sm:max-lg:grid-cols-2" />
          </SidePanel>
        )}
        {showRename && (
          <RenameModal
            kind="chat"
            current={chat.title}
            pending={change.isPending}
            onCancel={() => setShowRename(false)}
            onSave={(title) => change.mutate({ title })}
          />
        )}
        {showSave && (
          <SaveLessonDialog
            chat={chat}
            onClose={() => setShowSave(false)}
            onSaved={(lesson) => {
              setShowSave(false);
              navigate(`/reader/${lesson.id}`);
            }}
          />
        )}
        {showExplanations && (
          <ExplanationsPanel
            about="chat"
            title={chat.title}
            explanations={explanations}
            selected={words.selected?.text}
            onExplain={() =>
              words.selected && explainSelected(words.selected.text, words.selected.tokenIdx)
            }
            onAsk={async (question) =>
              !!answered && explanations.ask(question, 0, answered.id)
            }
            onShow={showThread}
            onClose={() => setExplaining(false)}
          />
        )}
        {words.popups}
      </div>
    </div>
  );
}
