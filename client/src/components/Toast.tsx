import { useState, useEffect, useCallback, createContext, useContext, type ReactNode } from "react";

interface ToastItem {
  id: number;
  message: string;
  type: "success" | "error" | "info";
  action?: ToastAction;
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastContextValue {
  toast: (
    message: string,
    type?: ToastItem["type"],
    action?: ToastAction,
  ) => void;
}

const ToastContext = createContext<ToastContextValue>({ toast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

let nextId = 0;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, type: ToastItem["type"] = "info", action?: ToastAction) => {
    const id = nextId++;
    setToasts((prev) => [
      // Only the last thing that happened can be undone from here
      ...(action ? prev.filter((t) => !t.action) : prev),
      { id, message, type, action },
    ]);
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="toasts fixed right-4 max-sm:left-4 z-[100] flex flex-col gap-2 pointer-events-none"
        role="status">
        {toasts.map((t) => (
          <ToastNotification key={t.id} item={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastNotification({
  item,
  onDismiss,
}: {
  item: ToastItem;
  onDismiss: (id: number) => void;
}) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(item.id), item.action ? 8000 : 4000);
    return () => clearTimeout(timer);
  }, [item.id, item.action, onDismiss]);

  const color = {
    success: "var(--success)",
    error: "var(--accent)",
    info: "var(--ink)",
  }[item.type];

  return (
    <div
      className="sans pointer-events-auto flex max-w-[380px] items-center gap-1 rounded-lg border border-rule bg-paper-deep py-1 pl-3.5 pr-1 text-[13px] shadow-[var(--shadow-lg)] [animation:fadeIn_0.2s_ease-out]"
      style={{ color }}
    >
      <span className="min-w-0 flex-1 py-1.5 pr-2 [overflow-wrap:anywhere]">
        {item.message}
      </span>
      {item.action && (
        <button
          onClick={() => {
            item.action!.onClick();
            onDismiss(item.id);
          }}
          className="min-h-9 shrink-0 cursor-pointer rounded border-0 bg-transparent px-2.5 font-semibold text-inherit underline underline-offset-2 pointer-coarse:min-h-11"
        >
          {item.action.label}
        </button>
      )}
      <button
        onClick={() => onDismiss(item.id)}
        aria-label="Close message"
        className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent text-[18px] leading-none text-ink-faint hover:text-ink pointer-coarse:h-11 pointer-coarse:w-11"
      >
        ×
      </button>
    </div>
  );
}
