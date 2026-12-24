import { useMemo, useState, useCallback, useEffect, useRef } from "react";
import { tokenize } from "shared";
import { useReaderSettings } from "./useReaderSettings";

export interface PageData {
  text: string;
  tokenOffset: number;
  firstParagraph: number;
}

function paginate(fullText: string, perPage: number): PageData[] {
  const paragraphs = fullText.split("\n");

  // Group paragraphs into pages. Empty paragraphs don't count towards the
  // page size but stay in the text.
  const pages: PageData[] = [];
  let nonEmptyCount = 0;
  let firstParagraph = 0;
  let tokenOffset = 0;

  for (let i = 0; i < paragraphs.length; i++) {
    if (paragraphs[i].trim()) nonEmptyCount++;
    if (nonEmptyCount >= perPage || i === paragraphs.length - 1) {
      const text = paragraphs.slice(firstParagraph, i + 1).join("\n");
      pages.push({ text, tokenOffset, firstParagraph });
      // Keeps token indices unique across pages
      tokenOffset += tokenize(text).length;
      firstParagraph = i + 1;
      nonEmptyCount = 0;
    }
  }

  return pages;
}

export function useReaderPagination(fullText: string, initialPage?: number) {
  const [currentPage, setCurrentPage] = useState(initialPage ?? 0);
  const { paragraphsPerPage: perPage } = useReaderSettings().settings;
  const [pagedBy, setPagedBy] = useState(perPage);

  // Apply initialPage once it's known (it arrives async from a query). We only
  // honor the *first* defined value so that user navigation isn't overwritten.
  const appliedInitialRef = useRef(false);
  useEffect(() => {
    if (appliedInitialRef.current) return;
    if (initialPage === undefined) return;
    appliedInitialRef.current = true;
    if (initialPage > 0) setCurrentPage(initialPage);
  }, [initialPage]);

  const pages = useMemo(() => paginate(fullText, perPage), [fullText, perPage]);
  const totalPages = pages.length;

  let safePage = currentPage;
  if (pagedBy !== perPage) {
    // The page size changed. Stay at the paragraph that was at the top.
    const top = paginate(fullText, pagedBy)[currentPage]?.firstParagraph ?? 0;
    const after = pages.findIndex((p) => p.firstParagraph > top);
    safePage = after === -1 ? totalPages - 1 : after - 1;
    setPagedBy(perPage);
  }
  // Clamp current page
  safePage = Math.min(safePage, totalPages - 1);
  if (safePage !== currentPage) setCurrentPage(safePage);

  const page = pages[safePage] ?? pages[0];

  const goNext = useCallback(() => {
    setCurrentPage((p) => Math.min(p + 1, totalPages - 1));
  }, [totalPages]);

  const goPrev = useCallback(() => {
    setCurrentPage((p) => Math.max(p - 1, 0));
  }, []);

  const goToPage = useCallback((n: number) => {
    setCurrentPage(Math.max(0, Math.min(n, totalPages - 1)));
  }, [totalPages]);

  return {
    page,
    currentPage: safePage,
    totalPages,
    goNext,
    goPrev,
    goToPage,
    perPage,
  };
}
