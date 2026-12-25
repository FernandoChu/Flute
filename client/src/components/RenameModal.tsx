import { useEffect, useState } from "react";
import ModalOverlay from "./ModalOverlay";

export default function RenameModal({
  kind,
  current,
  pending,
  onCancel,
  onSave,
}: {
  kind: "collection" | "chat";
  current: string;
  pending: boolean;
  onCancel: () => void;
  onSave: (next: string) => void;
}) {
  const [value, setValue] = useState(current);

  const trimmed = value.trim();
  const canSave = trimmed.length > 0 && trimmed !== current && !pending;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    onSave(trimmed);
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [onCancel]);

  return (
    <ModalOverlay onClose={onCancel}>
      <form
        onSubmit={submit}
        style={{
          background: "var(--paper)",
          border: "1px solid var(--rule)",
          borderRadius: 10,
          boxShadow: "var(--shadow-lg)",
          padding: "clamp(20px, 5vw, 28px)",
          width: "100%",
          maxWidth: 460,
        }}
      >
        <div
          className="mono"
          style={{
            fontSize: 10,
            letterSpacing: "0.14em",
            color: "var(--ink-faint)",
            textTransform: "uppercase",
            marginBottom: 6,
          }}
        >
          Rename {kind}
        </div>
        <h2
          className="display"
          style={{
            margin: 0,
            marginBottom: 20,
            fontSize: 24,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            color: "var(--ink)",
          }}
        >
          {current}
        </h2>

        <label
          className="mono"
          style={{
            display: "block",
            fontSize: 10,
            letterSpacing: "0.1em",
            color: "var(--ink-faint)",
            textTransform: "uppercase",
            marginBottom: 6,
          }}
        >
          Title
        </label>
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="input"
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
        />

        <div
          style={{
            display: "flex",
            gap: 8,
            justifyContent: "flex-end",
            marginTop: 18,
          }}
        >
          <button type="button" onClick={onCancel} className="btn sans">
            Cancel
          </button>
          <button
            type="submit"
            disabled={!canSave}
            className="btn btn-primary sans"
          >
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </ModalOverlay>
  );
}
