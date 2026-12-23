import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch, apiUpload } from "../lib/api";

type Mode = "paste" | "upload";

const labelStyle: React.CSSProperties = {
  display: "block",
  fontFamily: "var(--font-mono)",
  fontSize: 10,
  letterSpacing: "0.1em",
  color: "var(--ink-faint)",
  textTransform: "uppercase",
  marginBottom: 6,
};

export default function CreateLessonModal({
  collectionId,
  onClose,
}: {
  collectionId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<Mode>("paste");
  const [title, setTitle] = useState("");
  const [textContent, setTextContent] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [error, setError] = useState("");

  // Set once the lesson exists, so that trying again after a failed audio
  // upload doesn't create it a second time.
  const createdLessonIdRef = useRef<string | null>(null);

  const create = useMutation({
    mutationFn: async () => {
      if (!createdLessonIdRef.current) {
        const path = `/collections/${collectionId}/lessons`;
        if (mode === "paste") {
          const res = await apiFetch<{ data: { id: string } }>(path, {
            method: "POST",
            body: JSON.stringify({ title, textContent }),
          });
          createdLessonIdRef.current = res.data.id;
        } else {
          if (!file) throw new Error("No file selected");
          const res = await apiUpload<{ data: { id: string }[] }>(
            `${path}/upload`,
            "file",
            file,
          );
          createdLessonIdRef.current = res.data[0].id;
        }
        queryClient.invalidateQueries({ queryKey: ["lessons", collectionId] });
        queryClient.invalidateQueries({ queryKey: ["collections"] });
      }

      if (audioFile) {
        const id = createdLessonIdRef.current;
        try {
          await apiUpload(`/lessons/${id}/audio`, "audio", audioFile);
        } catch (err) {
          throw new Error(
            `The lesson was added, but its audio wasn't: ${(err as Error).message}`,
          );
        }
        queryClient.invalidateQueries({ queryKey: ["lessons", collectionId] });
      }
    },
    onSuccess: onClose,
    onError: (err: Error) => setError(err.message),
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    create.mutate();
  };

  const isPending = create.isPending;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "oklch(0 0 0 / 0.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100,
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: "var(--paper)",
          border: "1px solid var(--rule)",
          borderRadius: 10,
          boxShadow: "var(--shadow-lg)",
          padding: 28,
          width: "100%",
          maxWidth: 560,
          margin: "0 16px",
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
          Add lesson
        </div>
        <h2
          className="display"
          style={{
            margin: 0,
            marginBottom: 20,
            fontSize: 28,
            fontWeight: 500,
            letterSpacing: "-0.02em",
            color: "var(--ink)",
          }}
        >
          A new chapter.
        </h2>

        <div style={{ display: "flex", gap: 8, marginBottom: 18 }}>
          {(
            [
              { key: "paste", label: "Paste text" },
              { key: "upload", label: "Upload file" },
            ] as const
          ).map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMode(m.key)}
              className="sans"
              style={{
                padding: "8px 14px",
                fontSize: 12,
                background: mode === m.key ? "var(--ink)" : "transparent",
                color: mode === m.key ? "var(--paper)" : "var(--ink-soft)",
                border:
                  "1px solid " +
                  (mode === m.key ? "var(--ink)" : "var(--rule)"),
                borderRadius: 999,
                cursor: "pointer",
                fontWeight: mode === m.key ? 500 : 400,
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit}>
          {mode === "paste" ? (
            <>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="input"
                  required
                  autoFocus
                />
              </div>
              <div style={{ marginBottom: 14 }}>
                <label style={labelStyle}>Text content</label>
                <textarea
                  value={textContent}
                  onChange={(e) => setTextContent(e.target.value)}
                  rows={10}
                  className="input"
                  style={{ resize: "vertical", lineHeight: 1.5 }}
                  required
                />
              </div>
            </>
          ) : (
            <div style={{ marginBottom: 14 }}>
              <label style={labelStyle}>File (.txt, .epub, .srt)</label>
              <input
                type="file"
                accept=".txt,.epub,.srt"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="sans"
                style={{
                  width: "100%",
                  fontSize: 12,
                  color: "var(--ink-soft)",
                }}
                required
              />
              {file && (
                <p
                  style={{
                    fontSize: 12,
                    color: "var(--ink-soft)",
                    marginTop: 4,
                  }}
                >
                  {file.name} ({(file.size / 1024).toFixed(1)} KB)
                </p>
              )}
            </div>
          )}

          <div style={{ marginBottom: 18 }}>
            <label style={labelStyle}>Audio (optional)</label>
            <input
              type="file"
              accept=".mp3,.wav,.ogg,.m4a"
              onChange={(e) => setAudioFile(e.target.files?.[0] ?? null)}
              className="sans"
              style={{
                width: "100%",
                fontSize: 12,
                color: "var(--ink-soft)",
              }}
            />
            {audioFile && (
              <p
                style={{
                  fontSize: 12,
                  color: "var(--ink-soft)",
                  marginTop: 4,
                }}
              >
                {audioFile.name} (
                {(audioFile.size / (1024 * 1024)).toFixed(1)} MB)
              </p>
            )}
          </div>

          {error && (
            <p
              className="mono"
              style={{
                fontSize: 11,
                color: "var(--accent)",
                letterSpacing: "0.04em",
                marginBottom: 12,
              }}
            >
              {error}
            </p>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: 8,
            }}
          >
            <button type="button" onClick={onClose} className="btn sans">
              Cancel
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="btn btn-primary sans"
            >
              {isPending
                ? mode === "upload"
                  ? "Uploading…"
                  : "Creating…"
                : mode === "upload"
                  ? "Upload"
                  : "Create"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
