"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { searchRawMaterials } from "@/app/raw-materials/services/rawMaterialService";

type SearchResult = {
  id: string;
  title: string;
  detail: string;
  type: "Raw material" | "Production batch";
  href: string;
};

type ProductionBatchSearchResponse = Array<{
  id: string;
  batchNo: string;
  productName: string;
  status: "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
}>;

const PRODUCTION_BATCH_STATUSES = new Set([
  "PLANNED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProductionBatchSearchResponse(
  value: unknown,
): value is ProductionBatchSearchResponse {
  if (!Array.isArray(value) || value.length > 6) return false;

  const ids = new Set<string>();
  return value.every((batch) => {
    if (
      !isRecord(batch) ||
      typeof batch.id !== "string" ||
      !batch.id.trim() ||
      ids.has(batch.id) ||
      typeof batch.batchNo !== "string" ||
      !batch.batchNo.trim() ||
      typeof batch.productName !== "string" ||
      !batch.productName.trim() ||
      typeof batch.status !== "string" ||
      !PRODUCTION_BATCH_STATUSES.has(batch.status)
    ) {
      return false;
    }

    ids.add(batch.id);
    return true;
  });
}

export default function GlobalSearch() {
  const router = useRouter();
  const searchRootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchAttempt, setSearchAttempt] = useState(0);

  useEffect(() => {
    function closeWhenPointerLeavesSearch(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !searchRootRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeWhenPointerLeavesSearch);
    return () =>
      document.removeEventListener("pointerdown", closeWhenPointerLeavesSearch);
  }, []);

  useEffect(() => {
    function focusSearchFromShortcut(event: KeyboardEvent) {
      const target = event.target;
      const isEditingText =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest("input, textarea, select, [contenteditable='true']"));

      if (
        event.key !== "/" ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        isEditingText
      ) {
        return;
      }

      event.preventDefault();
      setOpen(true);
      searchInputRef.current?.focus();
    }

    document.addEventListener("keydown", focusSearchFromShortcut);
    return () => document.removeEventListener("keydown", focusSearchFromShortcut);
  }, []);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(false);

      try {
        const batchParams = new URLSearchParams({ q: term });
        const [materialsResult, batchesResult] = await Promise.allSettled([
          searchRawMaterials(term, controller.signal),
          apiFetch(`${API_BASE_URL}/production-batches/search?${batchParams}`, {
            cache: "no-store",
            signal: controller.signal,
          }).then(async (response) => {
            return readApiResponse(
              response,
              "Batch search",
              isProductionBatchSearchResponse,
            );
          }),
        ]);

        if (controller.signal.aborted) return;

        const nextResults: SearchResult[] = [
          ...(materialsResult.status === "fulfilled"
            ? materialsResult.value.map((material) => ({
                id: `material-${material.id}`,
                title: material.name,
                detail: `${material.lotNo} · ${material.supplier} · ${material.remaining} ${material.unit}`,
                type: "Raw material" as const,
                href: `/raw-materials/${encodeURIComponent(material.id)}`,
              }))
            : []),
          ...(batchesResult.status === "fulfilled"
            ? batchesResult.value.map((batch) => ({
                id: `batch-${batch.id}`,
                title: batch.batchNo,
                detail: `${batch.productName} · ${batch.status.replaceAll("_", " ")}`,
                type: "Production batch" as const,
                href: `/production/${encodeURIComponent(batch.id)}`,
              }))
            : []),
        ];

        setResults(nextResults);
        setActiveIndex(0);
        setError(
          materialsResult.status === "rejected" ||
            batchesResult.status === "rejected",
        );
      } catch {
        if (!controller.signal.aborted) {
          setResults([]);
          setError(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, searchAttempt]);

  function selectResult(result: SearchResult) {
    setOpen(false);
    setQuery("");
    router.push(result.href);
  }

  function retrySearch() {
    setLoading(true);
    setSearchAttempt((attempt) => attempt + 1);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }

    if (!open || results.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      selectResult(results[activeIndex]);
    }
  }

  const trimmedQueryLength = query.trim().length;
  const showResults = open && trimmedQueryLength >= 2;
  const showSearchHint = open && trimmedQueryLength > 0 && trimmedQueryLength < 2;

  return (
    <div
      ref={searchRootRef}
      className="relative min-w-0 flex-1 sm:w-72 sm:flex-none"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <input
        ref={searchInputRef}
        type="search"
        value={query}
        maxLength={100}
        onChange={(event) => {
          const value = event.target.value;
          setQuery(value);
          setResults([]);
          setError(false);
          setLoading(value.trim().length >= 2);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder="Search materials and batches…"
        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-3 py-3 text-sm text-white outline-none focus:border-blue-500 sm:px-4 sm:text-base"
        aria-label="Search materials and production batches"
        aria-keyshortcuts="/"
        title="Press / to focus search"
        aria-autocomplete="list"
        aria-expanded={showResults || showSearchHint}
        aria-controls={
          showResults && !loading && results.length > 0
            ? "atlas-search-results"
            : undefined
        }
        aria-activedescendant={
          showResults && !loading && results[activeIndex]
            ? `atlas-search-${results[activeIndex].id}`
            : undefined
        }
        role="combobox"
      />

      {(showResults || showSearchHint) && (
        <div
          id="atlas-search-popup"
          className="absolute right-0 top-full z-50 mt-2 max-h-[min(28rem,70vh)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-2 shadow-2xl shadow-black/50"
        >
          {showSearchHint ? (
            <p className="px-3 py-4 text-sm text-zinc-400" role="status">
              Type one more character to search.
            </p>
          ) : loading ? (
            <p className="px-3 py-4 text-sm text-zinc-400" role="status">
              Searching Atlas…
            </p>
          ) : error && results.length === 0 ? (
            <div className="flex items-center justify-between gap-3 px-3 py-4">
              <p className="text-sm text-red-400" role="status">
                Search is temporarily unavailable.
              </p>
              <button
                className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-blue-400 transition hover:bg-zinc-800 hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                onClick={retrySearch}
                type="button"
              >
                Try again
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-3 py-3">
                  <p className="text-xs text-amber-300" role="status">
                    Some result types could not be loaded. Showing available
                    matches.
                  </p>
                  <button
                    className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-blue-400 transition hover:bg-zinc-800 hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    onClick={retrySearch}
                    type="button"
                  >
                    Retry
                  </button>
                </div>
              )}
              {results.length === 0 ? (
                <p className="px-3 py-4 text-sm text-zinc-400" role="status">
                  No matching materials or production batches.
                </p>
              ) : (
                <div
                  id="atlas-search-results"
                  role="listbox"
                  aria-label="Search results"
                >
                  {results.map((result, index) => (
                    <button
                      id={`atlas-search-${result.id}`}
                      key={result.id}
                      type="button"
                      role="option"
                      aria-selected={index === activeIndex}
                      tabIndex={-1}
                      onMouseEnter={() => setActiveIndex(index)}
                      onClick={() => selectResult(result)}
                      className={`block w-full rounded-lg px-3 py-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 ${
                        index === activeIndex
                          ? "bg-zinc-800"
                          : "hover:bg-zinc-900"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm font-medium text-white">
                          {result.title}
                        </span>
                        <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-blue-400">
                          {result.type}
                        </span>
                      </span>
                      <span className="mt-1 block truncate text-xs text-zinc-400">
                        {result.detail}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
