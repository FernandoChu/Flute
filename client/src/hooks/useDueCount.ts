import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { apiFetch } from "../lib/api";

export const DUE_COUNT_KEY = ["review-count", "all"];

/** The number of cards to review now. It's 0 while that isn't known. */
export function useDueCount(): number {
  const [location] = useLocation();
  const { data, refetch } = useQuery({
    queryKey: DUE_COUNT_KEY,
    queryFn: () =>
      apiFetch<{ data: { count: number } }>("/reviews/due/count"),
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
