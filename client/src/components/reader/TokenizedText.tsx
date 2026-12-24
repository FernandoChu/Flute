import { memo, useMemo, useRef, useEffect, useLayoutEffect } from "react";
import { tokenize, normalizeWord } from "shared";
import type { Word } from "shared";
import WordToken from "./WordToken";

interface TokenizedTextProps {
  text: string;
  getWord: (term: string) => Word | undefined;
  wordVersion: number;
  onWordClick: (term: string, element: HTMLElement) => void;
  persistedTranslations?: Map<number, string>;
  onRemoveTranslation?: (tokenIdx: number) => void;
  phraseGroups?: Map<number, number[]>;
  tokenOffset?: number;
  hideTranslations?: boolean;
}

/**
 * Give phrases their own lines if they, or their translations, don't fit on one.
 * Move the other translations away from the edges of the text.
 */
function layoutTranslations(container: HTMLElement) {
  const slots = [...container.querySelectorAll<HTMLElement>(".word-slot")];
  const annotationOf = (slot: HTMLElement) =>
    slot.querySelector<HTMLElement>(".word-slot-annotation");
  for (const slot of slots) {
    slot.classList.remove("word-slot-block");
    annotationOf(slot)?.style.removeProperty("--shift");
  }

  const { left, right, width } = container.getBoundingClientRect();
  const blocks = slots.filter((slot) => {
    const style = getComputedStyle(slot);
    const lineHeight = parseFloat(style.lineHeight) || 24;
    const paddingTop = parseFloat(style.paddingTop);
    return (
      slot.clientHeight > paddingTop + lineHeight * 1.5 ||
      (annotationOf(slot)?.offsetWidth ?? 0) > width
    );
  });
  for (const slot of blocks) slot.classList.add("word-slot-block");

  const shifts = slots.flatMap((slot) => {
    const annotation = annotationOf(slot);
    if (!annotation || slot.classList.contains("word-slot-block")) return [];
    const rect = annotation.getBoundingClientRect();
    const shift = Math.max(left - rect.left, Math.min(0, right - rect.right));
    return shift ? [{ annotation, shift }] : [];
  });
  for (const { annotation, shift } of shifts)
    annotation.style.setProperty("--shift", `${shift}px`);
}

function TokenizedTextInner({
  text,
  getWord,
  wordVersion: _wordVersion,
  onWordClick,
  persistedTranslations,
  onRemoveTranslation,
  phraseGroups,
  tokenOffset = 0,
  hideTranslations = false,
}: TokenizedTextProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const tokens = useMemo(() => tokenize(text), [text]);

  // Build a lookup: globalIdx → anchorIdx if this token is inside a phrase range
  const phraseMap = useMemo(() => {
    if (!phraseGroups || phraseGroups.size === 0) return null;
    const map = new Map<number, number>(); // tokenIdx → anchorIdx
    for (const [anchorIdx, wordIndices] of phraseGroups) {
      if (wordIndices.length === 0) continue;
      const minIdx = Math.min(...wordIndices);
      const maxIdx = Math.max(...wordIndices);
      // Include all tokens in the range (words, spaces, punctuation)
      for (let idx = minIdx; idx <= maxIdx; idx++) {
        map.set(idx, anchorIdx);
      }
    }
    return map;
  }, [phraseGroups]);

  // Render tokens, grouping phrase ranges into wrapper spans
  const elements: React.ReactNode[] = [];
  let i = 0;
  while (i < tokens.length) {
    const globalIdx = tokenOffset + i;
    const anchorIdx = phraseMap?.get(globalIdx);

    // Not part of a phrase — render normally
    if (anchorIdx == null) {
      const token = tokens[i];
      if (!token.isWord) {
        elements.push(
          <span key={globalIdx} data-token-idx={globalIdx}>
            {token.text}
          </span>,
        );
      } else {
        const normalized = normalizeWord(token.text);
        const word = getWord(normalized);
        const translation = persistedTranslations?.get(globalIdx);
        if (translation) {
          elements.push(
            <span key={globalIdx} className={`word-slot border-b-2 ${hideTranslations ? "border-transparent" : "border-accent"}`}>
              <span
                className={`word-slot-annotation hover:opacity-70 ${hideTranslations ? "pointer-events-none opacity-0" : ""}`}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => onRemoveTranslation?.(globalIdx)}
              >
                {translation}
              </span>
              <WordToken
                tokenIdx={globalIdx}
                text={token.text}
                status={word?.status}
                onClick={(e) =>
                  onWordClick(token.text, e.currentTarget as HTMLElement)
                }
              />
            </span>,
          );
        } else {
          elements.push(
            <WordToken
              key={globalIdx}
              tokenIdx={globalIdx}
              text={token.text}
              status={word?.status}
              onClick={(e) =>
                onWordClick(token.text, e.currentTarget as HTMLElement)
              }
            />,
          );
        }
      }
      i++;
      continue;
    }

    // Start of a phrase group — collect all tokens in the range
    const wordIndices = phraseGroups!.get(anchorIdx)!;
    const maxIdx = Math.max(...wordIndices);
    const translation = persistedTranslations?.get(anchorIdx);

    const phraseChildren: React.ReactNode[] = [];
    while (i < tokens.length && tokenOffset + i <= maxIdx) {
      const gIdx = tokenOffset + i;
      const token = tokens[i];
      if (!token.isWord) {
        phraseChildren.push(
          <span key={gIdx} data-token-idx={gIdx}>
            {token.text.replace(/\n/g, " ")}
          </span>,
        );
      } else {
        const normalized = normalizeWord(token.text);
        const word = getWord(normalized);
        phraseChildren.push(
          <WordToken
            key={gIdx}
            tokenIdx={gIdx}
            text={token.text}
            status={word?.status}
            inPhrase
            onClick={(e) =>
              onWordClick(token.text, e.currentTarget as HTMLElement)
            }
          />,
        );
      }
      i++;
    }

    elements.push(
      <span
        key={`phrase-${anchorIdx}`}
        className={`word-slot border-b-2 ${hideTranslations ? "border-transparent" : "border-accent"}`}
      >
        {translation && (
          <span
            className={`word-slot-annotation hover:opacity-70 ${hideTranslations ? "pointer-events-none opacity-0" : ""}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => onRemoveTranslation?.(anchorIdx)}
          >
            {translation}
          </span>
        )}
        {phraseChildren}
      </span>,
    );
  }

  useLayoutEffect(() => {
    if (containerRef.current) layoutTranslations(containerRef.current);
  });
  useEffect(() => {
    const onResize = () => {
      if (containerRef.current) layoutTranslations(containerRef.current);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <div ref={containerRef} className="whitespace-pre-wrap">
      {elements}
    </div>
  );
}

export default memo(TokenizedTextInner);
