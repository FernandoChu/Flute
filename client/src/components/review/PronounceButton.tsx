import { useCallback, useEffect } from "react";
import { useSpeech } from "../../hooks/useSpeech";
import PlayIcon from "../reader/PlayIcon";
import { useToast } from "../Toast";

/** Plays a word, also with the P key. Give it a key, so it stops with its card. */
export default function PronounceButton({
  term,
  langCode,
}: {
  term: string;
  langCode: string;
}) {
  const { toast } = useToast();
  const showError = useCallback(
    (err: unknown) => toast((err as Error).message, "error"),
    [toast],
  );
  const speak = useSpeech(langCode, showError);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const { tagName } = e.target as HTMLElement;
      if (tagName === "INPUT" || tagName === "TEXTAREA") return;
      if (e.key.toLowerCase() === "p") speak(term);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [speak, term]);

  return (
    <button
      onClick={(e) => {
        e.stopPropagation(); // Don't turn the card
        speak(term);
      }}
      aria-label="Play pronunciation"
      title="Play pronunciation (P)"
      className="inline-flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-rule bg-paper text-ink-soft hover:text-ink pointer-coarse:h-11 pointer-coarse:w-11"
    >
      <PlayIcon size={16} />
    </button>
  );
}
