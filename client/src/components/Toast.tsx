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
      className="sans pointer-events-auto flex max-w-[380px] cursor-pointer items-center justify-between gap-3 rounded-lg border border-rule bg-paper-deep px-3.5 py-2.5 text-[13px] shadow-[var(--shadow-lg)] [animation:fadeIn_0.2s_ease-out]"
      onClick={() => onDismiss(item.id)}
      style={{ color }}
    >
      {item.message}
      {item.action && (
        // The toast closes itself, as this is a click on it too
        <button
          onClick={item.action.onClick}
          className="-my-1.5 -mr-2 min-h-9 shrink-0 cursor-pointer rounded border-0 bg-transparent px-2.5 font-semibold text-inherit underline underline-offset-2"
        >
          {item.action.label}
        </button>
      )}
    </div>
  );
}
