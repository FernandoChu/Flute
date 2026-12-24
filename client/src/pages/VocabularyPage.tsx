import { useState, useCallback, useEffect } from "react";
import {
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { apiFetch } from "../lib/api";
import { useIsOffline } from "../lib/offline/connection";
import OfflineNotice from "../components/OfflineNotice";
import { useToast } from "../components/Toast";
import VocabularyFilters from "../components/vocabulary/VocabularyFilters";
import VocabularyTable from "../components/vocabulary/VocabularyTable";
import Pagination from "../components/common/Pagination";

const REVIEW_FILTERS_STORAGE_KEY = "reviewFilters";

function loadReviewFilters(): { languageId: string; wordStatus: string } {
  try {
    const v = localStorage.getItem(REVIEW_FILTERS_STORAGE_KEY);
    if (!v) return { languageId: "", wordStatus: "" };
    const parsed = JSON.parse(v);
    return {
      languageId:
        typeof parsed.languageId === "string" ? parsed.languageId : "",
      wordStatus:
        typeof parsed.wordStatus === "string" ? parsed.wordStatus : "",
    };
  } catch {
    return { languageId: "", wordStatus: "" };
  }
}

interface VocabularyResponse {
  data: {
    words: any[];
    total: number;
    page: number;
    pages: number;
  };
}

interface StatsResponse {
  data: {
    total: number;
    new: number;
    learning: number;
    known: number;
    ignored: number;
    dueReviews: number;
  };
}

export default function VocabularyPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [languageId, setLanguageId] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState("createdAt");
  const [sortDir, setSortDir] = useState("desc");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const offline = useIsOffline();

  const queryParams = new URLSearchParams({
    ...(languageId && { languageId }),
    ...(status && { status }),
    ...(search && { search }),
    sortBy,
    sortDir,
    page: String(page),
    limit: "20",
  }).toString();

  const {
    data: vocabData,
    isLoading,
    isPlaceholderData,
  } = useQuery({
    queryKey: ["vocabulary", queryParams],
    queryFn: () => apiFetch<VocabularyResponse>(`/vocabulary?${queryParams}`),
    placeholderData: keepPreviousData,
  });

  // Deleting or re-tagging words can leave fewer pages than the current one
  const lastPage = Math.max(1, vocabData?.data.pages ?? 1);
  useEffect(() => {
    if (vocabData && !isPlaceholderData && page > lastPage) setPage(lastPage);
  }, [vocabData, isPlaceholderData, page, lastPage]);

  const { data: languages } = useQuery({
    queryKey: ["languages"],
    queryFn: () =>
      apiFetch<{ data: { id: number; name: string }[] }>("/languages"),
  });

  const { data: statsData, isPlaceholderData: isStaleStats } = useQuery({
    queryKey: ["vocabulary-stats", languageId],
    queryFn: () => {
      const params = languageId ? `?languageId=${languageId}` : "";
      return apiFetch<StatsResponse>(`/vocabulary/stats${params}`);
    },
    placeholderData: keepPreviousData,
  });

  const stats = statsData?.data;

  // Match the "Due reviews" card to whatever status filter is active on the
  // Review page. React to cross-tab changes via the storage event.
  const [reviewFilters, setReviewFilters] = useState(loadReviewFilters);
  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key === REVIEW_FILTERS_STORAGE_KEY) {
        setReviewFilters(loadReviewFilters());
      }
    };
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, []);

  const dueCountParams = new URLSearchParams();
  const dueLanguageId = languageId || reviewFilters.languageId;
  if (dueLanguageId) dueCountParams.set("languageId", dueLanguageId);
  if (reviewFilters.wordStatus !== "")
    dueCountParams.set("wordStatus", reviewFilters.wordStatus);

  const { data: dueCountData } = useQuery({
    queryKey: ["review-due-count", dueCountParams.toString()],
    queryFn: () =>
      apiFetch<{ data: { count: number } }>(
        `/reviews/due/count?${dueCountParams.toString()}`,
      ),
    placeholderData: keepPreviousData,
  });

  const dueReviews = dueCountData?.data.count ?? stats?.dueReviews ?? 0;

  const handleSort = useCallback(
    (field: string) => {
      if (field === sortBy) {
        setSortDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setSortBy(field);
        setSortDir("asc");
      }
      setPage(1);
    },
    [sortBy],
  );

  const handleLanguageChange = useCallback((value: string) => {
    setLanguageId(value);
    setPage(1);
    setSelectedIds(new Set());
  }, []);

  const handleStatusChange = useCallback((value: string) => {
    setStatus(value);
    setPage(1);
    setSelectedIds(new Set());
  }, []);

  const handleSearchChange = useCallback((value: string) => {
    setSearch(value);
    setPage(1);
    setSelectedIds(new Set());
  }, []);

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["vocabulary"] });
    queryClient.invalidateQueries({ queryKey: ["vocabulary-stats"] });
    queryClient.invalidateQueries({ queryKey: ["review-due-count"] });
  }, [queryClient]);

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleSelectAll = useCallback(() => {
    const words = vocabData?.data.words ?? [];
    setSelectedIds((prev) => {
      const allSelected = words.every((w: any) => prev.has(w.id));
      // Keep what is selected on other pages
      const next = new Set(prev);
      for (const w of words) {
        if (allSelected) next.delete(w.id);
        else next.add(w.id);
      }
      return next;
    });
  }, [vocabData]);

  const runBulkAction = async (path: string, options: RequestInit) => {
    try {
      await apiFetch(path, options);
      setSelectedIds(new Set());
    } catch (err) {
      toast((err as Error).message, "error");
    }
    invalidate();
  };

  const handleBulkStatusChange = async (newStatus: number) => {
    if (selectedIds.size === 0) return;
    await runBulkAction("/words/batch-status", {
      method: "PATCH",
      body: JSON.stringify({ wordIds: [...selectedIds], status: newStatus }),
    });
  };

  const handleBulkDelete = async () => {
    if (selectedIds.size === 0) return;
    if (!confirm(`Delete ${selectedIds.size} word(s)?`)) return;
    await runBulkAction("/words/batch", {
      method: "DELETE",
      body: JSON.stringify({ wordIds: [...selectedIds] }),
    });
  };

  // Deletes what the count shows: one language if filtered, otherwise all
  const languageName = languages?.data.find(
    (l) => String(l.id) === languageId,
  )?.name;
  const handleDeleteAll = async () => {
    if (!stats || stats.total === 0) return;
    const scope = languageId
      ? `all ${stats.total} ${languageName ?? "selected-language"} words`
      : `ALL ${stats.total} words in every language`;
    if (
      !confirm(
        `Are you sure you want to delete ${scope}? This action cannot be undone.`,
      )
    )
      return;
    await runBulkAction(
      languageId ? `/words/all?languageId=${languageId}` : "/words/all",
      { method: "DELETE" },
    );
  };

  const statCards = stats
    ? [
        { label: "Total", value: stats.total.toLocaleString() },
        { label: "New", value: stats.new.toLocaleString() },
        { label: "Learning", value: stats.learning.toLocaleString() },
        { label: "Known", value: stats.known.toLocaleString() },
        {
          label: "Due reviews",
          value: dueReviews.toLocaleString(),
          accent: true,
        },
      ]
    : [];

  if (offline && !vocabData)
    return <OfflineNotice>The list of all words needs a connection.</OfflineNotice>;

  return (
    <div
      className="page"
      style={{
        maxWidth: 1280,
        margin: "0 auto",
        position: "relative",
        zIndex: 1,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "baseline",
          justifyContent: "space-between",
          marginBottom: 28,
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div
            className="mono"
            style={{
              fontSize: 10,
              letterSpacing: "0.14em",
              color: "var(--ink-faint)",
              textTransform: "uppercase",
              marginBottom: 8,
            }}
          >
            Vocabulary
          </div>
          <h1
            className="display page-title"
            style={{
              margin: 0,
              fontWeight: 500,
              letterSpacing: "-0.02em",
              color: "var(--ink)",
            }}
          >
            Everything you've marked.
          </h1>
        </div>
        <button
          onClick={handleDeleteAll}
          // The count in the confirmation must belong to the chosen language
          disabled={!stats || stats.total === 0 || isStaleStats}
          className="btn btn-danger sans"
        >
          Delete all{languageName && ` ${languageName}`}
        </button>
      </div>

      {stats && stats.total > 0 && (
        <div className="mb-7 grid grid-cols-5 gap-px overflow-hidden rounded-[10px] border border-rule bg-rule max-md:grid-cols-6">
          {statCards.map((s, i) => (
            <div
              key={s.label}
              // On phones, three above two
              className={`bg-paper-deep px-[22px] py-[18px] max-md:px-3.5 max-md:py-3 ${
                i < 3 ? "max-md:col-span-2" : "max-md:col-span-3"
              }`}
            >
              <div
                className="mono"
                style={{
                  fontSize: 10,
                  letterSpacing: "0.12em",
                  color: "var(--ink-faint)",
                  textTransform: "uppercase",
                }}
              >
                {s.label}
              </div>
              <div
                className="display text-[32px] max-md:text-[24px]"
                style={{
                  fontWeight: 500,
                  letterSpacing: "-0.01em",
                  color: s.accent ? "var(--accent)" : "var(--ink)",
                  marginTop: 4,
                }}
              >
                {s.value}
              </div>
            </div>
          ))}
        </div>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 10,
          marginBottom: 16,
        }}
      >
        <VocabularyFilters
          languageId={languageId}
          status={status}
          search={search}
          onLanguageChange={handleLanguageChange}
          onStatusChange={handleStatusChange}
          onSearchChange={handleSearchChange}
        />

        <div style={{ flex: 1, minWidth: 0 }} />

        {selectedIds.size > 0 && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span
              className="mono"
              style={{ fontSize: 11, color: "var(--accent)" }}
            >
              {selectedIds.size} selected
            </span>
            <select
              onChange={(e) => {
                if (e.target.value)
                  handleBulkStatusChange(Number(e.target.value));
                e.target.value = "";
              }}
              defaultValue=""
              className="sans"
              style={{
                padding: "7px 10px",
                fontSize: 12,
                background: "var(--paper-sunk)",
                border: "1px solid var(--rule)",
                borderRadius: 6,
                color: "var(--ink)",
              }}
            >
              <option value="" disabled>
                Set status…
              </option>
              <option value="1">Learning 1</option>
              <option value="2">Learning 2</option>
              <option value="3">Learning 3</option>
              <option value="4">Learning 4</option>
              <option value="5">Known</option>
              <option value="6">Ignored</option>
            </select>
            <button
              onClick={handleBulkDelete}
              className="btn btn-danger sans"
              style={{ fontSize: 12 }}
            >
              Delete
            </button>
          </div>
        )}
      </div>

      {isLoading ? (
        <div
          className="mono"
          style={{
            padding: "60px 18px",
            textAlign: "center",
            color: "var(--ink-faint)",
            fontSize: 12,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
          }}
        >
          Loading…
        </div>
      ) : (
        <>
          <VocabularyTable
            words={vocabData?.data.words ?? []}
            sortBy={sortBy}
            sortDir={sortDir}
            selectedIds={selectedIds}
            onSort={handleSort}
            onToggleSelect={handleToggleSelect}
            onToggleSelectAll={handleToggleSelectAll}
            onWordUpdated={invalidate}
          />

          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 12,
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: 18,
              fontSize: 12,
            }}
          >
            <span className="mono" style={{ color: "var(--ink-faint)" }}>
              {vocabData?.data.total ?? 0} word
              {(vocabData?.data.total ?? 0) !== 1 ? "s" : ""} total
            </span>
            <Pagination
              page={vocabData?.data.page ?? 1}
              pages={vocabData?.data.pages ?? 1}
              onPageChange={setPage}
            />
          </div>
        </>
      )}
    </div>
  );
}
