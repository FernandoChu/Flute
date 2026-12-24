import { useState, type ReactNode } from "react";
import {
  useReaderSettings,
  type ReaderSettings,
} from "../hooks/useReaderSettings";
import { isTouch } from "../lib/touch";

type Options<T> = { value: T; label: string }[];

const THEMES: Options<ReaderSettings["theme"]> = [
  { value: "paper", label: "Paper" },
  { value: "sepia", label: "Sepia" },
  { value: "dark", label: "Dark" },
];
const FONTS: Options<ReaderSettings["bodyFont"]> = [
  { value: "serif", label: "Serif" },
  { value: "sans", label: "Sans" },
  { value: "mono", label: "Mono" },
];
const STATUS_STYLES: Options<ReaderSettings["statusViz"]> = [
  { value: "underline", label: "Underline" },
  { value: "highlight", label: "Highlight" },
  { value: "dot", label: "Dot" },
];
const WIDTHS: Options<ReaderSettings["colWidth"]> = [
  { value: "narrow", label: "Narrow" },
  { value: "medium", label: "Medium" },
  { value: "wide", label: "Wide" },
];
const ALIGNMENTS: Options<ReaderSettings["textAlign"]> = [
  { value: "left", label: "Left" },
  { value: "justify", label: "Justify" },
];

function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  large,
  className = "",
}: {
  label: string;
  options: Options<T>;
  value: T;
  onChange: (value: T) => void;
  large: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={className}>
      <div className="mb-1.5">{label}</div>
      <div className="flex gap-0.5 rounded-[7px] bg-paper-sunk p-[3px]">
        {options.map((o) => (
          <button
            key={o.value}
            onClick={() => onChange(o.value)}
            aria-pressed={value === o.value}
            className={`flex-1 cursor-pointer rounded-[5px] border-0 p-0 text-[13px] ${
              large ? "h-10" : "h-[30px]"
            } ${
              value === o.value
                ? "bg-paper font-semibold text-ink shadow-[var(--shadow-sm)]"
                : "bg-transparent text-ink-soft"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  display,
  large,
  ...input
}: {
  label: string;
  display: ReactNode;
  large: boolean;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <label className="block">
      <span className="flex justify-between">
        {label}
        <span className="text-ink">{display}</span>
      </span>
      <input
        type="range"
        {...input}
        className={`m-0 block w-full cursor-pointer accent-accent ${
          large ? "h-10" : "h-7"
        }`}
      />
    </label>
  );
}

export function ReadingAppearanceTitle() {
  return (
    <div>
      <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
        Reading appearance
      </h2>
      <div className="sans mt-0.5 text-[13px] text-ink-soft">
        Applies to all lessons
      </div>
    </div>
  );
}

/** How lessons look: in the reader and in the settings */
export default function ReadingAppearance({
  className = "",
}: {
  className?: string;
}) {
  const { settings, update } = useReaderSettings();
  // Decided once, so that nothing moves away from under a finger
  const [large] = useState(isTouch);

  return (
    <div
      className={`sans grid gap-x-8 gap-y-3.5 text-[13px] text-ink-soft ${className}`}
    >
      <Choice
        label="Theme"
        options={THEMES}
        value={settings.theme}
        onChange={(v) => update("theme", v)}
        large={large}
      />
      <Choice
        label="Font"
        options={FONTS}
        value={settings.bodyFont}
        onChange={(v) => update("bodyFont", v)}
        large={large}
      />
      <Slider
        label="Text size"
        display={`${settings.fontSize}px`}
        min={14}
        max={26}
        step={1}
        value={settings.fontSize}
        onChange={(e) => update("fontSize", Number(e.target.value))}
        large={large}
      />
      <Slider
        label="Line height"
        display={settings.lineHeight.toFixed(2)}
        min={1.4}
        max={2}
        step={0.05}
        value={settings.lineHeight}
        onChange={(e) => update("lineHeight", Number(e.target.value))}
        large={large}
      />
      <Choice
        label="Word status"
        options={STATUS_STYLES}
        value={settings.statusViz}
        onChange={(v) => update("statusViz", v)}
        large={large}
      />
      {/* Phones are narrower than any of these */}
      <Choice
        label="Column width"
        options={WIDTHS}
        value={settings.colWidth}
        onChange={(v) => update("colWidth", v)}
        large={large}
        className="max-sm:hidden"
      />
      <Choice
        label="Alignment"
        options={ALIGNMENTS}
        value={settings.textAlign}
        onChange={(v) => update("textAlign", v)}
        large={large}
      />
      <Slider
        label="Paragraphs per page"
        display={settings.paragraphsPerPage}
        min={2}
        max={30}
        step={1}
        value={settings.paragraphsPerPage}
        onChange={(e) => update("paragraphsPerPage", Number(e.target.value))}
        large={large}
      />
    </div>
  );
}
