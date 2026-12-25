import { useId, useState } from "react";
import { suggestedNewWords, type ChatSettings, type Level, type PractiseWord } from "shared";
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
const LEVELS: Options<Level> = [
  { value: "auto", label: "Auto, by how you write" },
  { value: "a1", label: "A1 – Beginner" },
  { value: "a2", label: "A2 – Elementary" },
  { value: "b1", label: "B1 – Intermediate" },
  { value: "b2", label: "B2 – Upper intermediate" },
  { value: "c1", label: "C1 – Advanced" },
  { value: "c2", label: "C2 – Proficient" },
];
const LIMITS = [2, 5, 10, 15, 20, 25, 30];
const MODELS: Options<ChatSettings["model"]> = [
  { value: "haiku", label: "Haiku" },
  { value: "sonnet", label: "Sonnet" },
  { value: "opus", label: "Opus" },
];

/** A setting with too many options for a `Choice` */
function Select<T extends string>({
  label,
  hint,
  options,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  options: Options<T>;
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="input"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && <p className="m-0 mt-1.5 text-[12px] leading-[1.4] text-ink-faint">{hint}</p>}
    </div>
  );
}

/** The settings of a chat, or those for new ones */
export default function ChatOptions({
  settings,
  language,
  onChange,
  words,
  cameUp,
  className = "",
}: {
  settings: ChatSettings;
  /** What the level is for */
  language?: string;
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
      <Select
        label={language ? `Level in ${language}` : "Level"}
        options={LEVELS}
        value={settings.level}
        onChange={(level) => onChange({ level })}
      />
      <Select
        label="Words that are new to you"
        hint="When Claude uses more, Flute asks it for more common ones."
        options={[
          { value: "", label: `Up to ${suggestedNewWords(settings.level)}% (suggested)` },
          // Also one that isn't in the list, if it was set in another way
          ...[...new Set([...LIMITS, settings.newWords ?? 10])]
            .filter((limit) => limit < 100)
            .sort((a, b) => a - b)
            .map((limit) => ({ value: `${limit}`, label: `Up to ${limit}%` })),
          { value: "100", label: "Any number" },
        ]}
        value={`${settings.newWords ?? ""}`}
        onChange={(v) => onChange({ newWords: v ? Number(v) : null })}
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
