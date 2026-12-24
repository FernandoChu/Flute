import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { DragStore } from "../../hooks/useTextSelection";

/** Between the finger and the bubble, above it and beside it */
const ABOVE_PX = 48;
const BESIDE_PX = 44;
/** Closer to the top than this, there is no room above the finger */
const NEAR_TOP_PX = 136;
const MARGIN_PX = 8;

/** Leave out the middle of a long text, between words if it has spaces */
function shorten(text: string, head: number, tail: number): string {
  if (text.length <= head + tail + 6) return text;
  const start = text.slice(0, head).replace(/\s\S*$/, "");
  const end = text.slice(-tail).replace(/^\S*\s/, "");
  return `${start} … ${end}`;
}

/** Shows the phrase that is being selected, which the finger covers. */
export default function SelectionBubble({
  store,
  fontFamily,
  fontSize,
}: {
  store: DragStore;
  fontFamily: string;
  fontSize: number;
}) {
  const drag = useSyncExternalStore(store.subscribe, store.get);
  const ref = useRef<HTMLDivElement>(null);
  const wasBeside = useRef(false);

  // With some slack, or it could jump back and forth
  const beside =
    !!drag && drag.y < NEAR_TOP_PX + (wasBeside.current ? 16 : 0);

  useLayoutEffect(() => {
    wasBeside.current = beside;
    const el = ref.current;
    if (!drag || !el) return;
    const viewWidth = document.documentElement.clientWidth;
    const onLeft = drag.x > viewWidth / 2;
    const room = beside
      ? (onLeft ? drag.x : viewWidth - drag.x) - BESIDE_PX - MARGIN_PX
      : viewWidth - 2 * MARGIN_PX;
    el.style.maxWidth = `${Math.min(340, room)}px`;

    const { width, height } = el.getBoundingClientRect();
    let left = drag.x - width / 2;
    let top = drag.y - ABOVE_PX - height;
    if (beside) {
      left = onLeft ? drag.x - BESIDE_PX - width : drag.x + BESIDE_PX;
      top = drag.y - height / 2;
    }
    left = Math.min(left, viewWidth - MARGIN_PX - width);
    el.style.left = `${Math.max(MARGIN_PX, left)}px`;
    el.style.top = `${Math.max(MARGIN_PX, top)}px`;
  });

  if (!drag) return null;
  const { before, word, after, backwards, cancels } = drag;
  if (!word && !cancels) return null; // Holding a space
  // More of the end that is moving
  const [near, far] = beside ? [12, 8] : [24, 16];

  return createPortal(
    <div
      ref={ref}
      aria-hidden
      className="selection-bubble pointer-events-none fixed z-[90] w-max rounded-[10px] border border-ink-ghost bg-paper-deep px-3.5 py-2 text-center leading-[1.35] text-ink shadow-[var(--shadow-lg)] [overflow-wrap:anywhere]"
      style={{ fontFamily, fontSize: Math.min(fontSize + 2, 24) }}
    >
      {cancels ? (
        <span className="sans text-[14px] text-ink-soft">Let go to cancel</span>
      ) : (
        <>
          {backwards ? before : shorten(before, far, near)}
          <strong className="font-semibold text-accent">{word}</strong>
          {backwards ? shorten(after, near, far) : after}
        </>
      )}
    </div>,
    document.body,
  );
}
