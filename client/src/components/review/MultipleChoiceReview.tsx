import { useState, useEffect, useRef } from "react";
import { apiFetch } from "../../lib/api";
import HighlightedSentence from "../common/HighlightedSentence";
import PronounceButton from "./PronounceButton";

interface ReviewItem {
  wordId: string;
  word: {
    id: string;
    term: string;
    translation: string | null;
    contextSentence: string | null;
    language: { code: string; name: string };
  };
}

interface MultipleChoiceReviewProps {
  item: ReviewItem;
  /** Whether the answer is being saved, or taken back */
  saving: boolean;
  onRate: (rating: number) => Promise<boolean>;
}

interface Distractor {
  id: string;
  translation: string | null;
}

export default function MultipleChoiceReview({
  item,
  saving,
  onRate,
}: MultipleChoiceReviewProps) {
  const [choices, setChoices] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [correct, setCorrect] = useState(false);

  const timerRef = useRef<number | undefined>(undefined);

  const correctAnswer = item.word.translation || "?";

  useEffect(() => {
    let cancelled = false;
    setSelected(null);
    setCorrect(false);
    // Don't show the previous card's choices while loading
    setChoices([]);

    const show = (distractors: string[]) => {
      if (cancelled) return;
      const all = [...distractors];
      all.splice(Math.floor(Math.random() * (all.length + 1)), 0, correctAnswer);
      setChoices(all);
    };
    apiFetch<{ data: Distractor[] }>(
      `/reviews/distractors?wordId=${item.word.id}&count=3`,
    ).then(
      (res) => show(res.data.map((d) => d.translation ?? "").filter(Boolean)),
      () => show([]),
    );

    return () => {
      cancelled = true;
      // Undoing a rating can replace a card that was just answered
      clearTimeout(timerRef.current);
    };
  }, [item.word.id, correctAnswer]);

  const handleSelect = (choice: string) => {
    if (selected) return;
    const isCorrect = choice === correctAnswer;
    setSelected(choice);
    setCorrect(isCorrect);

    timerRef.current = window.setTimeout(async () => {
      const saved = await onRate(isCorrect ? 3 : 1);
      if (!saved) setSelected(null); // let the user try again
    }, 800);
  };

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const choice = choices[Number(e.key) - 1];
      if (choice) handleSelect(choice);
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  });

  const hasSentence = !!item.word.contextSentence;
  const pronounceButton = (
    <PronounceButton
      key={item.word.id}
      term={item.word.term}
      langCode={item.word.language.code}
    />
  );

  return (
    <div>
      <div
        style={{
          background: "var(--paper-deep)",
          border: "1px solid var(--rule)",
          borderRadius: 14,
          padding: "48px clamp(20px, 6vw, 48px)",
          textAlign: "center",
          marginBottom: 24,
          boxShadow: "var(--shadow-md)",
          position: "relative",
        }}
      >
        <div
          className="mono"
          style={{
            fontSize: 10,
            color: "var(--ink-faint)",
            letterSpacing: "0.1em",
            textTransform: "uppercase",
            marginBottom: 20,
          }}
        >
          {item.word.language.name}
        </div>
        {hasSentence ? (
          <p
            style={{
              fontFamily: "var(--font-body)",
              fontSize: 22,
              lineHeight: 1.5,
              color: "var(--ink)",
              margin: 0,
              maxWidth: 600,
              marginLeft: "auto",
              marginRight: "auto",
            }}
          >
            <HighlightedSentence
              sentence={item.word.contextSentence!}
              term={item.word.term}
            />
            <span className="ml-2 mt-1 inline-block align-middle">
              {pronounceButton}
            </span>
          </p>
        ) : (
          <div className="term-row">
            <div
              className="display col-start-2"
              style={{
                fontSize: "clamp(36px, 10vw, 56px)",
                fontWeight: 500,
                color: "var(--ink)",
                letterSpacing: "-0.02em",
              }}
            >
              {item.word.term}
            </div>
            {pronounceButton}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gap: 10 }}>
        {choices.length === 0 && (
          <p className="mono m-0 py-4 text-center text-[12px] tracking-[0.06em] text-ink-faint">
            Loading choices…
          </p>
        )}
        {choices.map((choice, i) => {
          const isCorrect = choice === correctAnswer;
          const isSelected = selected === choice;
          let borderColor = "var(--rule)";
          let background = "var(--paper-deep)";
          let color = "var(--ink)";

          if (selected) {
            if (isCorrect) {
              borderColor = "oklch(0.55 0.12 150)";
              background = "oklch(0.94 0.06 150)";
              color = "oklch(0.3 0.1 150)";
            } else if (isSelected) {
              borderColor = "var(--accent)";
              background = "var(--accent-wash)";
              color = "var(--accent)";
            } else {
              color = "var(--ink-faint)";
            }
          }

          return (
            <button
              key={i}
              onClick={() => handleSelect(choice)}
              disabled={!!selected}
              className="sans"
              style={{
                width: "100%",
                padding: "14px 18px",
                fontSize: 15,
                borderRadius: 8,
                border: `1px solid ${borderColor}`,
                background,
                color,
                textAlign: "left",
                cursor: selected ? "default" : "pointer",
                display: "flex",
                alignItems: "center",
                gap: 12,
                transition: "all 120ms ease",
              }}
            >
              <span className="kbd pointer-coarse:hidden!">{i + 1}</span>
              {choice}
            </button>
          );
        })}
      </div>

      {selected && (
        <p
          className="mono"
          style={{
            textAlign: "center",
            marginTop: 16,
            fontSize: 12,
            letterSpacing: "0.06em",
            color: correct ? "var(--success)" : "var(--accent)",
          }}
        >
          {correct
            ? "Correct."
            : `The answer is "${correctAnswer}"`}
          {saving && <span className="text-ink-faint"> Saving…</span>}
        </p>
      )}
    </div>
  );
}
