"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import SearchBar from "./components/SearchBar";
import Filters from "./components/Filters";
import MaterialsTable from "./components/MaterialsTable";

import {
  getRawMaterialFilterOptions,
  getRawMaterialsPaginated,
  RawMaterialFilterOptions,
  RawMaterialsMeta,
} from "./services/rawMaterialService";

import { AnalysisStatus, CoaStatus, RawMaterial, ReleaseStatus } from "./types";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { collectAllPages } from "@/lib/pagination";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";

export interface RawMaterialFilters {
  supplier: string;
  warehouse: string;
  coaStatus: string;
  analysisStatus: string;
  releaseStatus: string;
}

const DEFAULT_META: RawMaterialsMeta = {
  page: 1,
  limit: 25,
  total: 0,
  totalPages: 0,
  hasNextPage: false,
  hasPreviousPage: false,
};

const LIMIT_OPTIONS = [10, 25, 50, 100] as const;
const COA_STATUSES: CoaStatus[] = ["PENDING", "APPROVED", "REJECTED"];
const ANALYSIS_STATUSES: AnalysisStatus[] = [
  "WAITING",
  "IN_PROGRESS",
  "COMPLETED",
];
const RELEASE_STATUSES: ReleaseStatus[] = [
  "QUARANTINE",
  "AVAILABLE",
  "REJECTED",
];

function parsePage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1_000_000
    ? page
    : 1;
}

function parseLimit(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 25;
  const requestedLimit = Number(value);
  return LIMIT_OPTIONS.includes(
    requestedLimit as (typeof LIMIT_OPTIONS)[number],
  )
    ? requestedLimit
    : 25;
}

function RawMaterialsContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const { canManageRawMaterials, isAdmin } = useCurrentUser();
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");

  const [materials, setMaterials] = useState<RawMaterial[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [loadVersion, setLoadVersion] = useState(0);

  const [filters, setFilters] = useState<RawMaterialFilters>({
    supplier: "",
    warehouse: "",
    coaStatus: "",
    analysisStatus: "",
    releaseStatus: "",
  });

  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const skipSearchResetValueRef = useRef<string | null>(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;

  const [meta, setMeta] = useState<RawMaterialsMeta>(DEFAULT_META);
  const [filterOptions, setFilterOptions] = useState<RawMaterialFilterOptions>({
    suppliers: [],
    warehouses: [],
    coaStatuses: [],
    analysisStatuses: [],
  });
  const [filterOptionsError, setFilterOptionsError] = useState("");
  const [filterOptionsLoadVersion, setFilterOptionsLoadVersion] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [exportError, setExportError] = useState("");
  const exportControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const restoredSearch =
        requestedSearch.length <= 100 ? requestedSearch : "";
      const restoredLimit = parseLimit(getSingleQueryValue(query, "limit"));

      skipSearchResetValueRef.current = restoredSearch;
      setSearch(restoredSearch);
      setDebouncedSearch(restoredSearch.trim());
      setFilters({
        supplier: (getSingleQueryValue(query, "supplier") ?? "").slice(0, 200),
        warehouse: (getSingleQueryValue(query, "warehouse") ?? "").slice(
          0,
          100,
        ),
        coaStatus: COA_STATUSES.includes(
          getSingleQueryValue(query, "coaStatus") as CoaStatus,
        )
          ? getSingleQueryValue(query, "coaStatus")!
          : "",
        analysisStatus: ANALYSIS_STATUSES.includes(
          getSingleQueryValue(query, "analysisStatus") as AnalysisStatus,
        )
          ? getSingleQueryValue(query, "analysisStatus")!
          : "",
        releaseStatus: RELEASE_STATUSES.includes(
          getSingleQueryValue(query, "releaseStatus") as ReleaseStatus,
        )
          ? getSingleQueryValue(query, "releaseStatus")!
          : "",
      });
      setPage(parsePage(getSingleQueryValue(query, "page")));
      setLimit(restoredLimit);
      setAppliedSearchParamsKey(searchParamsKey);
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [searchParamsKey]);

  useEffect(() => {
    if (!filtersReady) return;
    const query = new URLSearchParams(searchParamsKey);
    const setOptionalParameter = (key: string, value: string) => {
      if (value) query.set(key, value);
      else query.delete(key);
    };

    setOptionalParameter("search", debouncedSearch);
    setOptionalParameter("supplier", filters.supplier);
    setOptionalParameter("warehouse", filters.warehouse);
    setOptionalParameter("coaStatus", filters.coaStatus);
    setOptionalParameter("analysisStatus", filters.analysisStatus);
    setOptionalParameter("releaseStatus", filters.releaseStatus);
    setOptionalParameter("limit", limit === 25 ? "" : String(limit));
    setOptionalParameter("page", page > 1 ? String(page) : "");

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    debouncedSearch,
    filters,
    filtersReady,
    limit,
    page,
    pathname,
    router,
    searchParamsKey,
  ]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    getRawMaterialFilterOptions(controller.signal)
      .then((options) => {
        if (active) {
          setFilterOptions(options);
          setFilterOptionsError("");
        }
      })
      .catch(() => {
        if (active) {
          setFilterOptionsError("Filter values could not be loaded.");
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [filterOptionsLoadVersion]);

  /*
   * Search debounce
   *
   * Kullanıcı yazmayı bıraktıktan 350 ms sonra
   * arama backend'e gönderilir.
   */
  useEffect(() => {
    if (!filtersReady) return;
    if (skipSearchResetValueRef.current === search) {
      skipSearchResetValueRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [filtersReady, search]);

  /*
   * Load raw materials
   *
   * Search + filters + pagination
   * tamamen backend'e gönderilir.
   */
  useEffect(() => {
    if (!filtersReady) return;
    let active = true;
    const controller = new AbortController();

    async function loadMaterials() {
      setLoading(true);
      setError("");

      try {
        const result = await getRawMaterialsPaginated(
          {
            search: debouncedSearch,
            supplier: filters.supplier,
            warehouse: filters.warehouse,
            coaStatus: filters.coaStatus,
            analysisStatus: filters.analysisStatus,
            releaseStatus: filters.releaseStatus,
            page,
            limit,
          },
          { signal: controller.signal },
        );

        if (!active) return;

        setMaterials(result.data);
        setMeta(result.meta);
        if (result.meta.page !== page) setPage(result.meta.page);
      } catch {
        if (!active) return;

        setMaterials([]);

        setMeta(DEFAULT_META);

        setError(
          "Raw materials could not be loaded. Please check the backend connection.",
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadMaterials();

    return () => {
      active = false;
      controller.abort();
    };
  }, [debouncedSearch, filters, page, limit, loadVersion, filtersReady]);

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
      exportControllerRef.current = null;
    },
    [],
  );

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
    },
    [debouncedSearch, filters, search],
  );

  /*
   * Filter change
   *
   * Her filtre değişiminde ilk sayfaya dönüyoruz.
   */
  const handleFilterChange = (key: keyof RawMaterialFilters, value: string) => {
    setFilters((current) => ({
      ...current,
      [key]: value,
    }));

    setPage(1);
  };

  /*
   * Clear filters
   */
  const clearFilters = () => {
    setSearch("");
    setDebouncedSearch("");
    setFilters({
      supplier: "",
      warehouse: "",
      coaStatus: "",
      analysisStatus: "",
      releaseStatus: "",
    });

    setPage(1);
    setLimit(25);
  };

  /*
   * Page size change
   */
  const handleLimitChange = (value: number) => {
    setLimit(value);
    setPage(1);
  };

  /*
   * Pagination
   */
  const goToPreviousPage = () => {
    if (!meta.hasPreviousPage) return;

    setPage((current) => Math.max(current - 1, 1));
  };

  const goToNextPage = () => {
    if (!meta.hasNextPage) return;

    setPage((current) => current + 1);
  };

  const goToPage = (targetPage: number) => {
    if (targetPage < 1 || targetPage > meta.totalPages) {
      return;
    }

    setPage(targetPage);
  };

  const hasActiveFilters =
    Object.values(filters).some(Boolean) ||
    Boolean(search.trim()) ||
    page > 1 ||
    limit !== 25;

  const exportAllFilteredMaterials = async () => {
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setExporting(true);
    setExportProgress({ completed: 0, total: 0 });
    setExportError("");
    try {
      const fetchPage = (
        requestedPage: number,
        signal: AbortSignal = controller.signal,
      ) =>
        getRawMaterialsPaginated(
          {
            search: debouncedSearch,
            supplier: filters.supplier,
            warehouse: filters.warehouse,
            coaStatus: filters.coaStatus,
            analysisStatus: filters.analysisStatus,
            releaseStatus: filters.releaseStatus,
            page: requestedPage,
            limit: 100,
          },
          { signal },
        );

      const firstPage = await fetchPage(1);
      const allMaterials = await collectAllPages(
        firstPage,
        fetchPage,
        (progress) => setExportProgress(progress),
        controller.signal,
      );
      controller.signal.throwIfAborted();

      const rows: unknown[][] = [
        [
          "Lot",
          "Material",
          "Supplier",
          "Warehouse",
          "Total quantity",
          "Reserved",
          "Remaining",
          "Unit",
          "Analysis status",
          "COA status",
          "Release status",
          "Latest COA expiry",
        ],
        ...allMaterials.map((material) => [
          material.lotNo,
          material.name,
          material.supplier,
          material.warehouse,
          material.quantity,
          material.reserved ?? 0,
          material.remaining,
          material.unit,
          material.analysisStatus,
          material.latestCoa?.status ?? material.coaStatus,
          material.releaseStatus ?? "",
          material.latestCoa?.expiryDate ?? "",
        ]),
      ];
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadCsvFile(
        `atlas-raw-materials-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
      );
    } catch (failure) {
      if (controller.signal.aborted) return;
      setExportError(
        failure instanceof Error
          ? failure.message
          : "Raw material export failed.",
      );
    } finally {
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null;
        setExporting(false);
        setExportProgress(null);
      }
    }
  };

  /*
   * Pagination buttons
   */
  const paginationPages = useMemo(() => {
    const totalPages = meta.totalPages;

    if (totalPages <= 1) {
      return [];
    }

    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, index) => index + 1);
    }

    const pages: (number | "...")[] = [];

    pages.push(1);

    if (page > 3) {
      pages.push("...");
    }

    const start = Math.max(2, page - 1);
    const end = Math.min(totalPages - 1, page + 1);

    for (let current = start; current <= end; current++) {
      pages.push(current);
    }

    if (page < totalPages - 2) {
      pages.push("...");
    }

    pages.push(totalPages);

    return pages;
  }, [page, meta.totalPages]);

  /*
   * Record range
   */
  const rangeStart = meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1;

  const rangeEnd =
    meta.total === 0 ? 0 : Math.min(meta.page * meta.limit, meta.total);

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1600px]">
        <SearchBar value={search} onChange={setSearch} />

        <Filters
          filters={filters}
          suppliers={filterOptions.suppliers}
          warehouses={filterOptions.warehouses}
          coaStatuses={filterOptions.coaStatuses}
          analysisStatuses={filterOptions.analysisStatuses}
          onFilterChange={handleFilterChange}
          onClear={clearFilters}
          hasActiveFilters={hasActiveFilters}
        />
        {filterOptionsError && (
          <div
            className="mb-4 flex flex-wrap items-center gap-3 text-xs text-amber-400"
            role="status"
          >
            <span>{filterOptionsError}</span>
            <button
              type="button"
              onClick={() => {
                setFilterOptionsError("");
                setFilterOptionsLoadVersion((current) => current + 1);
              }}
              aria-label="Retry loading inventory filter options"
              className="rounded-md border border-amber-500/40 px-3 py-1.5 font-medium text-amber-300 transition hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Try again
            </button>
          </div>
        )}

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-zinc-500" aria-live="polite">
            {loading ? "Updating inventory…" : `${meta.total} matching lots`}
          </p>
          <button
            type="button"
            onClick={exportAllFilteredMaterials}
            disabled={
              exporting ||
              loading ||
              !meta.total ||
              search.trim() !== debouncedSearch
            }
            aria-live="polite"
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:border-amber-500/50 hover:bg-amber-500/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {exporting
              ? exportProgress?.total
                ? `Exporting ${exportProgress.completed} of ${exportProgress.total} lots…`
                : "Preparing export…"
              : `Export ${meta.total} lots`}
          </button>
        </div>
        {exportError && (
          <p role="alert" className="mb-4 text-sm text-red-400">
            {exportError}
          </p>
        )}

        <MaterialsTable
          materials={materials}
          loading={loading}
          error={error}
          onRetry={() => {
            setError("");
            setLoading(true);
            setLoadVersion((current) => current + 1);
          }}
          canWrite={canManageRawMaterials}
          isAdmin={isAdmin}
          onArchived={(id) => {
            const remainingMaterials = materials.filter(
              (material) => material.id !== id,
            );

            if (remainingMaterials.length === 0 && page > 1) {
              setError("");
              setLoading(true);
              setPage((current) => Math.max(current - 1, 1));
              return;
            }

            setMaterials(remainingMaterials);

            setMeta((current) => ({
              ...current,
              total: Math.max(current.total - 1, 0),
            }));
          }}
        />

        {/* Pagination */}
        {!loading && !error && meta.total > 0 && (
          <nav
            aria-label="Raw material inventory pages"
            className="mt-4 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-5 py-4"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              {/* Left */}
              <div className="flex items-center gap-4">
                <p className="text-sm text-zinc-500">
                  Showing{" "}
                  <span className="font-medium text-zinc-300">
                    {rangeStart}
                  </span>{" "}
                  –{" "}
                  <span className="font-medium text-zinc-300">{rangeEnd}</span>{" "}
                  of{" "}
                  <span className="font-medium text-zinc-300">
                    {meta.total}
                  </span>
                </p>

                <div className="hidden h-4 w-px bg-zinc-800 sm:block" />

                <div className="flex items-center gap-2">
                  <label htmlFor="page-size" className="text-xs text-zinc-500">
                    Rows
                  </label>

                  <select
                    id="page-size"
                    value={limit}
                    onChange={(event) =>
                      handleLimitChange(Number(event.target.value))
                    }
                    className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 outline-none transition focus:border-amber-500"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>

              {/* Right */}
              {meta.totalPages > 1 && (
                <div className="flex items-center justify-between gap-2">
                  {/* Previous */}
                  <button
                    type="button"
                    onClick={goToPreviousPage}
                    disabled={!meta.hasPreviousPage}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    ← Previous
                  </button>

                  {/* Page Numbers */}
                  <div className="flex items-center gap-1">
                    {paginationPages.map((item, index) => {
                      if (item === "...") {
                        return (
                          <span
                            key={`ellipsis-${index}`}
                            className="px-2 text-xs text-zinc-600"
                          >
                            ...
                          </span>
                        );
                      }

                      const active = item === page;

                      return (
                        <button
                          key={item}
                          type="button"
                          aria-label={`Page ${item}${active ? ", current page" : ""}`}
                          aria-current={active ? "page" : undefined}
                          onClick={() => goToPage(item)}
                          className={`min-w-9 rounded-lg px-3 py-2 text-xs font-medium transition ${
                            active
                              ? "bg-amber-500 text-black"
                              : "text-zinc-400 hover:bg-zinc-800 hover:text-white"
                          }`}
                        >
                          {item}
                        </button>
                      );
                    })}
                  </div>

                  {/* Next */}
                  <button
                    type="button"
                    onClick={goToNextPage}
                    disabled={!meta.hasNextPage}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-400 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
          </nav>
        )}
      </div>
    </div>
  );
}

export default function RawMaterialsPage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading raw materials…
        </div>
      }
    >
      <RawMaterialsContent />
    </Suspense>
  );
}
