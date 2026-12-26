import { useCallback, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "wouter";
import type { Chat, ChatKind, ChatSettings, ChatSummary } from "shared";
import ChatOptions from "../components/chat/ChatOptions";
import Composer from "../components/chat/Composer";
import PlanUsage from "../components/chat/PlanUsage";
import RolePlayDialog from "../components/chat/RolePlayDialog";
import Menu from "../components/Menu";
import OfflineNotice from "../components/OfflineNotice";
import RenameModal from "../components/RenameModal";
import SidePanel from "../components/SidePanel";
import { useToast } from "../components/Toast";
import { useChatStatus } from "../hooks/useChatStatus";
import { useDueCount } from "../hooks/useDueCount";
import { NO_FILTERS } from "../hooks/useReviewFilters";
import { apiFetch, isOfflineError } from "../lib/api";
import { setFirstMessage, useDraft, type Message } from "../lib/chat-draft";
import { copiedRecent, fetchOrCopy } from "../lib/offline/copy";

const KINDS: Record<ChatKind, string> = {
  chat: "Chat",
  roleplay: "Role-play",
  lesson: "Chapter",
  words: "Words",
};

const eyebrow = "mono text-[10px] uppercase tracking-[0.14em] text-ink-faint";

function formatDate(date: string): string {
  const then = new Date(date);
  const now = new Date();
  if (then.toDateString() === now.toDateString())
    return then.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return then.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(then.getFullYear() !== now.getFullYear() && { year: "numeric" }),
  });
}

function Starter({
  title,
  children,
  onClick,
  disabled,
}: {
  title: string;
  children: string;
  onClick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="flex cursor-pointer flex-col rounded-[10px] border border-rule bg-paper-deep px-5 py-4 text-left hover:border-ink-ghost disabled:cursor-default disabled:opacity-60 max-sm:px-4 max-sm:py-3"
    >
      <span className="display block text-[18px] font-medium leading-[1.2] text-ink max-sm:text-[16px]">
        {title}
      </span>
      <span className="sans mt-1 line-clamp-3 text-[13px] leading-[1.4] text-ink-faint">
        {children}
      </span>
    </button>
  );
}

