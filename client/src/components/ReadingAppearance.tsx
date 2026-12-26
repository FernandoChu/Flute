import { useState, type ReactNode } from "react";
import {
  useReaderSettings,
  type ReaderSettings,
} from "../hooks/useReaderSettings";
import { canHideStatusBar } from "../hooks/useHiddenStatusBar";
import { isTouch } from "../lib/touch";
import Choice, { type Options } from "./Choice";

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
const STATUS_BAR: Options<ReaderSettings["statusBar"]> = [
  { value: "show", label: "Show" },
  { value: "hide", label: "Hide top" },
  { value: "both", label: "Hide both" },
];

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

export function ReadingAppearanceTitle({ inChat = false }: { inChat?: boolean }) {
  return (
    <div>
      <h2 className="display m-0 text-[20px] font-medium leading-tight text-ink">
        Reading appearance
      </h2>
      <div className="sans mt-0.5 text-[13px] text-ink-soft">
        {inChat ? "Applies to all chats and chapters" : "Applies to all chapters"}
      </div>
    </div>
  );
}

/** How lessons and chats look: in the reader, in chats and in the settings */
export default function ReadingAppearance({
  className = "",
  inChat = false,
}: {
  className?: string;
  /** Without what only changes lessons */
  inChat?: boolean;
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
      {!inChat && (
        <>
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
          {large && canHideStatusBar && (
            <Choice
              label="Android’s bars while reading"
              options={STATUS_BAR}
              value={settings.statusBar}
              onChange={(v) => update("statusBar", v)}
              large={large}
            />
          )}
        </>
      )}
    </div>
  );
}
