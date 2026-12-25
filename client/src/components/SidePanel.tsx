import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

/** As in Tailwind's `lg`. Without that much room, panels are at the bottom. */
export const hasRoom = () => matchMedia("(width >= 64rem)").matches;

/** Below the top bar. On screens without room for that, at the bottom. */
export default function SidePanel({
  id,
  label,
  title,
  openerRef,
  onClose,
  docked = false,
  children,
}: {
  /** For `aria-controls` of buttons that open and close it, if there are several */
  id?: string;
  label: string;
  title: ReactNode;
  /** The button that opened it, which also closes it */
  openerRef?: RefObject<HTMLElement | null>;
  onClose: () => void;
  /**
   * Along the right side, and open until it's closed, to use it together with
   * the page. That has to leave room for it: `--docked-panel`.
   */
  docked?: boolean;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = openerRef?.current;
    // Next to the page, it leaves the keyboard to that
    if (!docked || !hasRoom()) panelRef.current?.focus({ preventScroll: true });

    // Close with a press next to the panel, but not by scrolling the text: that
    // cancels the press. The opener closes the panel itself.
    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element;
      pressedOutside =
        !panelRef.current?.contains(target) &&
        !opener?.contains(target) &&
        !(id && target.closest(`[aria-controls="${id}"]`));
    };
    const onPointerUp = (e: PointerEvent) => {
      if (!pressedOutside || (docked && hasRoom())) return;
      onCloseRef.current();
      // Pressing the text only closes it, without selecting a word as well
      if (hasRoom() || (e.target as Element).closest("a, button, label, input, select")) return;
      const ignore = (click: MouseEvent) => {
        click.preventDefault();
        click.stopPropagation();
      };
      document.addEventListener("click", ignore, { capture: true, once: true });
      setTimeout(() => document.removeEventListener("click", ignore, true), 300);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      // While it stays open, Escape is also for what's next to it
      if (e.key !== "Escape") return;
      if (docked && hasRoom() && !panelRef.current?.contains(e.target as Node)) return;
      onCloseRef.current();
      opener?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("pointerup", onPointerUp);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [id, openerRef, docked]);

  return createPortal(
    <div
      ref={panelRef}
      id={id}
      role="dialog"
      aria-label={label}
      tabIndex={-1}
      className={
        "nice-scroll fixed z-[60] overflow-y-auto overscroll-contain border-rule bg-paper-deep outline-none " +
        "max-lg:inset-x-0 max-lg:bottom-[var(--bottom-bar)] max-sm:has-[textarea:focus]:bottom-0 max-lg:max-h-[52dvh] max-lg:rounded-t-[14px] max-lg:border-t " +
        (docked
          ? "lg:bottom-0 lg:right-0 lg:top-[calc(58px+env(safe-area-inset-top))] lg:z-30 lg:w-[var(--docked-panel)] lg:border-l"
          : "lg:right-[max(32px,calc(50%-668px))] lg:top-[calc(66px+env(safe-area-inset-top))] lg:max-h-[calc(100dvh-82px)] lg:w-[304px] lg:rounded-xl lg:border lg:shadow-[var(--shadow-lg)]")
      }
    >
      <div className={`mx-auto max-w-[680px] p-[18px] max-sm:px-5 ${docked ? "lg:px-6" : ""}`}>
        <div className="mb-3.5 flex items-start justify-between">
          {title}
          <button
            onClick={() => {
              onClose();
              openerRef?.current?.focus();
            }}
            aria-label="Close"
            className={`-mr-2.5 -mt-2 h-11 w-11 cursor-pointer border-0 bg-transparent p-0 text-[22px] leading-none text-ink-soft ${docked ? "" : "lg:hidden"}`}
          >
            ×
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
