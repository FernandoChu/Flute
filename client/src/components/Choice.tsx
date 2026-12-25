export type Options<T> = { value: T; label: string }[];

/** A setting with a few options next to each other */
export default function Choice<T extends string>({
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
