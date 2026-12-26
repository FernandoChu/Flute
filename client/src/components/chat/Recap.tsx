import { useEffect, useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import type { ChatRecap, PractiseWord } from "shared";
import { apiFetch } from "../../lib/api";
import { CorrectionNotes } from "./Correction";

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-5 border-t border-rule pt-4">
      <div className="mono mb-2.5 text-[10px] uppercase tracking-[0.14em] text-ink-faint">
        {title}
      </div>
      {children}
    </div>
  );
}

function Words({ words }: { words: PractiseWord[] }) {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1.5 p-0 text-[15px] text-ink">
      {words.map(({ term, translation }) => (
        <li key={term}>
          {term}
          {translation && <span className="text-[14px] italic text-accent"> {translation}</span>}
        </li>
      ))}
    </ul>
  );
}

/** What came out of a chat, once it's finished */
export default function Recap({
  chatId,
  onSaveLesson,
}: {
  chatId: string;
  onSaveLesson: () => void;
}) {
  const { data: recap, isError } = useQuery({
    queryKey: ["chat-recap", chatId],
    queryFn: async () => (await apiFetch<{ data: ChatRecap }>(`/chats/${chatId}/recap`)).data,
    gcTime: 0,
  });
  const ref = useRef<HTMLElement>(null);
  const loaded = !!recap;
  useEffect(() => {
    if (loaded) ref.current?.scrollIntoView();
  }, [loaded]);
  if (!recap)
    return isError ? null : (
      <p className="mono m-0 text-center text-[10px] uppercase tracking-[0.14em] text-ink-faint">
        Loading recap…
      </p>
    );
  const { saved, corrections, practised, messages } = recap;
  return (
    <section
      ref={ref}
      aria-label="Recap"
      className="scroll-mt-20 rounded-[10px] border border-rule bg-paper-deep px-6 py-5 max-sm:px-5"
    >
      <div className="mono mb-2 text-[10px] uppercase tracking-[0.14em] text-ink-faint">
        Chat finished
      </div>
      <h2 className="display m-0 text-[28px] font-medium leading-[1.15] tracking-[-0.01em] text-ink">
        {messages === 1 ? "You wrote 1 message." : `You wrote ${messages} messages.`}
      </h2>
      {saved.length > 0 && (
        <Part title="Saved words">
          <Words words={saved} />
        </Part>
      )}
      {practised.length > 0 && (
        <Part title="Practised">
          <Words words={practised} />
        </Part>
      )}
      {corrections.length > 0 && (
        <Part title="Corrections">
          <CorrectionNotes notes={corrections} />
        </Part>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        <button onClick={onSaveLesson} className="btn">
          Save as chapter
        </button>
        <Link href="/chat" className="btn btn-primary no-underline">
          New chat
        </Link>
      </div>
    </section>
  );
}
