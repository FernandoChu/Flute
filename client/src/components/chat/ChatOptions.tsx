import { useState } from "react";
import type { ChatSettings, PractiseWord } from "shared";
import { isTouch } from "../../lib/touch";
import Choice, { type Options } from "../Choice";

const PRACTISE: Options<"off" | "on"> = [
  { value: "off", label: "Off" },
  { value: "on", label: "On" },
];
const CORRECTIONS: Options<ChatSettings["corrections"]> = [
  { value: "off", label: "Off" },
  { value: "ask", label: "When I ask" },
  { value: "always", label: "Always" },
];
const DIFFICULTIES: Options<ChatSettings["difficulty"]> = [
  { value: "easy", label: "Easy" },
  { value: "right", label: "Just right" },
  { value: "hard", label: "Hard" },
];
const MODELS: Options<ChatSettings["model"]> = [
  { value: "haiku", label: "Haiku" },
  { value: "sonnet", label: "Sonnet" },
  { value: "opus", label: "Opus" },
];

/** The settings of a chat, or those for new ones */
export default function ChatOptions({
  settings,
  onChange,
  words,
  cameUp,
  className = "",
}: {
  settings: ChatSettings;
  onChange: (changes: Partial<ChatSettings>) => void;
  /** The words to practise in this chat */
  words?: PractiseWord[];
  /** Whether a word was used already */
  cameUp?: (term: string) => boolean;
  className?: string;
}) {
  const [large] = useState(isTouch);
  return (
    <div className={`sans grid gap-x-8 gap-y-3.5 text-[13px] text-ink-soft ${className}`}>
      <div>
        <Choice
          label="Practise my words"
          options={PRACTISE}
          value={settings.practise ? "on" : "off"}
          onChange={(v) => onChange({ practise: v === "on" })}
          large={large}
        />
        {settings.practise &&
          words &&
          (words.length > 0 ? (
            <ul className="m-0 mt-2.5 flex list-none flex-wrap gap-1.5 p-0">
              {words.map(({ term, translation }) => {
                const used = cameUp?.(term);
                return (
                  <li
                    key={term}
                    title={translation ?? undefined}
                    className={`rounded-full border px-2.5 py-0.5 text-[12px] ${
                      used ? "border-ink-ghost bg-paper text-ink" : "border-rule text-ink-soft"
                    }`}
                  >
                    {used && (
                      <span className="text-success" role="img" aria-label="Came up:">
                        ✓{" "}
                      </span>
                    )}
                    {term}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="m-0 mt-2 text-[12px] text-ink-faint">
              You aren't learning any words in this language yet.
            </p>
          ))}
      </div>
      <Choice
        label="Corrections"
        options={CORRECTIONS}
        value={settings.corrections}
        onChange={(v) => onChange({ corrections: v })}
        large={large}
      />
      <Choice
        label="Difficulty"
        options={DIFFICULTIES}
        value={settings.difficulty}
        onChange={(v) => onChange({ difficulty: v })}
        large={large}
      />
      <Choice
        label="Model"
        options={MODELS}
        value={settings.model}
        onChange={(v) => onChange({ model: v })}
        large={large}
      />
    </div>
  );
}
