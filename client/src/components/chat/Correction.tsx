import { Fragment, useState } from "react";
import { diffWords, type Correction as CorrectionData } from "shared";

export function CorrectionNotes({ notes }: { notes: CorrectionData["notes"] }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {notes.map((note, i) => (
        <li key={i} className="text-[13px] leading-[1.45] text-ink-soft">
          <span className="text-ink-faint line-through">{note.before}</span>
          {" → "}
          <span className="font-medium text-ink">{note.after}</span>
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
      <span className="whitespace-pre-wrap">
        {diffWords(text, correction.corrected).map((part, i) =>
          part.change === "same" ? (
            part.text
          ) : part.change === "removed" ? (
            <Fragment key={i}>
              <del className="text-ink-faint">{part.text.trimEnd()}</del>{" "}
            </Fragment>
          ) : (
            <ins key={i} className="font-medium text-success no-underline">
              {part.text}
            </ins>
          ),
        )}
      </span>{" "}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="sans tap cursor-pointer border-0 bg-transparent p-0 text-[12px] text-ink-faint underline underline-offset-2"
      >
        {open ? "Less" : "Why?"}
      </button>
      {open && (
        <div className="mt-2 border-t border-rule pt-2">
          <CorrectionNotes notes={correction.notes} />
        </div>
      )}
    </div>
  );
}
