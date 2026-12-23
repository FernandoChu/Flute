import { useMemo } from "react";
import { splitByTerm } from "shared";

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
  const parts = useMemo(() => splitByTerm(sentence, term), [sentence, term]);

  return (
    <span>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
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
