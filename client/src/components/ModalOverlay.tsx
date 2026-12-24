import type { ReactNode } from "react";
import { createPortal } from "react-dom";

/** Dims the page behind a dialog. Clicking next to the dialog closes it. */
export default function ModalOverlay({
  onClose,
  children,
}: {
  onClose: () => void;
  children: ReactNode;
}) {
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex overflow-y-auto bg-[oklch(0_0_0_/_0.4)] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {/* With auto margins, a dialog that's too tall can be scrolled */}
      <div className="m-auto flex w-full justify-center">{children}</div>
    </div>,
    document.body,
  );
}
