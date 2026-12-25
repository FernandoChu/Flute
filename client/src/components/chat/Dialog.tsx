import type { ReactNode } from "react";
import ModalOverlay from "../ModalOverlay";

export const labelClass =
  "mono mb-1.5 block text-[10px] uppercase tracking-[0.1em] text-ink-faint";

/** Looks like the dialogs of the library */
export default function Dialog({
  eyebrow,
  title,
  onClose,
  onSubmit,
  children,
}: {
  eyebrow: string;
  title: string;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <ModalOverlay onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        className="w-full max-w-[560px] rounded-[10px] border border-rule bg-paper p-[clamp(20px,5vw,28px)] shadow-[var(--shadow-lg)]"
      >
        <div className="mono mb-1.5 text-[10px] uppercase tracking-[0.14em] text-ink-faint">
          {eyebrow}
        </div>
        <h2 className="display m-0 mb-5 text-[28px] font-medium tracking-[-0.02em]! text-ink">
          {title}
        </h2>
        {children}
      </form>
    </ModalOverlay>
  );
}
