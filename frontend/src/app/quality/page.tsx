"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import StatusBadge from "@/app/raw-materials/components/StatusBadge";
import {
  getRawMaterialDashboardStats,
  getRawMaterialsPaginated,
  RawMaterialsMeta,
} from "@/app/raw-materials/services/rawMaterialService";
import {
  AnalysisStatus,
  CoaStatus,
  RawMaterial,
  ReleaseStatus,
} from "@/app/raw-materials/types";
import { collectAllPages } from "@/lib/pagination";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";

const MATERIAL_PAGE_LIMIT = 25;
const EXPORT_PAGE_LIMIT = 100;
const ANALYSIS_STATUSES: AnalysisStatus[] = [
  "WAITING",
  "IN_PROGRESS",
  "COMPLETED",
];
const COA_STATUSES: CoaStatus[] = ["PENDING", "APPROVED", "REJECTED"];
const RELEASE_STATUSES: ReleaseStatus[] = [
  "QUARANTINE",
  "AVAILABLE",
  "REJECTED",
];
const COA_EXPIRY_FILTERS = [
  "EXPIRED",
  "EXPIRING_SOON",
  "MISSING_EXPIRY",
] as const;

type CoaExpiryFilter = (typeof COA_EXPIRY_FILTERS)[number];

const EMPTY_META: RawMaterialsMeta = {
  page: 1,
  limit: MATERIAL_PAGE_LIMIT,
  total: 0,
  totalPages: 0,
  hasNextPage: false,
  hasPreviousPage: false,
};

function analysisVariant(status: AnalysisStatus) {
  switch (status) {
    case "COMPLETED":
      return "success" as const;
    case "IN_PROGRESS":
      return "info" as const;
    default:
      return "warning" as const;
  }
}

function coaVariant(status: CoaStatus) {
  switch (status) {
    case "APPROVED":
      return "success" as const;
    case "PENDING":
      return "warning" as const;
    default:
      return "danger" as const;
  }
}

function releaseVariant(status?: ReleaseStatus) {
  switch (status) {
    case "AVAILABLE":
      return "success" as const;
    case "QUARANTINE":
      return "warning" as const;
    case "REJECTED":
      return "danger" as const;
    default:
      return "neutral" as const;
  }
}

function formatStatus(status: string) {
  return status.replace(/_/g, " ");
}

function QualityMetric({
  title,
  value,
  description,
  loading,
  selected,
  onClick,
  valueClassName = "text-white",
}: {
  title: string;
  value: number | null;
  description: string;
  loading: boolean;
  selected: boolean;
  onClick: () => void;
  valueClassName?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`w-full rounded-xl border p-5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        selected
          ? "border-blue-500/60 bg-blue-500/[0.07]"
          : "border-zinc-800 bg-[#111113] hover:border-zinc-700"
      }`}
    >
      <p className="text-sm text-zinc-500">{title}</p>
      <p className={`mt-4 text-3xl font-semibold tracking-tight ${valueClassName}`}>
        {loading ? "..." : value ?? "—"}
      </p>
      <p className="mt-1 text-xs text-zinc-600">{description}</p>
      <p className="mt-3 text-[10px] font-medium uppercase tracking-wider text-blue-400">
        {selected ? "Filtered below" : "Click to filter"}
      </p>
    </button>
  );
}

