import {
  useState,
  useEffect,
  useRef,
  useLayoutEffect,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

export type MenuItem =
  | "sep"
  | {
      /** Text about what was just done */
      note: string;
    }
  | {
      label: string;
      shortcut?: string;
      danger?: boolean;
      onClick?: () => void;
      /** Leave the menu open, to show the result */
      keepOpen?: boolean;
      disabled?: boolean;
    };

/** A button that opens a menu: ⋯, unless it has children */
export default function Menu({
  items,
  heading,
  children,
  onClose,
  label = "More",
  align = "right",
}: {
  items: MenuItem[];
  heading?: string;
  children?: ReactNode;
  onClose?: () => void;
  label?: string;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const MENU_WIDTH = 220;
  const MENU_GAP = 4;

  const computePosition = () => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const menuHeight = menuRef.current?.offsetHeight ?? 0;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;

    // Horizontal: align to the chosen edge of the trigger, clamp to viewport
    let left =
      align === "right"
        ? rect.right + scrollX - MENU_WIDTH
        : rect.left + scrollX;
    const minLeft = scrollX + 8;
    const maxLeft = scrollX + window.innerWidth - MENU_WIDTH - 8;
    if (left < minLeft) left = minLeft;
    if (left > maxLeft) left = maxLeft;

    // Vertical: below by default; flip up if there isn't room
    let top = rect.bottom + scrollY + MENU_GAP;
    const spaceBelow = window.innerHeight - rect.bottom;
    if (menuHeight > 0 && spaceBelow < menuHeight + MENU_GAP + 8) {
      top = rect.top + scrollY - menuHeight - MENU_GAP;
    }

    setPosition({ top, left });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
    const onResize = () => computePosition();
    const onScroll = () => computePosition();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => {
      const t = e.target as Node;
      if (
        !triggerRef.current?.contains(t) &&
        !menuRef.current?.contains(t)
      ) {
        setOpen(false);
      }
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", h);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", h);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (open) return () => onCloseRef.current?.();
  }, [open]);

  return (
    <div
      style={{ position: "relative" }}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      <button
        ref={triggerRef}
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        title={label}
        aria-expanded={open}
        className={
          children
            ? "sans flex cursor-pointer items-center gap-2.5 rounded-full border-0 bg-transparent p-0 text-ink-soft"
            : "h-7 w-7 pointer-coarse:h-10 pointer-coarse:w-10"
        }
        style={children ? undefined : {
          borderRadius: 6,
          background: open ? "var(--paper-sunk)" : "transparent",
          border: "1px solid " + (open ? "var(--rule)" : "transparent"),
          color: "var(--ink-soft)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 16,
          lineHeight: 1,
          padding: 0,
        }}
      >
        {children ?? "⋯"}
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            style={{
              position: "absolute",
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              width: MENU_WIDTH,
              zIndex: 200,
              background: "var(--paper-deep)",
              border: "1px solid var(--rule)",
              borderRadius: 8,
              boxShadow: "var(--shadow-md)",
              padding: 4,
              visibility: position ? "visible" : "hidden",
            }}
          >
            {heading && (
              <div className="sans truncate border-b border-rule-soft px-2.5 pb-2 pt-1.5 text-[12px] text-ink-faint">
                {heading}
              </div>
            )}
            {items.map((it, i) =>
              it === "sep" ? (
                <div
                  key={i}
                  style={{
                    height: 1,
                    background: "var(--rule-soft)",
                    margin: "4px 0",
                  }}
                />
              ) : "note" in it ? (
                <div
                  key={i}
                  role="status"
                  className="sans flex items-center px-2.5 py-[7px] text-[13px] text-ink-soft pointer-coarse:min-h-11"
                >
                  {it.note}
                </div>
              ) : (
                <button
                  key={i}
                  disabled={it.disabled}
                  onClick={() => {
                    it.onClick?.();
                    if (!it.keepOpen) setOpen(false);
                  }}
                  className="sans pointer-coarse:min-h-11"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    width: "100%",
                    padding: "7px 10px",
                    fontSize: 13,
                    background: "transparent",
                    border: 0,
                    borderRadius: 5,
                    textAlign: "left",
                    color: it.danger ? "var(--accent)" : "var(--ink)",
                    cursor: it.disabled ? "not-allowed" : "pointer",
                    opacity: it.disabled ? 0.4 : 1,
                  }}
                  onMouseEnter={(e) => {
                    if (!it.disabled)
                      (e.currentTarget as HTMLButtonElement).style.background =
                        "var(--paper-sunk)";
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLButtonElement).style.background =
                      "transparent";
                  }}
                >
                  <span>{it.label}</span>
                  {it.shortcut && (
                    <span
                      className="mono"
                      style={{
                        fontSize: 10,
                        color: "var(--ink-faint)",
                        letterSpacing: "0.04em",
                      }}
                    >
                      {it.shortcut}
                    </span>
                  )}
                </button>
              ),
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