/** Where chats with Claude start, and the earlier ones */
export default function ChatPage() {
  const queryClient = useQueryClient();
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const dueCount = useDueCount(NO_FILTERS);
  const [text, setText] = useDraft("new");
  const [picture, setPicture] = useState<string>();
  const [showRolePlay, setShowRolePlay] = useState(false);
  const [renamed, setRenamed] = useState<ChatSummary | null>(null);
  const { settings: defaults, language, usage } = useChatStatus();
  /** What's different from the defaults, for the next chat only */
  const [changes, setChanges] = useState<Partial<ChatSettings>>({});
  const [showOptions, setShowOptions] = useState(false);
  const pickPicture = useRef(() => {});
  const setPickPicture = useCallback((pick: () => void) => {
    pickPicture.current = pick;
  }, []);
  const onError = (err: Error) => toast(err.message, "error");

  const { data: chats, error } = useQuery({
    queryKey: ["chats"],
    queryFn: async () => (await apiFetch<{ data: ChatSummary[] }>("/chats")).data,
  });
  const { data: recent } = useQuery({
    queryKey: ["progress-recent"],
    queryFn: () =>
      fetchOrCopy<{ lesson: { id: string; title: string } } | null>(
        "/progress/recent",
        copiedRecent,
      ),
  });
  const lesson = recent?.data?.lesson;

  const start = useMutation({
    mutationFn: async ({
      message,
      ...chat
    }: {
      kind: ChatKind;
      title?: string;
      scenario?: string;
      lessonId?: string;
      message?: Message;
    }) => {
      const { data } = await apiFetch<{ data: Chat }>("/chats", {
        method: "POST",
        body: JSON.stringify({ ...chat, settings: changes }),
      });
      if (message) setFirstMessage(data.id, message);
      return data;
    },
    onSuccess: (chat, { message }) => {
      if (message) setText("");
      navigate(`/chat/${chat.id}`);
    },
    onError,
  });

  const rename = useMutation({
    mutationFn: ({ id, title }: { id: string; title: string }) =>
      apiFetch(`/chats/${id}`, { method: "PUT", body: JSON.stringify({ title }) }),
    onSuccess: () => {
      setRenamed(null);
      queryClient.invalidateQueries({ queryKey: ["chats"] });
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/chats/${id}`, { method: "DELETE" }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["chats"] }),
    onError,
  });

  if (isOfflineError(error) && !chats)
    return <OfflineNotice>Claude needs a connection. You can still read your chapters.</OfflineNotice>;

  const options = (
    <>
      <ChatOptions
        settings={{ ...defaults, ...changes }}
        language={language?.name}
        onChange={(change) => setChanges((prev) => ({ ...prev, ...change }))}
      />
      {(usage?.fiveHour || usage?.sevenDay) && (
        <div className="mt-[18px] border-t border-rule pt-3.5">
          <div className="sans mb-2.5 text-[13px] text-ink-soft">Claude plan</div>
          <PlanUsage usage={usage} />
        </div>
      )}
    </>
  );

  return (
    <div className="page relative z-[1] mx-auto grid max-w-[1100px] grid-cols-[minmax(0,1fr)_280px] items-start gap-12 max-lg:max-w-[900px] max-lg:grid-cols-1">
      <div className="min-w-0">
        <div className="mb-7">
          <div className={`${eyebrow} mb-2`}>Chat</div>
          <h1 className="display page-title m-0 font-medium tracking-[-0.02em]! text-ink">
            What shall we talk about?
          </h1>
        </div>

        <Composer
          text={text}
          onTextChange={setText}
          picture={picture}
          onPictureChange={setPicture}
          onSend={(message) => start.mutate({ kind: "chat", message })}
          busy={start.isPending}
          placeholder="Write something…"
          autoFocus
          pickPicture={setPickPicture}
          onSettings={() => setShowOptions(true)}
        />

        <div className="mt-6 grid grid-cols-2 gap-3">
          {lesson && (
            <Starter
              title="Your last chapter"
              onClick={() => start.mutate({ kind: "lesson", lessonId: lesson.id })}
              disabled={start.isPending}
            >
              {lesson.title}
            </Starter>
          )}
          <Starter
            title="Words to practise"
            onClick={() => start.mutate({ kind: "words" })}
            disabled={start.isPending}
          >
            {dueCount > 0
              ? `Use the words you're learning. ${dueCount} ${dueCount === 1 ? "is" : "are"} due.`
              : "Use the words you're learning."}
          </Starter>
          <Starter
            title="A role-play"
            onClick={() => setShowRolePlay(true)}
            disabled={start.isPending}
          >
            At a café, the doctor's, or anywhere else.
          </Starter>
          <Starter
            title="A picture"
            onClick={() => pickPicture.current()}
            disabled={start.isPending}
          >
            Describe it, and talk about it.
          </Starter>
        </div>

        {chats && chats.length > 0 && (
          <>
            <div className={`${eyebrow} mb-3.5 mt-11`}>Earlier chats</div>
            <div className="overflow-hidden rounded-[10px] border border-rule bg-paper-deep">
              {chats.map((chat) => (
                <Link
                  key={chat.id}
                  href={`/chat/${chat.id}`}
                  className="flex items-center gap-4 border-b border-rule-soft px-6 py-4 text-ink no-underline last:border-b-0 hover:bg-paper-sunk max-sm:gap-3 max-sm:px-4 max-sm:py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="display truncate text-[17px] font-medium">{chat.title}</div>
                    <div className="mt-0.5 truncate text-[14px] text-ink-soft">
                      {chat.preview || "Nothing yet"}
                    </div>
                    <div className="mono mt-1 text-[10px] tracking-[0.04em] text-ink-faint">
                      {[
                        formatDate(chat.updatedAt),
                        chat.language.name,
                        chat.kind !== "chat" && KINDS[chat.kind],
                        chat.finished && "Finished",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <Menu
                    label={`More about ${chat.title}`}
                    items={[
                      { label: "Rename", onClick: () => setRenamed(chat) },
                      "sep",
                      {
                        label: "Delete chat",
                        danger: true,
                        onClick: () => {
                          if (confirm("Delete this chat? This cannot be undone."))
                            remove.mutate(chat.id);
                        },
                      },
                    ]}
                  />
                </Link>
              ))}
            </div>
          </>
        )}

      </div>

      <aside className="nice-scroll sticky top-[82px] max-h-[calc(100dvh-98px)] overflow-y-auto rounded-xl border border-rule bg-paper-deep p-[18px] max-lg:hidden">
        <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
          New chat
        </h2>
        <div className="sans mb-3.5 mt-0.5 text-[13px] text-ink-soft">Only for the next one</div>
        {options}
      </aside>

      {showOptions && (
        <SidePanel
          label="Chat settings"
          title={
            <div>
              <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
                New chat
              </h2>
              <div className="sans mt-0.5 text-[13px] text-ink-soft">Only for the next one</div>
            </div>
          }
          onClose={() => setShowOptions(false)}
        >
          {options}
        </SidePanel>
      )}
      {showRolePlay && (
        <RolePlayDialog
          onClose={() => setShowRolePlay(false)}
          onStart={(scenario, title) => start.mutate({ kind: "roleplay", scenario, title })}
          pending={start.isPending}
        />
      )}
      {renamed && (
        <RenameModal
          kind="chat"
          current={renamed.title}
          pending={rename.isPending}
          onCancel={() => setRenamed(null)}
          onSave={(title) => rename.mutate({ id: renamed.id, title })}
        />
      )}
    </div>
  );
}