function coaExpiryLabel(material: RawMaterial) {
  const expiryDate = material.latestCoa?.expiryDate;
  if (!material.latestCoa) {
    return { text: "No COA document", className: "text-zinc-600" };
  }
  if (!expiryDate) {
    return { text: "Expiry date not recorded", className: "text-zinc-600" };
  }

  const dateKey = expiryDate.slice(0, 10);
  const todayKey = new Date().toISOString().slice(0, 10);
  const date = new Date(`${dateKey}T12:00:00`).toLocaleDateString("tr-TR");

  if (dateKey < todayKey) {
    return { text: `Expired ${date}`, className: "text-red-400" };
  }

  const expiryDay = Date.parse(`${dateKey}T00:00:00.000Z`);
  const today = Date.parse(`${todayKey}T00:00:00.000Z`);
  const daysRemaining = Math.round((expiryDay - today) / 86_400_000);

  if (daysRemaining <= 30) {
    return {
      text: daysRemaining === 0 ? "Expires today" : `Expires in ${daysRemaining} days`,
      className: "text-amber-400",
    };
  }

  return { text: `Valid through ${date}`, className: "text-emerald-400" };
}

function parseQualityPage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1_000_000
    ? page
    : 1;
}

function QualityContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [meta, setMeta] = useState<RawMaterialsMeta>(EMPTY_META);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [analysisFilter, setAnalysisFilter] = useState<AnalysisStatus | "">("");
  const [coaFilter, setCoaFilter] = useState<CoaStatus | "">("");
  const [coaExpiryFilter, setCoaExpiryFilter] = useState<"" | CoaExpiryFilter>("");
  const [releaseFilter, setReleaseFilter] = useState<ReleaseStatus | "">("");
  const [page, setPage] = useState(1);
  const [totalMaterials, setTotalMaterials] = useState<number | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<number | null>(null);
  const [pendingCoa, setPendingCoa] = useState<number | null>(null);
  const [expiredCoa, setExpiredCoa] = useState<number | null>(null);
  const [expiringCoa, setExpiringCoa] = useState<number | null>(null);
  const [missingExpiryCoa, setMissingExpiryCoa] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportControllerRef = useRef<AbortController | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const skipSearchResetValueRef = useRef<string | null>(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const requestedAnalysis = getSingleQueryValue(query, "analysisStatus");
      const requestedCoa = getSingleQueryValue(query, "coaStatus");
      const requestedExpiry = getSingleQueryValue(query, "coaExpiry");
      const requestedRelease = getSingleQueryValue(query, "releaseStatus");
      const restoredSearch =
        requestedSearch.length <= 100 ? requestedSearch : "";

      skipSearchResetValueRef.current = restoredSearch;
      setSearch(restoredSearch);
      setDebouncedSearch(restoredSearch.trim());
      setAnalysisFilter(
        requestedAnalysis &&
        ANALYSIS_STATUSES.includes(requestedAnalysis as AnalysisStatus)
          ? (requestedAnalysis as AnalysisStatus)
          : "",
      );
      setCoaFilter(
        requestedCoa && COA_STATUSES.includes(requestedCoa as CoaStatus)
          ? (requestedCoa as CoaStatus)
          : "",
      );
      setCoaExpiryFilter(
        requestedExpiry &&
        COA_EXPIRY_FILTERS.includes(requestedExpiry as CoaExpiryFilter)
          ? (requestedExpiry as CoaExpiryFilter)
          : "",
      );
      setReleaseFilter(
        requestedRelease &&
        RELEASE_STATUSES.includes(requestedRelease as ReleaseStatus)
          ? (requestedRelease as ReleaseStatus)
          : "",
      );
      setPage(parseQualityPage(getSingleQueryValue(query, "page")));
      setAppliedSearchParamsKey(searchParamsKey);
    }, 0);

    return () => window.clearTimeout(timer);
  }, [searchParamsKey]);

  useEffect(() => {
    if (!filtersReady) return;
    const query = new URLSearchParams(searchParamsKey);
    const setOptionalParameter = (key: string, value: string) => {
      if (value) query.set(key, value);
      else query.delete(key);
    };

    setOptionalParameter("search", debouncedSearch);
    setOptionalParameter("analysisStatus", analysisFilter);
    setOptionalParameter("coaStatus", coaFilter);
    setOptionalParameter("coaExpiry", coaExpiryFilter);
    setOptionalParameter("releaseStatus", releaseFilter);
    setOptionalParameter("page", page > 1 ? String(page) : "");

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    analysisFilter,
    coaExpiryFilter,
    coaFilter,
    debouncedSearch,
    filtersReady,
    page,
    pathname,
    releaseFilter,
    router,
    searchParamsKey,
  ]);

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

    return () => window.clearTimeout(timer);
  }, [filtersReady, search]);

  useEffect(() => {
    if (!filtersReady) return;
    let cancelled = false;
    const controller = new AbortController();

    async function loadQuality() {
      try {
        setLoading(true);
        setError(null);

        const [stats, materialsResponse] = await Promise.all([
          getRawMaterialDashboardStats(controller.signal),
          getRawMaterialsPaginated({
            search: debouncedSearch,
            analysisStatus: analysisFilter,
            coaStatus: coaFilter,
            coaExpiry: coaExpiryFilter || undefined,
            releaseStatus: releaseFilter,
            page,
            limit: MATERIAL_PAGE_LIMIT,
          }, { signal: controller.signal }),
        ]);

        if (cancelled) {
          return;
        }

        setTotalMaterials(stats.totalMaterials);
        setPendingAnalysis(stats.pendingAnalysis);
        setPendingCoa(stats.coaMissing);
        setExpiredCoa(stats.expiredCoa);
        setExpiringCoa(stats.expiringCoa);
        setMissingExpiryCoa(stats.missingExpiryCoa);
        setMaterials(materialsResponse.data);
        setMeta(materialsResponse.meta);
        if (materialsResponse.meta.page !== page) {
          setPage(materialsResponse.meta.page);
        }
      } catch (err) {
        if (cancelled) {
          return;
        }

        setMaterials([]);
        setMeta(EMPTY_META);
        setTotalMaterials(null);
        setPendingAnalysis(null);
        setPendingCoa(null);
        setExpiredCoa(null);
        setExpiringCoa(null);
        setMissingExpiryCoa(null);
        setError(
          err instanceof Error
            ? err.message
            : "Quality data could not be loaded.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadQuality();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [analysisFilter, coaExpiryFilter, coaFilter, debouncedSearch, filtersReady, page, releaseFilter, reloadKey]);

  useEffect(() => () => {
    exportControllerRef.current?.abort();
    exportControllerRef.current = null;
  }, []);

  useEffect(() => () => {
    exportControllerRef.current?.abort();
  }, [analysisFilter, coaExpiryFilter, coaFilter, debouncedSearch, releaseFilter, search]);

  const hasFilterCriteria = Boolean(
    search.trim() ||
      analysisFilter ||
      coaFilter ||
      coaExpiryFilter ||
      releaseFilter,
  );
  const hasFilters = hasFilterCriteria || page > 1;

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setAnalysisFilter("");
    setCoaFilter("");
    setCoaExpiryFilter("");
    setReleaseFilter("");
    setPage(1);
  }

  function applyQualityShortcut(
    shortcut: "ALL" | "ANALYSIS" | "COA" | "EXPIRED" | "EXPIRING_SOON" | "MISSING_EXPIRY",
  ) {
    if (shortcut === "ALL") {
      clearFilters();
      return;
    }

    const selected =
      (shortcut === "ANALYSIS" && analysisFilter === "WAITING") ||
      (shortcut === "COA" && coaFilter === "PENDING") ||
      (shortcut === "EXPIRED" && coaExpiryFilter === "EXPIRED") ||
      (shortcut === "EXPIRING_SOON" && coaExpiryFilter === "EXPIRING_SOON") ||
      (shortcut === "MISSING_EXPIRY" && coaExpiryFilter === "MISSING_EXPIRY");

    setAnalysisFilter(!selected && shortcut === "ANALYSIS" ? "WAITING" : "");
    setCoaFilter(!selected && shortcut === "COA" ? "PENDING" : "");
    setCoaExpiryFilter(
      !selected && ["EXPIRED", "EXPIRING_SOON", "MISSING_EXPIRY"].includes(shortcut)
        ? shortcut as "EXPIRED" | "EXPIRING_SOON" | "MISSING_EXPIRY"
        : "",
    );
    setReleaseFilter("");
    setPage(1);
  }

  async function exportQualityCsv() {
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setExporting(true);
    setExportProgress({ completed: 0, total: 0 });
    setExportError(null);

    try {
      const params = {
        search: debouncedSearch,
        analysisStatus: analysisFilter,
        coaStatus: coaFilter,
        coaExpiry: coaExpiryFilter || undefined,
        releaseStatus: releaseFilter,
        limit: EXPORT_PAGE_LIMIT,
      };
      const firstPage = await getRawMaterialsPaginated(
        { ...params, page: 1 },
        { signal: controller.signal },
      );
      const rows = await collectAllPages(
        firstPage,
        (requestedPage, signal) => getRawMaterialsPaginated(
          { ...params, page: requestedPage },
          { signal },
        ),
        (progress) => setExportProgress(progress),
        controller.signal,
      );
      controller.signal.throwIfAborted();

      const headings = [
        "Lot number",
        "Material",
        "Supplier",
        "Warehouse",
        "Analysis status",
        "COA status",
        "Release status",
        "Latest COA expiry date",
        "Remaining quantity",
        "Unit",
      ];
      const lines = [
        headings.map(csvCell).join(","),
        ...rows.map((material) =>
          [
            material.lotNo,
            material.name,
            material.supplier,
            material.warehouse,
            formatStatus(material.analysisStatus),
            formatStatus(material.latestCoa?.status ?? material.coaStatus),
            material.releaseStatus ? formatStatus(material.releaseStatus) : "",
            material.latestCoa?.expiryDate?.slice(0, 10) ?? "",
            material.remaining,
            material.unit,
          ].map(csvCell).join(","),
        ),
      ];
      downloadCsvFile(
        `atlas-quality-${new Date().toISOString().slice(0, 10)}.csv`,
        lines.join("\r\n"),
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setExportError(
        err instanceof Error ? err.message : "Quality data export failed.",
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
    <section className="min-h-full bg-[#09090b] text-white">
      <div className="mb-8 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
            <span>Factory OS</span>
            <span className="text-zinc-700">/</span>
            <span className="text-blue-400">Quality</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Quality
          </h1>
          <p className="mt-2 text-sm text-zinc-500">
            Lot-level analysis and COA status from inventory records.
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-8 text-center">
          <p className="text-sm font-medium text-red-400">
            Quality data unavailable
          </p>
          <p className="mt-2 text-sm text-zinc-500">{error}</p>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="mt-5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
          >
            Retry
          </button>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <QualityMetric
              title="Total lots"
              value={totalMaterials}
              description="All active raw material lots"
              loading={loading}
              selected={!hasFilterCriteria}
              onClick={() => applyQualityShortcut("ALL")}
            />
            <QualityMetric
              title="Pending analysis"
              value={pendingAnalysis}
              description="Lots waiting for analysis"
              loading={loading}
              selected={analysisFilter === "WAITING"}
              onClick={() => applyQualityShortcut("ANALYSIS")}
              valueClassName="text-amber-400"
            />
            <QualityMetric
              title="Pending COA"
              value={pendingCoa}
              description="Lots with COA status pending"
              loading={loading}
              selected={coaFilter === "PENDING"}
              onClick={() => applyQualityShortcut("COA")}
              valueClassName="text-amber-400"
            />
            <QualityMetric
              title="Expired COA"
              value={expiredCoa}
              description="Latest COA expiry date has passed"
              loading={loading}
              selected={coaExpiryFilter === "EXPIRED"}
              onClick={() => applyQualityShortcut("EXPIRED")}
              valueClassName="text-red-400"
            />
            <QualityMetric
              title="COA expiring soon"
              value={expiringCoa}
              description="Expires in the next 30 days"
              loading={loading}
              selected={coaExpiryFilter === "EXPIRING_SOON"}
              onClick={() => applyQualityShortcut("EXPIRING_SOON")}
              valueClassName="text-amber-400"
            />
            <QualityMetric
              title="Missing expiry date"
              value={missingExpiryCoa}
              description="Latest COA has no expiry date"
              loading={loading}
              selected={coaExpiryFilter === "MISSING_EXPIRY"}
              onClick={() => applyQualityShortcut("MISSING_EXPIRY")}
              valueClassName="text-amber-400"
            />
          </div>

          <div className="mt-6 rounded-xl border border-zinc-800 bg-[#111113] p-4 sm:p-5">
            <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-[minmax(220px,1fr)_180px_180px_190px_180px_auto] 2xl:items-end">
              <div>
                <label
                  className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  htmlFor="quality-coa-expiry-filter"
                >
                  COA validity
                </label>
                <select
                  id="quality-coa-expiry-filter"
                  value={coaExpiryFilter}
                  onChange={(event) => {
                    setCoaExpiryFilter(event.target.value as "" | "EXPIRED" | "EXPIRING_SOON" | "MISSING_EXPIRY");
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                >
                  <option value="">All validity dates</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="EXPIRING_SOON">Expires within 30 days</option>
                  <option value="MISSING_EXPIRY">Expiry date missing</option>
                </select>
              </div>
              <div>
                <label
                  className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  htmlFor="quality-search"
                >
                  Search lots
                </label>
                <input
                  id="quality-search"
                  type="search"
                  value={search}
                  maxLength={100}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Lot number, material, or supplier"
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-blue-500"
                />
              </div>
              <div>
                <label
                  className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  htmlFor="quality-analysis-filter"
                >
                  Analysis status
                </label>
                <select
                  id="quality-analysis-filter"
                  value={analysisFilter}
                  onChange={(event) => {
                    setAnalysisFilter(event.target.value as AnalysisStatus | "");
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                >
                  <option value="">All analysis statuses</option>
                  <option value="WAITING">Waiting</option>
                  <option value="IN_PROGRESS">In progress</option>
                  <option value="COMPLETED">Completed</option>
                </select>
              </div>
              <div>
                <label
                  className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  htmlFor="quality-coa-filter"
                >
                  COA status
                </label>
                <select
                  id="quality-coa-filter"
                  value={coaFilter}
                  onChange={(event) => {
                    setCoaFilter(event.target.value as CoaStatus | "");
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                >
                  <option value="">All COA statuses</option>
                  <option value="PENDING">Pending</option>
                  <option value="APPROVED">Approved</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
              <div>
                <label
                  className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  htmlFor="quality-release-filter"
                >
                  Release status
                </label>
                <select
                  id="quality-release-filter"
                  value={releaseFilter}
                  onChange={(event) => {
                    setReleaseFilter(event.target.value as ReleaseStatus | "");
                    setPage(1);
                  }}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                >
                  <option value="">All release statuses</option>
                  <option value="QUARANTINE">Quarantine</option>
                  <option value="AVAILABLE">Available</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>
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
                    ? "Updating quality records…"
                    : `${meta.total} matching lot${meta.total === 1 ? "" : "s"}`}
                </p>
                {exportError && (
                  <p className="mt-1 text-xs text-red-400" role="alert">
                    Export failed: {exportError}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={exportQualityCsv}
                disabled={loading || exporting || meta.total === 0 || search.trim() !== debouncedSearch}
                aria-live="polite"
                className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {exporting
                  ? exportProgress?.total
                    ? `Exporting ${exportProgress.completed} of ${exportProgress.total} lots…`
                    : "Preparing CSV…"
                  : "Export all matching lots"}
              </button>
            </div>
          </div>

          <div className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
            <div className="border-b border-zinc-800 px-6 py-5">
              <p className="text-lg font-semibold">Lot quality status</p>
              <p className="mt-1 text-sm text-zinc-500">
                Analysis and COA status stored on each raw material lot.
              </p>
            </div>

            {loading ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                Loading quality records...
              </p>
            ) : materials.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                {hasFilters
                  ? "No lots match the current search and filters."
                  : "No raw material lots found."}
              </p>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[760px]">
                    <thead>
                      <tr className="border-b border-zinc-800 text-left">
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Lot
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Material
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Analysis
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          COA
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Release
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {materials.map((material) => (
                        <tr
                          key={material.id}
                          className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                        >
                          <td className="px-6 py-4">
                            <Link
                              href={`/raw-materials/${material.id}`}
                              className="font-mono text-sm text-amber-400 hover:text-amber-300"
                            >
                              {material.lotNo}
                            </Link>
                          </td>
                          <td className="px-6 py-4 text-sm text-zinc-200">
                            {material.name}
                          </td>
                          <td className="px-6 py-4">
                            <StatusBadge
                              text={formatStatus(material.analysisStatus)}
                              variant={analysisVariant(material.analysisStatus)}
                            />
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex flex-col items-start gap-1.5">
                              <StatusBadge
                                text={formatStatus(material.coaStatus)}
                                variant={coaVariant(material.coaStatus)}
                              />
                              <span className={`text-xs ${coaExpiryLabel(material).className}`}>
                                {coaExpiryLabel(material).text}
                              </span>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            {material.releaseStatus ? (
                              <StatusBadge
                                text={formatStatus(material.releaseStatus)}
                                variant={releaseVariant(material.releaseStatus)}
                              />
                            ) : (
                              <span className="text-sm text-zinc-600">—</span>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <Link
                              href={`/raw-materials/${material.id}`}
                              className="text-xs text-blue-400 hover:text-blue-300"
                            >
                              Details
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 p-4 md:hidden">
                  {materials.map((material) => (
                    <article
                      key={material.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
                    >
                      <p className="font-mono text-xs text-amber-400">
                        {material.lotNo}
                      </p>
                      <p className="mt-1 text-sm font-medium text-zinc-100">
                        {material.name}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <StatusBadge
                          text={formatStatus(material.analysisStatus)}
                          variant={analysisVariant(material.analysisStatus)}
                        />
                        <StatusBadge
                          text={formatStatus(material.coaStatus)}
                          variant={coaVariant(material.coaStatus)}
                        />
                        <span className={`text-xs ${coaExpiryLabel(material).className}`}>
                          {coaExpiryLabel(material).text}
                        </span>
                        {material.releaseStatus ? (
                          <StatusBadge
                            text={formatStatus(material.releaseStatus)}
                            variant={releaseVariant(material.releaseStatus)}
                          />
                        ) : null}
                      </div>
                      <Link
                        href={`/raw-materials/${material.id}`}
                        className="mt-4 inline-block text-xs text-blue-400"
                      >
                        Details
                      </Link>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>

          {!loading && !error && meta.totalPages > 1 && (
            <nav
              aria-label="Quality record pages"
              className="mt-4 flex items-center justify-between rounded-xl border border-zinc-800 bg-[#111113] px-5 py-4"
            >
              <p aria-live="polite" aria-atomic="true" className="text-sm text-zinc-500">
                Page <span className="font-medium text-zinc-200">{meta.page}</span> of{" "}
                <span className="font-medium text-zinc-200">{meta.totalPages}</span>
                <span className="ml-2 text-zinc-600">({meta.total} lots)</span>
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!meta.hasPreviousPage}
                  onClick={() => setPage((current) => Math.max(current - 1, 1))}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!meta.hasNextPage}
                  onClick={() => setPage((current) => current + 1)}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

export default function QualityPage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading quality records…
        </div>
      }
    >
      <QualityContent />
    </Suspense>
  );
}
