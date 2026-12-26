/** What is being saved: a rating, or that the last one is taken back */
export type Saving = number | "undo" | null;

/** Covers a card while it's being saved. The card has to be `relative`. */
export default function SavingCover({ saving }: { saving: Saving }) {
  if (saving === null) return null;
  return (
    <div
      role="status"
      onClick={(e) => e.stopPropagation()} // Don't turn the card
      className="absolute inset-0 z-10 flex cursor-default items-center justify-center rounded-[13px] bg-[color-mix(in_oklch,var(--paper-deep)_80%,transparent)] transition-opacity duration-150 starting:opacity-0"
    >
      <span className="display rounded-full border border-rule bg-paper px-6 py-2.5 text-[20px] text-ink shadow-[var(--shadow-md)]">
        <span className="animate-pulse">{saving === "undo" ? "Undoing…" : "Saving…"}</span>
      </span>
    </div>
  );
}
