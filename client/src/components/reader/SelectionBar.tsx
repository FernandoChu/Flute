import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import PlayIcon from "./PlayIcon";
import StatusButtons from "./StatusButtons";

interface SelectionBarProps {
  text: string;
  translation?: string;
  /** Finds the selected word, to keep it visible above the bar */
  getElement: () => HTMLElement | null | undefined;
  onPlay: () => void;
  onClose: () => void;
  /** For words only */
  status?: number;
  onSetStatus?: (status: number) => void;
  onDetails?: () => void;
  onTranslateSentence?: () => void;
  /** For phrases only */
  onRemove?: () => void;
  /** Ask Claude about it */
  onExplain?: () => void;
}

const roundButton =
  "inline-flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-rule bg-paper p-0 text-ink";
const wideButton = "btn min-h-10 flex-1";

/** What a mouse and keyboard can do with the selected text, for touchscreens. */
export default function SelectionBar({
  text,
  translation,
  getElement,
  onPlay,
  onClose,
  status,
  onSetStatus,
  onDetails,
  onTranslateSentence,
  onRemove,
  onExplain,
}: SelectionBarProps) {
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = getElement();
    if (!el || !barRef.current) return;
    // Room for the translation, which moves the word down
    const covered =
      el.getBoundingClientRect().bottom +
      40 -
      barRef.current.getBoundingClientRect().top;
    if (covered > 0) window.scrollBy({ top: covered, behavior: "smooth" });
    // Only when it opens. The bar has a key for each selection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Selected text"
      className="selection-bar fixed inset-x-0 bottom-0 z-[70] border-t border-rule bg-paper-deep px-4 pt-3 shadow-[var(--shadow-lg)]"
      style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto flex max-w-[560px] flex-col gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <div className="display truncate text-[20px] font-medium leading-tight text-ink">
              {text}
            </div>
            {translation && (
              <div className="truncate text-[15px] italic text-accent">
                {translation}
              </div>
            )}
          </div>
          <button
            onClick={onPlay}
            className={roundButton}
            aria-label="Play pronunciation"
          >
            <PlayIcon size={17} />
          </button>
          <button
            onClick={onClose}
            className={`${roundButton} text-[20px] leading-none`}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        {onSetStatus && (
          <StatusButtons status={status ?? 0} onChange={onSetStatus} />
        )}

        <div className="flex gap-2">
          {onTranslateSentence && (
            <button onClick={onTranslateSentence} className={wideButton}>
              Translate sentence
            </button>
          )}
          {onDetails && (
            <button onClick={onDetails} className={wideButton}>
              Details
            </button>
          )}
          {onExplain && (
            <button onClick={onExplain} className={wideButton}>
              Explain
            </button>
          )}
          {onRemove && (
            <button onClick={onRemove} className={wideButton}>
              Remove translation
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
