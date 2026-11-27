"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { getProductionOutputVariance } from "./outputVariance.mjs";
import {
  isIsoDateTime,
  isProductionBatchSummary,
  type ProductionBatchStatus,
  type ProductionBatchSummary,
} from "./productionBatch";
import { collectAllPages } from "@/lib/pagination";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";
import { SharedOverheadAllocationPanel } from "./components/SharedOverheadAllocationPanel";

interface ProductionBatch extends ProductionBatchSummary {
  updatedAt: string;
  materials: {
    id: string;
    quantityUsed: number;
    unit: string;
    rawMaterial: {
      lotNo: string;
      name: string;
      remaining: number;
      unit: string;
      releaseStatus: string;
    };
  }[];
}

interface ProductionBatchPageResponse {
  data: ProductionBatch[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
  summary: {
    total: number;
    planned: number;
    inProgress: number;
    completed: number;
    cancelled: number;
  };
}

const PAGE_LIMIT = 25;
const EXPORT_PAGE_LIMIT = 100;

const API_URL = API_BASE_URL;

function getStatusClass(status: ProductionBatchStatus) {
  switch (status) {
    case "COMPLETED":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";
    case "IN_PROGRESS":
      return "border-blue-500/30 bg-blue-500/10 text-blue-400";
    case "CANCELLED":
      return "border-red-500/30 bg-red-500/10 text-red-400";
    default:
      return "border-yellow-500/30 bg-yellow-500/10 text-yellow-400";
  }
}

function formatStatus(status: ProductionBatchStatus) {
  return status.replace("_", " ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isProductionBatch(value: unknown): value is ProductionBatch {
  if (
    !isRecord(value) ||
    !isProductionBatchSummary(value) ||
    !Array.isArray(value.materials) ||
    !isIsoDateTime(value.updatedAt)
  ) {
    return false;
  }

  return value.materials.every((material) => {
    if (!isRecord(material) || !isRecord(material.rawMaterial)) return false;
    return (
      typeof material.id === "string" &&
      isNonNegativeFinite(material.quantityUsed) &&
      typeof material.unit === "string" &&
      typeof material.rawMaterial.lotNo === "string" &&
      typeof material.rawMaterial.name === "string" &&
      isNonNegativeFinite(material.rawMaterial.remaining) &&
      typeof material.rawMaterial.unit === "string" &&
      typeof material.rawMaterial.releaseStatus === "string"
    );
  });
}

function isProductionBatchPageResponse(
  value: unknown,
): value is ProductionBatchPageResponse {
  if (!isRecord(value) || !Array.isArray(value.data)) return false;
  const meta = value.meta;
  const summary = value.summary;
  if (!isRecord(meta) || !isRecord(summary)) return false;

  const { page, limit, total, totalPages, hasNextPage, hasPreviousPage } = meta;
  const summaryCounts = [
    summary.planned,
    summary.inProgress,
    summary.completed,
    summary.cancelled,
  ];
  if (
    !Number.isSafeInteger(page) ||
    (page as number) < 1 ||
    !Number.isSafeInteger(limit) ||
    (limit as number) < 1 ||
    (limit as number) > 100 ||
    !Number.isSafeInteger(total) ||
    (total as number) < 0 ||
    !Number.isSafeInteger(totalPages) ||
    (totalPages as number) < 0 ||
    typeof hasNextPage !== "boolean" ||
    typeof hasPreviousPage !== "boolean" ||
    !Number.isSafeInteger(summary.total) ||
    (summary.total as number) < 0 ||
    !summaryCounts.every(
      (count) => Number.isSafeInteger(count) && (count as number) >= 0,
    )
  ) {
    return false;
  }

  const expectedTotalPages =
    total === 0 ? 0 : Math.ceil((total as number) / (limit as number));
  const expectedPageSize =
    total === 0
      ? 0
      : Math.min(
          limit as number,
          (total as number) - ((page as number) - 1) * (limit as number),
        );
  const batchIds = new Set<string>();
  return (
    totalPages === expectedTotalPages &&
    (page as number) <= Math.max(expectedTotalPages, 1) &&
    value.data.length === expectedPageSize &&
    hasNextPage === (page as number) < expectedTotalPages &&
    hasPreviousPage === (page as number) > 1 &&
    summary.total ===
      summaryCounts.reduce<number>(
        (sum, count) => sum + (count as number),
        0,
      ) &&
    value.data.every((batch) => {
      if (!isProductionBatch(batch) || batchIds.has(batch.id)) return false;
      batchIds.add(batch.id);
      return true;
    })
  );
}

const PRODUCTION_STATUSES: ProductionBatchStatus[] = [
  "PLANNED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
];

function parseProductionPage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1_000_000
    ? page
    : 1;
}

function parseDateFilter(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : "";
}

function ProductionContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const { canManageProduction, canManageCosts } = useCurrentUser();

  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [summary, setSummary] = useState<
    ProductionBatchPageResponse["summary"]
  >({
    total: 0,
    planned: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
  });
  const [meta, setMeta] = useState<ProductionBatchPageResponse["meta"] | null>(
    null,
  );
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProductionBatchStatus | "">(
    "",
  );
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportControllerRef = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const skipSearchResetValueRef = useRef<string | null>(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const requestedStatus = getSingleQueryValue(query, "status");
      const requestedFrom = parseDateFilter(
        getSingleQueryValue(query, "createdFrom"),
      );
      const requestedTo = parseDateFilter(
        getSingleQueryValue(query, "createdTo"),
      );
      const hasValidDateRange =
        !requestedFrom || !requestedTo || requestedFrom <= requestedTo;
      const restoredSearch =
        requestedSearch.length <= 100 ? requestedSearch : "";

      skipSearchResetValueRef.current = restoredSearch;
      setSearch(restoredSearch);
      setDebouncedSearch(restoredSearch.trim());
      setStatusFilter(
        requestedStatus &&
          PRODUCTION_STATUSES.includes(requestedStatus as ProductionBatchStatus)
          ? (requestedStatus as ProductionBatchStatus)
          : "",
      );
      setCreatedFrom(hasValidDateRange ? requestedFrom : "");
      setCreatedTo(hasValidDateRange ? requestedTo : "");
      setPage(parseProductionPage(getSingleQueryValue(query, "page")));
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
    setOptionalParameter("status", statusFilter);
    setOptionalParameter("createdFrom", createdFrom);
    setOptionalParameter("createdTo", createdTo);
    setOptionalParameter("page", page > 1 ? String(page) : "");

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    createdFrom,
    createdTo,
    debouncedSearch,
    filtersReady,
    page,
    pathname,
    router,
    searchParamsKey,
    statusFilter,
  ]);

  useEffect(() => {
    if (skipSearchResetValueRef.current === search) {
      skipSearchResetValueRef.current = null;
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!filtersReady) return;
    let active = true;
    const controller = new AbortController();

    async function loadBatches() {
      try {
        setLoading(true);
        setError(null);
        const query = new URLSearchParams({
          page: String(page),
          limit: String(PAGE_LIMIT),
        });
        if (debouncedSearch) query.set("search", debouncedSearch);
        if (statusFilter) query.set("status", statusFilter);
        if (createdFrom) query.set("createdFrom", createdFrom);
        if (createdTo) query.set("createdTo", createdTo);

        const response = await apiFetch(
          `${API_URL}/production-batches?${query.toString()}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const result = await readApiResponse(
          response,
          "Load production batches",
          isProductionBatchPageResponse,
        );
        if (!active) return;
        setBatches(result.data);
        setMeta(result.meta);
        setSummary(result.summary);
        if (result.meta.page !== page) setPage(result.meta.page);
      } catch (err) {
        if (!active) return;
        setBatches([]);
        setMeta(null);
        setSummary({
          total: 0,
          planned: 0,
          inProgress: 0,
          completed: 0,
          cancelled: 0,
        });
        setError(
          err instanceof Error ? err.message : "An unexpected error occurred.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    loadBatches();

    return () => {
      active = false;
      controller.abort();
    };
  }, [
    createdFrom,
    createdTo,
    debouncedSearch,
    filtersReady,
    page,
    reloadKey,
    statusFilter,
  ]);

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
    [debouncedSearch, search, statusFilter, createdFrom, createdTo],
  );

  const hasFilterCriteria = Boolean(
    search.trim() || statusFilter || createdFrom || createdTo,
  );
  const hasFilters = hasFilterCriteria || page > 1;

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setStatusFilter("");
    setCreatedFrom("");
    setCreatedTo("");
    setPage(1);
  }

  function toggleStatusFilter(status: ProductionBatchStatus) {
    setStatusFilter((current) => (current === status ? "" : status));
    setPage(1);
  }

  async function exportProductionCsv() {
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setExporting(true);
    setExportProgress({ completed: 0, total: 0 });
    setExportError(null);

    try {
      const params = new URLSearchParams({ limit: String(EXPORT_PAGE_LIMIT) });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (statusFilter) params.set("status", statusFilter);
      if (createdFrom) params.set("createdFrom", createdFrom);
      if (createdTo) params.set("createdTo", createdTo);

      async function loadPage(
        pageNumber: number,
        signal: AbortSignal = controller.signal,
      ) {
        const query = new URLSearchParams(params);
        query.set("page", String(pageNumber));
        const response = await apiFetch(
          `${API_URL}/production-batches?${query.toString()}`,
          { cache: "no-store", signal },
        );
        return readApiResponse(
          response,
          "Production export",
          isProductionBatchPageResponse,
        );
      }

      const firstPage = await loadPage(1);
      const rows = await collectAllPages(
        firstPage,
        loadPage,
        (progress) => setExportProgress(progress),
        controller.signal,
      );
      controller.signal.throwIfAborted();

      const headings = [
        "Batch number",
        "Product",
        "Status",
        "Planned quantity",
        "Actual quantity",
        "Output variance",
        "Output variance (%)",
        "Unit",
        "Started at",
        "Completed at",
        "Created at",
        "Materials and lots used",
      ];
      const lines = [
        headings.map(csvCell).join(","),
        ...rows.map((batch) => {
          const outputVariance = getProductionOutputVariance(
            batch.plannedQuantity,
            batch.actualQuantity,
          );
          const materials = batch.materials
            .map(
              ({ rawMaterial, quantityUsed, unit }) =>
                `${rawMaterial.lotNo} (${rawMaterial.name}): ${quantityUsed} ${unit}`,
            )
            .join("; ");
          return [
            batch.batchNo,
            batch.productName,
            formatStatus(batch.status),
            batch.plannedQuantity,
            batch.actualQuantity,
            outputVariance?.quantity,
            outputVariance?.percent,
            batch.unit,
            batch.startedAt,
            batch.completedAt,
            batch.createdAt,
            materials,
          ]
            .map(csvCell)
            .join(",");
        }),
      ];
      downloadCsvFile(
        `atlas-production-${new Date().toISOString().slice(0, 10)}.csv`,
        lines.join("\r\n"),
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setExportError(
        err instanceof Error ? err.message : "Production export failed.",
      );
    } finally {
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null;
        setExporting(false);
        setExportProgress(null);
      }
    }
  }

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <div className="mb-2 flex items-center gap-3">
              <h1 className="text-3xl font-semibold">Production</h1>

              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
                {summary.total} batches
              </span>
            </div>

            <p className="text-sm text-zinc-500">
              Manage production batches and material consumption.
            </p>
          </div>

          {canManageProduction && (
            <button
              type="button"
              onClick={() => router.push("/production/create")}
              className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-amber-400"
            >
              + Create Batch
            </button>
          )}
        </div>

        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <button
            type="button"
            aria-pressed={!hasFilterCriteria}
            onClick={clearFilters}
            className={`rounded-2xl border bg-zinc-900/70 p-5 text-left transition hover:border-zinc-600 ${!hasFilters ? "border-zinc-600" : "border-zinc-800"}`}
          >
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Total Batches
            </p>
            <p className="mt-2 text-2xl font-semibold">{summary.total}</p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "PLANNED"}
            onClick={() => toggleStatusFilter("PLANNED")}
            className={`rounded-2xl border bg-zinc-900/70 p-5 text-left transition hover:border-zinc-600 ${statusFilter === "PLANNED" ? "border-zinc-600" : "border-zinc-800"}`}
          >
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Planned
            </p>
            <p className="mt-2 text-2xl font-semibold text-yellow-400">
              {summary.planned}
            </p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "IN_PROGRESS"}
            onClick={() => toggleStatusFilter("IN_PROGRESS")}
            className={`rounded-2xl border bg-zinc-900/70 p-5 text-left transition hover:border-zinc-600 ${statusFilter === "IN_PROGRESS" ? "border-zinc-600" : "border-zinc-800"}`}
          >
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              In Progress
            </p>
            <p className="mt-2 text-2xl font-semibold text-blue-400">
              {summary.inProgress}
            </p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "COMPLETED"}
            onClick={() => toggleStatusFilter("COMPLETED")}
            className={`rounded-2xl border bg-zinc-900/70 p-5 text-left transition hover:border-zinc-600 ${statusFilter === "COMPLETED" ? "border-zinc-600" : "border-zinc-800"}`}
          >
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Completed
            </p>
            <p className="mt-2 text-2xl font-semibold text-emerald-400">
              {summary.completed}
            </p>
          </button>

          <button
            type="button"
            aria-pressed={statusFilter === "CANCELLED"}
            onClick={() => toggleStatusFilter("CANCELLED")}
            className={`rounded-2xl border bg-zinc-900/70 p-5 text-left transition hover:border-zinc-600 ${statusFilter === "CANCELLED" ? "border-zinc-600" : "border-zinc-800"}`}
          >
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Cancelled
            </p>
            <p className="mt-2 text-2xl font-semibold text-red-400">
              {summary.cancelled}
            </p>
          </button>
        </div>

        <div className="mb-6 rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 sm:p-5">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(240px,1fr)_200px_180px_180px_auto] xl:items-end">
            <div>
              <label
                className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                htmlFor="production-search"
              >
                Search batches
              </label>
              <input
                id="production-search"
                type="search"
                value={search}
                maxLength={100}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Batch, product, material, or lot number"
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-amber-500"
              />
            </div>
            <div>
              <label
                className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                htmlFor="production-status-filter"
              >
                Batch status
              </label>
              <select
                id="production-status-filter"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(
                    event.target.value as ProductionBatchStatus | "",
                  );
                  setPage(1);
                }}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
              >
                <option value="">All statuses</option>
                <option value="PLANNED">Planned</option>
                <option value="IN_PROGRESS">In progress</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </div>
            <label className="flex flex-col gap-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
              Created from
              <input
                type="date"
                value={createdFrom}
                max={createdTo || undefined}
                onChange={(event) => {
                  setCreatedFrom(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm font-normal text-white outline-none focus:border-amber-500"
              />
            </label>
            <label className="flex flex-col gap-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
              Created to
              <input
                type="date"
                value={createdTo}
                min={createdFrom || undefined}
                onChange={(event) => {
                  setCreatedTo(event.target.value);
                  setPage(1);
                }}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm font-normal text-white outline-none focus:border-amber-500"
              />
            </label>
            <button
              type="button"
              onClick={clearFilters}
              disabled={!hasFilters}
              className="rounded-lg border border-zinc-700 px-4 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear filters
            </button>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-zinc-500" aria-live="polite">
                {loading
                  ? "Updating production batches…"
                  : `${meta?.total ?? 0} matching batch${meta?.total === 1 ? "" : "es"}`}
              </p>
              {exportError && (
                <p className="mt-1 text-xs text-red-400" role="alert">
                  {exportError}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={exportProductionCsv}
              disabled={
                loading ||
                exporting ||
                !meta?.total ||
                search.trim() !== debouncedSearch
              }
              aria-live="polite"
              className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {exporting
                ? exportProgress?.total
                  ? `Exporting ${exportProgress.completed} of ${exportProgress.total} batches…`
                  : "Preparing CSV…"
                : "Export all matching batches"}
            </button>
          </div>
        </div>

        {canManageCosts && !loading && !error && batches.length > 0 && (
          <SharedOverheadAllocationPanel
            batches={batches.map(({ id, batchNo, status }) => ({
              id,
              batchNo,
              status,
            }))}
          />
        )}

        <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <div className="border-b border-zinc-800 px-6 py-5">
            <h2 className="text-lg font-semibold">Production Batches</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Production planning and material usage overview.
            </p>
          </div>

          {loading && (
            <div className="px-6 py-12 text-center text-sm text-zinc-500">
              Loading production batches...
            </div>
          )}

          {error && (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-red-400">{error}</p>
              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  setError(null);
                  setReloadKey((key) => key + 1);
                }}
                className="mt-4 rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:border-zinc-500"
              >
                Retry
              </button>
            </div>
          )}

          {!loading && !error && batches.length === 0 && (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-zinc-500">
                {hasFilters
                  ? "No batches match the current search and filter."
                  : "No production batches found."}
              </p>
            </div>
          )}

          {!loading && !error && batches.length > 0 && (
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800 text-left">
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Batch No
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Product
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Planned
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Actual
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Materials
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Status
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Action
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {batches.map((batch) => (
                    <tr
                      key={batch.id}
                      className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                    >
                      <td className="px-6 py-5">
                        <span className="font-medium text-white">
                          {batch.batchNo}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <div>
                          <p className="font-medium text-white">
                            {batch.productName}
                          </p>
                          <p className="mt-1 text-xs text-zinc-500">
                            Production batch
                          </p>
                        </div>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-medium text-zinc-200">
                          {batch.plannedQuantity ?? "-"} {batch.unit ?? ""}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        {batch.status === "COMPLETED" &&
                        batch.actualQuantity === null ? (
                          <span
                            className="text-xs font-medium text-amber-300"
                            title="This completed batch has no recorded actual output quantity."
                          >
                            Missing record
                          </span>
                        ) : (
                          <span className="font-medium text-zinc-200">
                            {batch.actualQuantity ?? "-"}{" "}
                            {batch.actualQuantity !== null
                              ? (batch.unit ?? "")
                              : ""}
                          </span>
                        )}
                      </td>

                      <td className="px-6 py-5">
                        <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
                          {batch.materials.length} material
                          {batch.materials.length !== 1 ? "s" : ""}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span
                          className={
                            "inline-flex rounded-full border px-3 py-1.5 text-xs font-medium " +
                            getStatusClass(batch.status)
                          }
                        >
                          {formatStatus(batch.status)}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <button
                          type="button"
                          onClick={() => router.push("/production/" + batch.id)}
                          aria-label={`View production batch ${batch.batchNo}`}
                          className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!loading && !error && batches.length > 0 && (
            <div className="space-y-3 p-4 md:hidden">
              {batches.map((batch) => (
                <article
                  key={batch.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">
                        {batch.batchNo}
                      </p>
                      <p className="mt-1 truncate text-sm text-zinc-400">
                        {batch.productName}
                      </p>
                    </div>
                    <span
                      className={
                        "inline-flex shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium " +
                        getStatusClass(batch.status)
                      }
                    >
                      {formatStatus(batch.status)}
                    </span>
                  </div>
                  <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-zinc-800 pt-3 text-xs">
                    <div>
                      <dt className="text-zinc-500">Planned</dt>
                      <dd className="mt-1 text-zinc-200">
                        {batch.plannedQuantity ?? "-"} {batch.unit ?? ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">Actual</dt>
                      <dd
                        className={`mt-1 ${
                          batch.status === "COMPLETED" &&
                          batch.actualQuantity === null
                            ? "text-amber-300"
                            : "text-zinc-200"
                        }`}
                      >
                        {batch.status === "COMPLETED" &&
                        batch.actualQuantity === null
                          ? "Missing record"
                          : `${batch.actualQuantity ?? "-"} ${batch.actualQuantity !== null ? (batch.unit ?? "") : ""}`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">Materials</dt>
                      <dd className="mt-1 text-zinc-200">
                        {batch.materials.length}
                      </dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    onClick={() => router.push(`/production/${batch.id}`)}
                    aria-label={`View production batch ${batch.batchNo}`}
                    className="mt-4 w-full rounded-lg border border-zinc-700 px-3 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-zinc-500 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    View batch
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>

        {!loading && !error && batches.length > 0 && (
          <div className="mt-4 space-y-4">
            {meta && meta.totalPages > 1 && (
              <nav
                aria-label="Production batch pages"
                className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 px-5 py-4"
              >
                <p
                  aria-live="polite"
                  aria-atomic="true"
                  className="text-sm text-zinc-500"
                >
                  Page {meta.page}. Showing {(meta.page - 1) * meta.limit + 1}–
                  {Math.min(meta.page * meta.limit, meta.total)} of {meta.total}
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={!meta.hasPreviousPage || loading}
                    onClick={() => {
                      setLoading(true);
                      setError(null);
                      setPage((current) => Math.max(current - 1, 1));
                    }}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <span className="self-center px-2 text-sm text-zinc-400">
                    Page {meta.page} of {meta.totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={!meta.hasNextPage || loading}
                    onClick={() => {
                      setLoading(true);
                      setError(null);
                      setPage((current) => current + 1);
                    }}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </nav>
            )}
            <div className="flex items-center justify-between text-sm text-zinc-500">
              <span>
                Showing {batches.length} of {meta?.total ?? 0} matching
                production batches
              </span>
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-emerald-400" />
                Production connected
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ProductionPage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading production batches…
        </div>
      }
    >
      <ProductionContent />
    </Suspense>
  );
}
