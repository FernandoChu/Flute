import { Fragment, useState } from "react";
import { diffWords, type Correction as CorrectionData } from "shared";

export function CorrectionNotes({ notes }: { notes: CorrectionData["notes"] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {notes.map((note, i) => (
        <li key={i} className="text-[13px] leading-[1.45] text-ink-soft">
          {/* What only sounds better wasn't wrong */}
          <span
            className={`line-through ${note.kind === "better" ? "text-ink-faint" : "text-accent"}`}
          >
            {note.before}
          </span>
          {" → "}
          <span className="font-medium text-success">{note.after}</span>
          {note.kind === "better" && (
            <span className="text-ink-faint"> (sounds more natural)</span>
          )}
          <div>{note.why}</div>
        </li>
      ))}
    </ul>
  );
}

/** What was wrong in a message, below it */
export default function Correction({
  text,
  correction,
}: {
  text: string;
  correction: CorrectionData;
}) {
  const [open, setOpen] = useState(false);
  if (correction.notes.length === 0) return null;
  return (
    <div className="sans mt-2 text-[13px] leading-[1.5] text-ink-soft">
      <div className="flex items-end gap-3">
        <span className="min-w-0 flex-1 whitespace-pre-wrap">
          {diffWords(text, correction.corrected).map((part, i) =>
            part.change === "same" ? (
              part.text
            ) : part.change === "removed" ? (
              <Fragment key={i}>
                <del className="text-accent">{part.text.trimEnd()}</del>{" "}
              </Fragment>
            ) : (
              <ins key={i} className="font-medium text-success no-underline">
                {part.text}
              </ins>
            ),
          )}
        </span>
        {/* In the same place in every message */}
        <button
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label="Why?"
          title="Why?"
          className={`tap -m-1 inline-flex shrink-0 cursor-pointer border-0 bg-transparent p-1 hover:text-ink ${
            open ? "text-ink" : "text-ink-faint"
          }`}
        >
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M9.2 9.2a2.9 2.9 0 0 1 5.6 1c0 1.9-2.8 2.4-2.8 4.1M12 17.4v.1" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="mt-2 border-t border-rule pt-2">
          <CorrectionNotes notes={correction.notes} />
        </div>
      )}
    </div>
  );
}
