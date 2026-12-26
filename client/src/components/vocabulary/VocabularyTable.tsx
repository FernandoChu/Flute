import { useState } from "react";
import { WordStatus } from "shared";
import { apiFetch } from "../../lib/api";
import { useToast } from "../Toast";
import HighlightedSentence from "../common/HighlightedSentence";
import StatusBadge from "./StatusBadge";

interface WordRow {
  id: string;
  term: string;
  translation: string | null;
  status: number;
  notes: string | null;
  contextSentence: string | null;
  contextSentenceTranslation: string | null;
  language: { code: string; name: string };
  createdAt: string;
}

interface VocabularyTableProps {
  words: WordRow[];
  sortBy: string;
  sortDir: string;
  selectedIds: Set<string>;
  onSort: (field: string) => void;
  onToggleSelect: (id: string) => void;
  onToggleSelectAll: () => void;
  onWordUpdated: () => Promise<void>;
  /** These words are about to be replaced by others */
  busy: boolean;
}

const STATUS_OPTIONS = [
  { value: WordStatus.New, label: "New" },
  { value: WordStatus.Learning1, label: "Lv 1" },
  { value: WordStatus.Learning2, label: "Lv 2" },
  { value: WordStatus.Learning3, label: "Lv 3" },
  { value: WordStatus.Learning4, label: "Lv 4" },
  { value: WordStatus.Known, label: "Known" },
  { value: WordStatus.Ignored, label: "Ignored" },
];

function SortIndicator({
  field,
  sortBy,
  sortDir,
}: {
  field: string;
  sortBy: string;
  sortDir: string;
}) {
  if (field !== sortBy)
    return <span className="ml-1 text-ink-faint">{"↕"}</span>;
  return (
    <span className="ml-1 text-ink">{sortDir === "asc" ? "▲" : "▼"}</span>
  );
}

// Below lg, a word takes several lines: the term with its status, then the
// translation, then the notes
const GRID_COLS =
  "grid-cols-[36px_200px_1fr_120px_140px_1fr_120px_80px] max-lg:grid-cols-[24px_minmax(0,1fr)_auto]";
const SORT_BTN =
  "mono tap cursor-pointer border-0 bg-transparent p-0 text-left text-inherit";

