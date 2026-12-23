import { useMemo } from "react";

interface HighlightedSentenceProps {
  sentence: string;
  term: string;
  underlineClassName?: string;
}

export default function HighlightedSentence({
  sentence,
  term,
  underlineClassName = "border-b-2",
}: HighlightedSentenceProps) {
  const parts = useMemo(() => {
    const regex = new RegExp(
      `(${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
      "gi",
    );
    return sentence.split(regex);
  }, [sentence, term]);

  return (
    <span>
      {parts.map((part, i) =>
        part.toLowerCase() === term.toLowerCase() ? (
          <span key={i} className={`${underlineClassName} border-accent text-ink`}>
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </span>
  );
}
