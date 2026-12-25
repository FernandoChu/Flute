import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CHAT_LIMITS, type Chat } from "shared";
import { apiFetch } from "../../lib/api";
import Dialog, { labelClass } from "./Dialog";

const NEW = "new";
const PARTS = [
  { onlyReplies: false, label: "The conversation" },
  { onlyReplies: true, label: "Only what Claude wrote" },
];

/** Keeps a chat as a lesson, to read it again */
export default function SaveLessonDialog({
  chat,
  onClose,
  onSaved,
}: {
  chat: Chat;
  onClose: () => void;
  onSaved: (lesson: { id: string }) => void;
}) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(chat.title);
  const [onlyReplies, setOnlyReplies] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);

  const { data: collections } = useQuery({
    queryKey: ["collections"],
    queryFn: () =>
      apiFetch<{ data: { id: string; title: string; sourceLanguage: { id: number } }[] }>(
        "/collections",
      ),
  });
  const fitting = collections?.data.filter((c) => c.sourceLanguage.id === chat.language.id) ?? [];
  const collectionId = chosen ?? fitting[0]?.id ?? NEW;

  const save = useMutation({
    mutationFn: async () => {
      let id = collectionId;
      if (id === NEW) {
        const { data } = await apiFetch<{ data: { id: string } }>("/collections", {
          method: "POST",
          body: JSON.stringify({
            title: "Chats",
            sourceLanguageId: chat.language.id,
            targetLanguageId: chat.nativeLanguage.id,
          }),
        });
        id = data.id;
        // If saving the lesson fails, the next try shouldn't add another one
        setChosen(id);
        await queryClient.invalidateQueries({ queryKey: ["collections"] });
      }
      return apiFetch<{ data: { id: string } }>(`/chats/${chat.id}/lesson`, {
        method: "POST",
        body: JSON.stringify({ collectionId: id, title, onlyReplies }),
      });
    },
    onSuccess: ({ data }) => {
      queryClient.invalidateQueries({ queryKey: ["collections"] });
      queryClient.invalidateQueries({ queryKey: ["lessons"] });
      onSaved(data);
    },
  });

  return (
    <Dialog
      eyebrow="Save as chapter"
      title="Read it again."
      onClose={onClose}
      onSubmit={() => title.trim() && save.mutate()}
    >
      <div className="mb-[18px] flex flex-wrap gap-2">
        {PARTS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setOnlyReplies(p.onlyReplies)}
            aria-pressed={p.onlyReplies === onlyReplies}
            className={`sans cursor-pointer rounded-full border px-3.5 py-2 text-[12px] ${
              p.onlyReplies === onlyReplies
                ? "border-ink bg-ink font-medium text-paper"
                : "border-rule bg-transparent text-ink-soft"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="mb-3.5">
        <label className={labelClass} htmlFor="lesson-title">
          Title
        </label>
        <input
          id="lesson-title"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={CHAT_LIMITS.title}
          className="input"
          required
        />
      </div>
      <label className={labelClass} htmlFor="lesson-collection">
        Collection
      </label>
      <select
        id="lesson-collection"
        value={collectionId}
        onChange={(e) => setChosen(e.target.value)}
        className="input"
      >
        {fitting.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
        <option value={NEW}>New collection “Chats”</option>
      </select>
      {!onlyReplies && (
        <p className="sans m-0 mt-3 text-[12px] text-ink-faint">
          Your own messages are saved with their corrections.
        </p>
      )}
      {save.isError && (
        <p className="mono mb-0 mt-3 text-[11px] text-accent">{save.error.message}</p>
      )}
      <div className="mt-[18px] flex justify-end gap-2">
        <button type="button" onClick={onClose} className="btn">
          Cancel
        </button>
        <button
          type="submit"
          disabled={!title.trim() || !collections || save.isPending}
          className="btn btn-primary"
        >
          {save.isPending ? "Saving…" : "Save"}
        </button>
      </div>
    </Dialog>
  );
}