export default function VocabularyTable({
  words,
  sortBy,
  sortDir,
  selectedIds,
  onSort,
  onToggleSelect,
  onToggleSelectAll,
  onWordUpdated,
  busy,
}: VocabularyTableProps) {
  const { toast } = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTranslation, setEditTranslation] = useState("");
  const [editNotes, setEditNotes] = useState("");
  const [editContextSentence, setEditContextSentence] = useState("");
  const [editContextTranslation, setEditContextTranslation] = useState("");

  const startEdit = (word: WordRow) => {
    setEditingId(word.id);
    setEditTranslation(word.translation ?? "");
    setEditNotes(word.notes ?? "");
    setEditContextSentence(word.contextSentence ?? "");
    setEditContextTranslation(word.contextSentenceTranslation ?? "");
  };

  /** The words that are being saved, with their new status if that changes */
  const [saving, setSaving] = useState(new Map<string, number | undefined>());

  const updateWord = async (wordId: string, data: { status?: number; [field: string]: unknown }) => {
    if (saving.has(wordId)) return false;
    setSaving((prev) => new Map(prev).set(wordId, data.status));
    try {
      await apiFetch(`/words/${wordId}`, {
        method: "PUT",
        body: JSON.stringify(data),
      });
      await onWordUpdated();
      return true;
    } catch (err) {
      toast((err as Error).message, "error");
      return false;
    } finally {
      setSaving((prev) => {
        const next = new Map(prev);
        next.delete(wordId);
        return next;
      });
    }
  };

  const saveEdit = async (wordId: string) => {
    const saved = await updateWord(wordId, {
      translation: editTranslation.trim() || null,
      notes: editNotes.trim() || null,
      contextSentence: editContextSentence.trim() || null,
      contextSentenceTranslation: editContextTranslation.trim() || null,
    });
    // Another one may have been opened in the meantime
    if (saved) setEditingId((id) => (id === wordId ? null : id));
  };

  const updateStatus = (wordId: string, status: number) =>
    updateWord(wordId, { status });

  const allSelected =
    words.length > 0 && words.every((w) => selectedIds.has(w.id));

  return (
    <div
      aria-busy={busy}
      className={`overflow-hidden rounded-[10px] border border-rule bg-paper-deep transition-opacity ${
        busy ? "opacity-50 delay-200" : ""
      }`}
    >
      <div
        className={`mono grid ${GRID_COLS} max-lg:flex max-lg:flex-wrap items-center gap-3.5 border-b border-rule px-[18px] py-3 text-[10px] uppercase tracking-[0.12em] text-ink-faint`}
      >
        <div>
          <input
            type="checkbox"
            checked={allSelected}
            onChange={onToggleSelectAll}
            className="accent-accent"
          />
        </div>
        <button onClick={() => onSort("term")} className={SORT_BTN}>
          Term <SortIndicator field="term" sortBy={sortBy} sortDir={sortDir} />
        </button>
        <span className="max-lg:hidden">Translation</span>
        <button onClick={() => onSort("status")} className={SORT_BTN}>
          Status{" "}
          <SortIndicator field="status" sortBy={sortBy} sortDir={sortDir} />
        </button>
        <span className="max-lg:hidden">Language</span>
        <span className="max-lg:hidden">Notes</span>
        <button onClick={() => onSort("createdAt")} className={SORT_BTN}>
          Added{" "}
          <SortIndicator field="createdAt" sortBy={sortBy} sortDir={sortDir} />
        </button>
        <span className="max-lg:hidden" />
      </div>

      {words.length === 0 ? (
        <div className="mono px-[18px] py-[60px] text-center text-[12px] uppercase tracking-[0.12em] text-ink-faint">
          No words found.
        </div>
      ) : (
        words.map((word, i) => (
          <div
            key={word.id}
            className={`px-[18px] py-3.5 text-sm ${
              i < words.length - 1 ? "border-b border-rule-soft" : ""
            } ${selectedIds.has(word.id) ? "bg-accent-wash" : "bg-transparent"}`}
          >
            <div
              className={`grid ${GRID_COLS} items-center gap-3.5 max-lg:gap-y-1.5`}
            >
              <div>
                <input
                  type="checkbox"
                  checked={selectedIds.has(word.id)}
                  onChange={() => onToggleSelect(word.id)}
                  className="accent-accent"
                />
              </div>
              <div className="display overflow-hidden text-ellipsis whitespace-nowrap max-lg:whitespace-normal max-lg:break-words text-[17px] font-medium tracking-[-0.005em] text-ink">
                {word.term}
              </div>
              <div
                className={`overflow-hidden text-ellipsis italic text-ink-soft max-lg:col-start-2 max-lg:row-start-2 max-lg:whitespace-normal ${
                  editingId === word.id ? "whitespace-normal" : "whitespace-nowrap"
                }`}
              >
                {editingId === word.id ? (
                  <input
                    type="text"
                    value={editTranslation}
                    onChange={(e) => setEditTranslation(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") saveEdit(word.id);
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    autoFocus
                    className="input px-2.5 py-1.5 text-[13px]"
                  />
                ) : (
                  word.translation || "—"
                )}
              </div>
              <div className="flex items-center gap-2 max-lg:col-start-3 max-lg:row-start-1">
                <span className="max-sm:hidden">
                  <StatusBadge status={word.status} />
                </span>
                <select
                  value={saving.get(word.id) ?? word.status}
                  disabled={saving.has(word.id)}
                  aria-busy={saving.has(word.id)}
                  onChange={(e) => updateStatus(word.id, Number(e.target.value))}
                  className="mono rounded border border-rule bg-transparent px-1 py-[3px] pointer-coarse:min-h-9 text-[10px] text-ink-soft disabled:animate-pulse"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mono text-[11px] text-ink-faint max-lg:hidden">
                {word.language.name}
              </div>
              <div
                className={`overflow-hidden text-ellipsis text-[12px] text-ink-faint max-lg:col-span-2 max-lg:col-start-2 max-lg:whitespace-normal ${
                  word.notes || editingId === word.id ? "" : "max-lg:hidden"
                } ${
                  editingId === word.id ? "whitespace-normal" : "whitespace-nowrap"
                }`}
              >
                {editingId === word.id ? (
                  <textarea
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        saveEdit(word.id);
                      }
                      if (e.key === "Escape") setEditingId(null);
                    }}
                    rows={2}
                    className="input resize-none px-2.5 py-1.5 text-[12px]"
                  />
                ) : (
                  word.notes || ""
                )}
              </div>
              <div className="mono text-[11px] text-ink-faint max-lg:hidden">
                {new Date(word.createdAt).toLocaleDateString()}
              </div>
              <div className="flex justify-end gap-1.5 max-lg:col-start-3 max-lg:row-start-2">
                {editingId === word.id ? (
                  <>
                    <button
                      onClick={() => saveEdit(word.id)}
                      disabled={saving.has(word.id)}
                      className="btn btn-ghost px-2 py-1 text-[11px] text-accent"
                    >
                      {saving.has(word.id) ? "Saving…" : "Save"}
                    </button>
                    <button
                      onClick={() => setEditingId(null)}
                      className="btn btn-ghost px-2 py-1 text-[11px] text-ink-faint"
                    >
                      ×
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => startEdit(word)}
                    className="btn btn-ghost px-2 py-1 text-[11px] text-ink-faint"
                  >
                    Edit
                  </button>
                )}
              </div>
            </div>
            {editingId === word.id ? (
              <div className="mt-2 flex flex-col gap-1.5 pl-[50px] pr-[100px] max-lg:pl-[38px] max-lg:pr-0">
                <textarea
                  value={editContextSentence}
                  onChange={(e) => setEditContextSentence(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      saveEdit(word.id);
                    }
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  placeholder="Context sentence"
                  rows={2}
                  className="input resize-y px-2.5 py-1.5 text-[13px]"
                />
                <textarea
                  value={editContextTranslation}
                  onChange={(e) => setEditContextTranslation(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      saveEdit(word.id);
                    }
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  placeholder="Context translation"
                  rows={2}
                  className="input resize-y px-2.5 py-1.5 text-[13px] italic"
                />
              </div>
            ) : (
              word.contextSentence && (
                <div className="mt-2 pl-[50px] pr-[100px] max-lg:pl-[38px] max-lg:pr-0 font-body leading-[1.5]">
                  <p className="text-[14px] text-ink-soft">
                    <HighlightedSentence
                      sentence={word.contextSentence}
                      term={word.term}
                      underlineClassName="border-b"
                    />
                  </p>
                  {word.contextSentenceTranslation && (
                    <p className="mt-0.5 text-[13px] italic text-ink-faint">
                      {word.contextSentenceTranslation}
                    </p>
                  )}
                </div>
              )
            )}
          </div>
        ))
      )}
    </div>
  );
}
