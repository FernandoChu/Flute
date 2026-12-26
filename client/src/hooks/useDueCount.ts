import { useEffect } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiFetch } from "../lib/api";
import { useReviewFilters, type ReviewFilters } from "./useReviewFilters";

/** Of all counts, whatever their filters are */
export const DUE_COUNT_KEY = ["review-count"];

/**
 * The number of cards to review now. It's 0 while that isn't known. Unless other
 * filters are given, it's what the review page would start with.
 */
export function useDueCount(filters?: ReviewFilters): number {
  const [location] = useLocation();
  const saved = useReviewFilters();
  const { languageId, wordStatus } = filters ?? saved;
  const { data, refetch } = useQuery({
    queryKey: [...DUE_COUNT_KEY, languageId, wordStatus],
    queryFn: () =>
      apiFetch<{ data: { count: number } }>(
        `/reviews/due/count?${new URLSearchParams({ languageId, wordStatus })}`,
      ),
    placeholderData: keepPreviousData,
    // Cards become due as time passes
    refetchInterval: 5 * 60_000,
    refetchOnWindowFocus: true,
  });

  // Reading and editing words can change it too
  useEffect(() => {
    refetch({ cancelRefetch: false });
  }, [location, refetch]);

  return data?.data.count ?? 0;
}
