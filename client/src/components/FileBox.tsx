import { useEffect, useId, useRef, useState, type DragEvent } from "react";

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const hasFiles = (e: { dataTransfer: DataTransfer | null }) =>
  !!e.dataTransfer?.types.includes("Files");

/** A box to choose a file, or to drop it in */
export default function FileBox({
  label,
  types,
  hint,
  file,
  onChange,
}: {
  label: string;
  /** Extensions, such as ".txt" */
  types: readonly string[];
  hint: string;
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState("");

  // A file that is dropped next to the box would replace Flute in this tab
  useEffect(() => {
    const ignore = (e: globalThis.DragEvent) => {
      if (e.defaultPrevented || !hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "none";
    };
    window.addEventListener("dragover", ignore);
    window.addEventListener("drop", ignore);
    return () => {
      window.removeEventListener("dragover", ignore);
      window.removeEventListener("drop", ignore);
    };
  }, []);

  const choose = (files: FileList | null) => {
    if (!files?.length) return;
    const chosen = files[0];
    if (files.length > 1) return setError("Choose one file at a time.");
    if (!types.some((type) => chosen.name.toLowerCase().endsWith(type)))
      return setError(`This type of file can't be used. Choose ${types.join(", ")}.`);
    setError("");
    onChange(chosen);
  };

  const handleDrop = (e: DragEvent) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    setOver(false);
    choose(e.dataTransfer.files);
  };

  return (
    <div>
      <div
        className="mono mb-1.5 text-[10px] uppercase tracking-[0.1em] text-ink-faint"
        id={`${id}-label`}
      >
        {label}
      </div>
      <div
        onDragOver={(e) => {
          if (!hasFiles(e)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
          setOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={handleDrop}
        className={`relative flex rounded-lg border border-dashed has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent ${
          over ? "border-ink bg-paper-deep" : "border-ink-ghost bg-paper-sunk"
        }`}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept={types.join(",")}
          aria-labelledby={`${id}-label`}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            choose(e.target.files);
            // So that the same file can be chosen again
            e.target.value = "";
          }}
          className="sr-only"
        />
        {/* The whole box opens the list of files */}
        <label
          htmlFor={id}
          className={`sans flex min-w-0 flex-1 cursor-pointer items-center gap-3 p-4 text-[13px] text-ink-soft ${
            file ? "" : "flex-col justify-center text-center"
          }`}
        >
          {file ? (
            <span className="min-w-0 flex-1" id={`${id}-hint`} role="status">
              <span className="block truncate font-medium text-ink">{file.name}</span>
              <span className="text-[12px]">{formatSize(file.size)}</span>
            </span>
          ) : (
            <span id={`${id}-hint`}>
              <span className="pointer-coarse:hidden">
                {over ? "Drop it here" : "Drop a file here, or"}
              </span>
              <span className="mt-0.5 hidden text-[12px] pointer-coarse:block">{hint}</span>
            </span>
          )}
          <span className="btn shrink-0">{file ? "Change" : "Choose file"}</span>
          {!file && <span className="text-[12px] pointer-coarse:hidden">{hint}</span>}
        </label>
        {file && (
          <button
            type="button"
            onClick={() => {
              onChange(null);
              setError("");
              inputRef.current?.focus();
            }}
            aria-label={`Remove ${file.name}`}
            className="mr-2 flex h-11 w-10 shrink-0 cursor-pointer items-center justify-center self-center border-0 bg-transparent text-[18px] leading-none text-ink-faint hover:text-ink"
          >
            ×
          </button>
        )}
      </div>
      {error && (
        <p className="sans m-0 mt-1.5 text-[12px] text-accent" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
