"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type SearchResult = {
  id: string;
  title: string;
  detail: string;
  type: "Raw material" | "Production batch";
  href: string;
};

type RawMaterialSearchResponse = {
  data: Array<{
    id: string;
    lotNo: string;
    name: string;
    supplier: string;
    remaining: number;
    unit: string;
  }>;
};

type ProductionBatchSearchResponse = Array<{
  id: string;
  batchNo: string;
  productName: string;
  status: string;
}>;

export default function GlobalSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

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
        const params = new URLSearchParams({ search: term, limit: "6" });
        const batchParams = new URLSearchParams({ q: term });
        const [materialsResponse, batchesResponse] = await Promise.all([
          apiFetch(`${API_BASE_URL}/raw-materials?${params}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
          apiFetch(`${API_BASE_URL}/production-batches/search?${batchParams}`, {
            cache: "no-store",
            signal: controller.signal,
          }),
        ]);

        if (!materialsResponse.ok || !batchesResponse.ok) {
          throw new Error("Search request failed");
        }

        const [materials, batches] = await Promise.all([
          materialsResponse.json() as Promise<RawMaterialSearchResponse>,
          batchesResponse.json() as Promise<ProductionBatchSearchResponse>,
        ]);

        const nextResults: SearchResult[] = [
          ...materials.data.map((material) => ({
            id: `material-${material.id}`,
            title: material.name,
            detail: `${material.lotNo} · ${material.supplier} · ${material.remaining} ${material.unit}`,
            type: "Raw material" as const,
            href: `/raw-materials/${material.id}`,
          })),
          ...batches.map((batch) => ({
            id: `batch-${batch.id}`,
            title: batch.batchNo,
            detail: `${batch.productName} · ${batch.status.replaceAll("_", " ")}`,
            type: "Production batch" as const,
            href: `/production/${batch.id}`,
          })),
        ];

        setResults(nextResults);
        setActiveIndex(0);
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
  }, [query]);

  function selectResult(result: SearchResult) {
    setOpen(false);
    setQuery("");
    router.push(result.href);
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

  const showResults = open && query.trim().length >= 2;

  return (
    <div
      className="relative w-72"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
        }
      }}
    >
      <input
        type="search"
        value={query}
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
        className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-white outline-none focus:border-blue-500"
        aria-label="Search materials and production batches"
        aria-autocomplete="list"
        aria-expanded={showResults}
        aria-controls="atlas-search-results"
        aria-activedescendant={results[activeIndex] ? `atlas-search-${results[activeIndex].id}` : undefined}
        role="combobox"
      />

      {showResults && (
        <div
          id="atlas-search-results"
          role="listbox"
          aria-label="Search results"
          className="absolute right-0 top-full z-50 mt-2 max-h-[min(28rem,70vh)] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-950 p-2 shadow-2xl shadow-black/50"
        >
          {loading ? (
            <p className="px-3 py-4 text-sm text-zinc-400" role="status">
              Searching Atlas…
            </p>
          ) : error ? (
            <p className="px-3 py-4 text-sm text-red-400" role="status">
              Search is temporarily unavailable. Try again.
            </p>
          ) : results.length === 0 ? (
            <p className="px-3 py-4 text-sm text-zinc-400" role="status">
              No matching materials or production batches.
            </p>
          ) : (
            results.map((result, index) => (
              <button
                id={`atlas-search-${result.id}`}
                key={result.id}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectResult(result)}
                className={`block w-full rounded-lg px-3 py-2.5 text-left transition ${
                  index === activeIndex ? "bg-zinc-800" : "hover:bg-zinc-900"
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
            ))
          )}
        </div>
      )}
    </div>
  );
}
