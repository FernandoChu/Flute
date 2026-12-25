import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { WordStatus } from "shared";
import type { Word } from "shared";
import { useShortcut } from "../../hooks/useKeybindings";
import type { WordChanges } from "../../hooks/useWordStatuses";
import PlayIcon from "./PlayIcon";
import StatusButtons from "./StatusButtons";

interface DictionaryLink {
  label: string;
  urlTemplate: string;
}

interface WordPopupProps {
  term: string;
  word: Word | undefined;
  anchorEl: HTMLElement;
  dictionaryLinks?: DictionaryLink[];
  onUpdateWord: (data: WordChanges) => void;
  onClose: () => void;
  onPlay?: () => void;
  onExplain?: () => void;
}

export default function WordPopup({
  term,
  word,
  anchorEl,
  dictionaryLinks,
  onUpdateWord,
  onClose,
  onPlay,
  onExplain,
}: WordPopupProps) {
  const explainKey = useShortcut("explain");
  const [translation, setTranslation] = useState(word?.translation ?? "");
  const [notes, setNotes] = useState(word?.notes ?? "");
  const popupRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(
    null,
  );

  // Show a saved value that arrives while the popup is open, such as the
  // automatic translation, unless the user has started typing.
  const savedTranslation = word?.translation ?? "";
  const savedNotes = word?.notes ?? "";
  const lastSavedRef = useRef({ translation: savedTranslation, notes: savedNotes });
  useEffect(() => {
    const last = lastSavedRef.current;
    lastSavedRef.current = { translation: savedTranslation, notes: savedNotes };
    setTranslation((cur) => (cur === last.translation ? savedTranslation : cur));
    setNotes((cur) => (cur === last.notes ? savedNotes : cur));
  }, [savedTranslation, savedNotes]);

  // Only the edited fields. Emptied ones are saved as null.
  const getEdits = (): WordChanges => ({
    ...(translation !== savedTranslation && {
      translation: translation.trim() || null,
    }),
    ...(notes !== savedNotes && { notes: notes.trim() || null }),
  });

  const closeRef = useRef<() => void>(() => {});
  closeRef.current = () => {
    const edits = getEdits();
    if (Object.keys(edits).length > 0) {
      onUpdateWord({ ...edits, status: word?.status ?? WordStatus.Learning1 });
    }
    onClose();
  };

  useEffect(() => {
    const rect = anchorEl.getBoundingClientRect();
    const popupWidth = 360;
    const top = rect.bottom + window.scrollY + 10;
    let left = rect.left + window.scrollX + rect.width / 2 - popupWidth / 2;
    if (left + popupWidth > window.innerWidth - 16)
      left = window.innerWidth - popupWidth - 16;
    if (left < 16) left = 16;
    setPosition({ top, left });
  }, [anchorEl]);

  useEffect(() => {
    function handleClickOutside(e: PointerEvent) {
      if (
        popupRef.current &&
        !popupRef.current.contains(e.target as Node) &&
        !anchorEl.contains(e.target as Node)
      ) {
        closeRef.current();
      }
    }
    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") closeRef.current();
    }
    document.addEventListener("pointerdown", handleClickOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleClickOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [anchorEl]);

  const handleStatusChange = (status: number) =>
    onUpdateWord({ ...getEdits(), status });

  const handleSaveTranslation = () =>
    onUpdateWord({
      ...getEdits(),
      status: word?.status ?? WordStatus.Learning1,
    });

  const currentStatus = word?.status ?? WordStatus.New;

  return createPortal(
    <div
      ref={popupRef}
      className="sheet absolute z-[80] w-[360px] overflow-hidden rounded-lg border border-rule bg-paper-deep shadow-[var(--shadow-lg)]"
      style={{
        top: position?.top ?? 0,
        left: position?.left ?? 0,
        visibility: position ? "visible" : "hidden",
      }}
    >
      {/* Header: term + close */}
      <div className="border-b border-rule-soft px-4 pb-2.5 pt-3.5">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <div className="display min-w-0 overflow-hidden text-ellipsis whitespace-nowrap text-[26px] font-medium tracking-[-0.01em] text-ink">
              {term}
            </div>
            {onPlay && (
              <button
                onClick={() => onPlay()}
                title="Play pronunciation"
                aria-label="Play pronunciation"
                className="inline-flex h-7 w-7 pointer-coarse:h-10 pointer-coarse:w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-rule bg-paper p-0 text-ink"
              >
                <PlayIcon />
              </button>
            )}
          </div>
          <button
            onClick={() => closeRef.current()}
            className="btn btn-ghost px-2 py-1 pointer-coarse:h-10 pointer-coarse:w-10 text-[18px] leading-none text-ink-faint"
            aria-label="Close"
          >
            ×
          </button>
        </div>
      </div>

      {/* Translation */}
      <div className="border-b border-rule-soft px-4 py-3">
        <div className="mono mb-1.5 text-[10px] uppercase tracking-[0.1em] text-ink-faint">
          Translation
        </div>
        <input
          type="text"
          value={translation}
          onChange={(e) => setTranslation(e.target.value)}
          placeholder="Add a translation…"
          className="input text-sm"
          onKeyDown={(e) => {
            if (e.key === "Enter") handleSaveTranslation();
          }}
        />
      </div>

      {/* Status row */}
      <div className="px-4 py-3">
        <div className="mono mb-2 flex justify-between text-[10px] uppercase tracking-[0.1em] text-ink-faint">
          <span>Status</span>
          <span className="text-ink-faint pointer-coarse:hidden">1–6</span>
        </div>
        <StatusButtons
          status={currentStatus}
          onChange={handleStatusChange}
        />
      </div>

      {/* Notes */}
      <div className="px-4 pb-3.5">
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Add a note…"
          rows={2}
          className="sans w-full resize-none rounded-[5px] border border-rule bg-paper px-2.5 py-2 text-[13px] leading-[1.4] text-ink"
        />
      </div>

      {(onExplain || !!dictionaryLinks?.length) && (
        <div className="flex flex-wrap gap-1.5 border-t border-rule-soft px-4 pb-3.5 pt-2.5">
          {onExplain && (
            <button
              onClick={() => {
                closeRef.current();
                onExplain();
              }}
              className="chip cursor-pointer"
            >
              Explain
              {explainKey && (
                <span className="text-ink-faint pointer-coarse:hidden">{explainKey}</span>
              )}
            </button>
          )}
          {dictionaryLinks?.map((dict, i) => (
            <a
              key={i}
              href={dict.urlTemplate.replace(
                "[FLUTE]",
                encodeURIComponent(term),
              )}
              target="_blank"
              rel="noopener noreferrer"
              className="chip no-underline"
            >
              {dict.label} ↗
            </a>
          ))}
        </div>
      )}
    </div>,
    document.body,
  );
}
