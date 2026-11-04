"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { useCurrentUser } from "@/lib/useCurrentUser";

type ProductionBatchStatus =
  | "PLANNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

interface ProductionBatch {
  id: string;
  batchNo: string;
  productName: string;
  status: ProductionBatchStatus;
  plannedQuantity: number | null;
  actualQuantity: number | null;
  unit: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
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

function csvCell(value: string | number | null | undefined) {
  let text = value == null ? "" : String(value);
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export default function ProductionPage() {
  const router = useRouter();
  const { canWrite } = useCurrentUser();

  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [summary, setSummary] = useState<ProductionBatchPageResponse["summary"]>({
    total: 0,
    planned: 0,
    inProgress: 0,
    completed: 0,
    cancelled: 0,
  });
  const [meta, setMeta] = useState<ProductionBatchPageResponse["meta"] | null>(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<ProductionBatchStatus | "">("");
  const [createdFrom, setCreatedFrom] = useState("");
  const [createdTo, setCreatedTo] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);

    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;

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
          },
        );

        if (!response.ok) {
          throw new Error("Production batches could not be loaded.");
        }

        const result = (await response.json()) as ProductionBatchPageResponse;
        if (!active) return;
        setBatches(result.data);
        setMeta(result.meta);
        setSummary(result.summary);
      } catch (err) {
        if (!active) return;
        setBatches([]);
        setMeta(null);
        setSummary({ total: 0, planned: 0, inProgress: 0, completed: 0, cancelled: 0 });
        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }

    loadBatches();

    return () => {
      active = false;
    };
  }, [debouncedSearch, page, reloadKey, statusFilter, createdFrom, createdTo]);

  const hasFilters = Boolean(search.trim() || statusFilter || createdFrom || createdTo);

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
    setExporting(true);
    setExportError(null);

    try {
      const params = new URLSearchParams({ limit: String(EXPORT_PAGE_LIMIT) });
      if (search.trim()) params.set("search", search.trim());
      if (statusFilter) params.set("status", statusFilter);
      if (createdFrom) params.set("createdFrom", createdFrom);
      if (createdTo) params.set("createdTo", createdTo);

      async function loadPage(pageNumber: number) {
        const query = new URLSearchParams(params);
        query.set("page", String(pageNumber));
        const response = await apiFetch(
          `${API_URL}/production-batches?${query.toString()}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          throw new Error(`Production export failed. HTTP ${response.status}`);
        }
        return response.json() as Promise<ProductionBatchPageResponse>;
      }

      const firstPage = await loadPage(1);
      const rows = [...firstPage.data];
      for (let nextPage = 2; nextPage <= firstPage.meta.totalPages; nextPage += 1) {
        const result = await loadPage(nextPage);
        rows.push(...result.data);
      }

      const headings = [
        "Batch number",
        "Product",
        "Status",
        "Planned quantity",
        "Actual quantity",
        "Unit",
        "Started at",
        "Completed at",
        "Created at",
        "Materials and lots used",
      ];
      const lines = [
        headings.map(csvCell).join(","),
        ...rows.map((batch) => {
          const materials = batch.materials
            .map(({ rawMaterial, quantityUsed, unit }) =>
              `${rawMaterial.lotNo} (${rawMaterial.name}): ${quantityUsed} ${unit}`,
            )
            .join("; ");
          return [
            batch.batchNo,
            batch.productName,
            formatStatus(batch.status),
            batch.plannedQuantity,
            batch.actualQuantity,
            batch.unit,
            batch.startedAt,
            batch.completedAt,
            batch.createdAt,
            materials,
          ].map(csvCell).join(",");
        }),
      ];
      const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `atlas-production-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Production export failed.",
      );
    } finally {
      setExporting(false);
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

          {canWrite && <button
            type="button"
            onClick={() => router.push("/production/create")}
            className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-amber-400"
          >
            + Create Batch
          </button>}
        </div>

        <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <button
            type="button"
            aria-pressed={!hasFilters}
            onClick={clearFilters}
            className={`rounded-2xl border bg-zinc-900/70 p-5 text-left transition hover:border-zinc-600 ${!hasFilters ? "border-zinc-600" : "border-zinc-800"}`}
          >
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Total Batches
            </p>
            <p className="mt-2 text-2xl font-semibold">
              {summary.total}
            </p>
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
                  setStatusFilter(event.target.value as ProductionBatchStatus | "");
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
                onChange={(event) => { setCreatedFrom(event.target.value); setPage(1); }}
                className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm font-normal text-white outline-none focus:border-amber-500"
              />
            </label>
            <label className="flex flex-col gap-2 text-xs font-medium uppercase tracking-wider text-zinc-500">
              Created to
              <input
                type="date"
                value={createdTo}
                min={createdFrom || undefined}
                onChange={(event) => { setCreatedTo(event.target.value); setPage(1); }}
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
              disabled={loading || exporting || !meta?.total || search.trim() !== debouncedSearch}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {exporting ? "Preparing CSV…" : "Export all matching batches"}
            </button>
          </div>
        </div>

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
                onClick={() => { setLoading(true); setError(null); setReloadKey((key) => key + 1); }}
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
                        <span className="font-medium text-zinc-200">
                          {batch.actualQuantity ?? "-"}{" "}
                          {batch.actualQuantity !== null ? batch.unit ?? "" : ""}
                        </span>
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
                          onClick={() =>
                            router.push("/production/" + batch.id)
                          }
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
                      <p className="truncate font-medium text-white">{batch.batchNo}</p>
                      <p className="mt-1 truncate text-sm text-zinc-400">{batch.productName}</p>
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
                      <dd className="mt-1 text-zinc-200">
                        {batch.actualQuantity ?? "-"}{" "}
                        {batch.actualQuantity !== null ? batch.unit ?? "" : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-zinc-500">Materials</dt>
                      <dd className="mt-1 text-zinc-200">{batch.materials.length}</dd>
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
              <nav aria-label="Production batch pages" className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 px-5 py-4">
                <p aria-live="polite" aria-atomic="true" className="text-sm text-zinc-500">
                  Page {meta.page}. Showing {(meta.page - 1) * meta.limit + 1}–{Math.min(meta.page * meta.limit, meta.total)} of {meta.total}
                </p>
                <div className="flex gap-2">
                  <button type="button" disabled={!meta.hasPreviousPage || loading} onClick={() => { setLoading(true); setError(null); setPage((current) => Math.max(current - 1, 1)); }} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
                  <span className="self-center px-2 text-sm text-zinc-400">Page {meta.page} of {meta.totalPages}</span>
                  <button type="button" disabled={!meta.hasNextPage || loading} onClick={() => { setLoading(true); setError(null); setPage((current) => current + 1); }} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 disabled:cursor-not-allowed disabled:opacity-40">Next</button>
                </div>
              </nav>
            )}
            <div className="flex items-center justify-between text-sm text-zinc-500">
              <span>Showing {batches.length} of {meta?.total ?? 0} matching production batches</span>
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
