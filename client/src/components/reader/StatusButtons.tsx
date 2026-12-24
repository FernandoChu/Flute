import { WordStatus } from "shared";

const STATUS_BUTTONS: { key: number; short: string; hue: string }[] = [
  { key: WordStatus.New, short: "N", hue: "var(--st-new)" },
  { key: WordStatus.Learning1, short: "1", hue: "var(--st-l1)" },
  { key: WordStatus.Learning2, short: "2", hue: "var(--st-l2)" },
  { key: WordStatus.Learning3, short: "3", hue: "var(--st-l3)" },
  { key: WordStatus.Learning4, short: "4", hue: "var(--st-l4)" },
  { key: WordStatus.Known, short: "K", hue: "var(--st-known)" },
  { key: WordStatus.Ignored, short: "×", hue: "var(--st-ignored)" },
];

interface StatusButtonsProps {
  status: number;
  onChange: (status: number) => void;
  disabled?: boolean;
}

export default function StatusButtons({
  status,
  onChange,
  disabled = false,
}: StatusButtonsProps) {
  return (
    <div className="flex gap-1">
      {STATUS_BUTTONS.map((st) => (
        <button
          key={st.key}
          onClick={() => onChange(st.key)}
          disabled={disabled}
          className={`sans inline-flex flex-1 items-center justify-center gap-1 rounded-[5px] border py-2 text-[12px] font-medium transition-all duration-100 pointer-coarse:min-h-10 pointer-coarse:text-[14px] ${
            st.key === status
              ? "border-ink bg-ink text-paper"
              : "border-rule bg-paper text-ink-soft"
          } ${disabled ? "cursor-default opacity-60" : "cursor-pointer"}`}
          title={`Status ${st.short}`}
        >
          <span
            className="inline-block h-1.5 w-1.5 rounded-full"
            style={{
              background: st.hue,
              opacity: st.key === WordStatus.Known ? 0 : 1,
            }}
          />
          {st.short}
        </button>
      ))}
    </div>
  );
}
