"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";

import {
  getRawMaterialDashboardStats,
  type RawMaterialDashboardStats,
} from "@/app/raw-materials/services/rawMaterialService";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { collectAllPages, type PaginatedData } from "@/lib/pagination";
import {
  getProductionOutputVariance,
  sumFiniteNumbers,
} from "@/app/production/outputVariance.mjs";
import {
  isProductionBatchSummary,
  type ProductionBatchStatus,
  type ProductionBatchSummary,
} from "@/app/production/productionBatch";

const PRODUCTION_API_URL = `${API_BASE_URL}/production-batches`;

type ProductionBatch = ProductionBatchSummary;

interface ProductionDashboardResponse {
  summary: {
    total: number;
    planned: number;
    inProgress: number;
    completed: number;
    cancelled: number;
  };
  recent: ProductionBatch[];
  completedByDay: CompletedProductionBucket[];
}

interface CompletedProductionBucket {
  day: string;
  unit: string | null;
  batchCount: number;
  quantityCount: number;
  quantityTotal: number | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIsoDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

function isCompletedProductionBatch(value: unknown): value is ProductionBatch {
  return (
    isProductionBatchSummary(value) &&
    value.status === "COMPLETED" &&
    value.completedAt !== null
  );
}

function isCompletedProductionBucket(
  value: unknown,
): value is CompletedProductionBucket {
  if (!isRecord(value)) return false;
  return (
    isIsoDateOnly(value.day) &&
    (typeof value.unit === "string" || value.unit === null) &&
    isNonNegativeCount(value.batchCount) &&
    isNonNegativeCount(value.quantityCount) &&
    value.quantityCount <= value.batchCount &&
    (value.quantityTotal === null ||
      (typeof value.quantityTotal === "number" &&
        Number.isFinite(value.quantityTotal))) &&
    ((value.quantityCount === 0 && value.quantityTotal === null) ||
      (value.quantityCount > 0 && value.quantityTotal !== null))
  );
}

function areCompletedProductionBuckets(
  value: unknown,
): value is CompletedProductionBucket[] {
  if (!Array.isArray(value)) return false;

  const seenBuckets = new Set<string>();
  return value.every((entry) => {
    if (!isCompletedProductionBucket(entry)) return false;
    const key = JSON.stringify([entry.day, entry.unit]);
    if (seenBuckets.has(key)) return false;
    seenBuckets.add(key);
    return true;
  });
}

function StatusDot({ status }: { status: "good" | "warning" | "critical" }) {
  const styles = {
    good: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]",
    warning: "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.7)]",
    critical: "bg-red-400 shadow-[0_0_8px_rgba(248,113,113,0.7)]",
  };

  return (
    <span className={`inline-block h-2 w-2 rounded-full ${styles[status]}`} />
  );
}

function ArrowRight() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

function startOfDay(date: Date) {
  const next = new Date(date);
  next.setHours(0, 0, 0, 0);
  return next;
}

function dayKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDate(value: string | null) {
  if (!value) {
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date;
}

function formatStatus(status: ProductionBatchStatus) {
  return status.replace("_", " ");
}

function formatBatchDate(batch: ProductionBatch) {
  const date =
    parseDate(batch.completedAt) ??
    parseDate(batch.startedAt) ??
    parseDate(batch.createdAt);

  if (!date) {
    return "—";
  }

  return date.toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function displayQuantity(quantity: number | null, unit: string | null) {
  if (quantity === null || !Number.isFinite(quantity)) {
    return "—";
  }

  return unit ? `${quantity} ${unit}` : String(quantity);
}

function uniqueUnits(entries: Array<{ unit: string | null }>) {
  return Array.from(
    new Set(
      entries
        .map((entry) => entry.unit?.trim() || "")
        .filter((unit) => unit.length > 0),
    ),
  );
}

function isNonNegativeCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isProductionDashboardResponse(
  value: unknown,
): value is ProductionDashboardResponse {
  if (!isRecord(value)) return false;
  const response = value as Partial<ProductionDashboardResponse>;
  const summary = response.summary;
  if (!isRecord(summary)) return false;
  if (
    !Array.isArray(response.completedByDay) ||
    !areCompletedProductionBuckets(response.completedByDay)
  ) {
    return false;
  }
  const completedCountInRange = response.completedByDay.reduce(
    (count, bucket) => count + bucket.batchCount,
    0,
  );
  const statusTotal =
    Number(summary.planned) +
    Number(summary.inProgress) +
    Number(summary.completed) +
    Number(summary.cancelled);
  return (
    isRecord(summary) &&
    isNonNegativeCount(summary?.total) &&
    isNonNegativeCount(summary?.planned) &&
    isNonNegativeCount(summary?.inProgress) &&
    isNonNegativeCount(summary?.completed) &&
    isNonNegativeCount(summary?.cancelled) &&
    Number.isSafeInteger(statusTotal) &&
    statusTotal === summary.total &&
    Number.isSafeInteger(completedCountInRange) &&
    completedCountInRange <= Number(summary.completed) &&
    Array.isArray(response.recent) &&
    response.recent.length <= 5 &&
    response.recent.every(isProductionBatchSummary) &&
    new Set(response.recent.map((batch) => batch.id)).size ===
      response.recent.length
  );
}

function isProductionExportPage(
  value: unknown,
): value is PaginatedData<ProductionBatch> {
  if (!isRecord(value) || !isRecord(value.meta) || !Array.isArray(value.data)) {
    return false;
  }
  const meta = value.meta;
  return (
    value.data.every(isCompletedProductionBatch) &&
    isNonNegativeCount(meta.page) &&
    meta.page > 0 &&
    isNonNegativeCount(meta.limit) &&
    meta.limit > 0 &&
    meta.limit <= 100 &&
    isNonNegativeCount(meta.total) &&
    isNonNegativeCount(meta.totalPages) &&
    typeof meta.hasNextPage === "boolean" &&
    typeof meta.hasPreviousPage === "boolean"
  );
}

function recentDays(count: number) {
  const today = startOfDay(new Date());
  const days: Date[] = [];

  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = new Date(today);
    day.setDate(today.getDate() - offset);
    days.push(day);
  }

  return days;
}

function getBrowserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function DashboardPage() {
  const [dashboardStats, setDashboardStats] =
    useState<RawMaterialDashboardStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);

  const [productionSummary, setProductionSummary] = useState<
    ProductionDashboardResponse["summary"] | null
  >(null);
  const [recentBatches, setRecentBatches] = useState<ProductionBatch[]>([]);
  const [completedByDay, setCompletedByDay] = useState<
    CompletedProductionBucket[]
  >([]);
  const [periodDays, setPeriodDays] = useState<7 | 30 | 90>(7);
  const [periodChanging, setPeriodChanging] = useState(false);
  const [productionError, setProductionError] = useState<string | null>(null);
  const [productionLoading, setProductionLoading] = useState(true);
  const [productionExporting, setProductionExporting] = useState(false);
  const [productionExportProgress, setProductionExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [productionExportError, setProductionExportError] = useState<
    string | null
  >(null);
  const productionExportControllerRef = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      productionExportControllerRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadDashboardData() {
      try {
        setStatsLoading(true);
        setStatsError(null);

        const result = await getRawMaterialDashboardStats(controller.signal);

        if (!active) {
          return;
        }

        setDashboardStats(result);
      } catch (error) {
        if (!active) {
          return;
        }

        console.error("Dashboard data loading error:", error);
        setDashboardStats(null);
        setStatsError(
          error instanceof Error
            ? error.message
            : "Raw material statistics could not be loaded.",
        );
      } finally {
        if (active) {
          setStatsLoading(false);
        }
      }
    }

    loadDashboardData();

    return () => {
      active = false;
      controller.abort();
    };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();

    async function loadProductionBatches() {
      try {
        setProductionLoading(true);
        setProductionError(null);

        const days = recentDays(periodDays);
        const from = days[0].toISOString();
        const to = new Date(days[days.length - 1]);
        to.setDate(to.getDate() + 1);
        to.setHours(0, 0, 0, 0);
        const params = new URLSearchParams({
          from,
          to: to.toISOString(),
          timeZone: getBrowserTimeZone(),
        });
        const response = await apiFetch(
          `${PRODUCTION_API_URL}/dashboard?${params.toString()}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        );

        const data = await readApiResponse(
          response,
          "Dashboard request",
          isProductionDashboardResponse,
        );

        if (!active) {
          return;
        }

        setProductionSummary(data.summary);
        setRecentBatches(data.recent);
        setCompletedByDay(data.completedByDay);
      } catch (error) {
        if (!active) {
          return;
        }

        console.error("Dashboard production loading error:", error);
        setProductionSummary(null);
        setRecentBatches([]);
        setCompletedByDay([]);
        setProductionError(
          error instanceof Error
            ? error.message
            : "Production batches could not be loaded.",
        );
      } finally {
        if (active) {
          setProductionLoading(false);
          setPeriodChanging(false);
        }
      }
    }

    loadProductionBatches();

    return () => {
      active = false;
      controller.abort();
    };
  }, [periodDays, refreshKey]);

  const dashboardRefreshing = statsLoading || productionLoading;
  const showInitialStatsLoading = statsLoading && !dashboardStats;
  const statsUnknown = showInitialStatsLoading || Boolean(statsError);
  const showProductionLoading =
    productionLoading && (!productionSummary || periodChanging);

  const totalMaterials = dashboardStats?.totalMaterials ?? 0;
  const lowStock = dashboardStats?.lowStock ?? 0;
  const pendingAnalysis = dashboardStats?.pendingAnalysis ?? 0;
  const coaMissing = dashboardStats?.coaMissing ?? 0;
  const expiredCoa = dashboardStats?.expiredCoa ?? 0;
  const expiringCoa = dashboardStats?.expiringCoa ?? 0;
  const missingExpiryCoa = dashboardStats?.missingExpiryCoa ?? 0;

  const activeBatchCount = productionSummary?.inProgress ?? 0;

  async function exportProductionPeriod() {
    if (productionExportControllerRef.current) return;

    const controller = new AbortController();
    productionExportControllerRef.current = controller;
    setProductionExporting(true);
    setProductionExportError(null);
    setProductionExportProgress({ completed: 0, total: 0 });
    try {
      const days = recentDays(periodDays);
      const endExclusive = new Date(days[days.length - 1]);
      endExclusive.setDate(endExclusive.getDate() + 1);
      endExclusive.setHours(0, 0, 0, 0);
      const baseParams = new URLSearchParams({
        limit: "100",
        status: "COMPLETED",
        completedFrom: days[0].toISOString(),
        completedTo: endExclusive.toISOString(),
      });
      const fetchPage = async (
        page: number,
        signal: AbortSignal = controller.signal,
      ) => {
        const params = new URLSearchParams(baseParams);
        params.set("page", String(page));
        const response = await apiFetch(
          `${PRODUCTION_API_URL}?${params.toString()}`,
          {
            cache: "no-store",
            signal,
          },
        );
        return readApiResponse(
          response,
          "Dashboard export",
          isProductionExportPage,
        );
      };
      const firstPage = await fetchPage(1);
      const exportedBatches = await collectAllPages(
        firstPage,
        fetchPage,
        setProductionExportProgress,
        controller.signal,
      );
      const rows: unknown[][] = [
        [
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
        ],
        ...exportedBatches.map((batch) => {
          const outputVariance = getProductionOutputVariance(
            batch.plannedQuantity,
            batch.actualQuantity,
          );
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
          ];
        }),
      ];
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadCsvFile(
        `atlas-production-dashboard-last-${periodDays}-days-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
      );
    } catch (failure) {
      if (!controller.signal.aborted) {
        setProductionExportError(
          failure instanceof Error
            ? failure.message
            : "Production report export failed.",
        );
      }
    } finally {
      if (productionExportControllerRef.current === controller) {
        productionExportControllerRef.current = null;
      }
      if (!controller.signal.aborted) {
        setProductionExporting(false);
        setProductionExportProgress(null);
      }
    }
  }

  const todayOutput = useMemo(() => {
    const today = dayKey(startOfDay(new Date()));
    const completedToday = completedByDay.filter(
      (bucket) => bucket.day === today,
    );

    const units = uniqueUnits(completedToday);
    const count = sumFiniteNumbers(
      completedToday.map((bucket) => bucket.batchCount),
    );
    const quantityCount = sumFiniteNumbers(
      completedToday.map((bucket) => bucket.quantityCount),
    );
    const total = sumFiniteNumbers(
      completedToday.map((bucket) => bucket.quantityTotal ?? Number.NaN),
    );
    const allHaveUnit = completedToday.every((bucket) =>
      Boolean(bucket.unit?.trim()),
    );

    return {
      count: count ?? 0,
      units,
      canSum:
        units.length === 1 &&
        allHaveUnit &&
        count !== null &&
        quantityCount === count &&
        total !== null,
      total: total ?? 0,
    };
  }, [completedByDay]);

  const periodPerformance = useMemo(() => {
    const days = recentDays(periodDays);
    const firstDay = dayKey(days[0]);
    const lastDay = dayKey(days[days.length - 1]);
    const completedInRange = completedByDay.filter(
      (bucket) => bucket.day >= firstDay && bucket.day <= lastDay,
    );

    const units = uniqueUnits(completedInRange);
    const completedCount = sumFiniteNumbers(
      completedInRange.map((bucket) => bucket.batchCount),
    );
    const quantityCount = sumFiniteNumbers(
      completedInRange.map((bucket) => bucket.quantityCount),
    );
    const allHaveUnit = completedInRange.every((bucket) =>
      Boolean(bucket.unit?.trim()),
    );
    const bucketSize = periodDays === 90 ? 7 : 1;
    const buckets = Array.from(
      { length: Math.ceil(days.length / bucketSize) },
      (_, bucketIndex) => {
        const bucketDays = days.slice(
          bucketIndex * bucketSize,
          (bucketIndex + 1) * bucketSize,
        );
        const bucketStart = bucketDays[0];
        const bucketDayKeys = new Set(bucketDays.map(dayKey));
        const bucketSummaries = completedInRange.filter((bucket) =>
          bucketDayKeys.has(bucket.day),
        );
        const batchCount = sumFiniteNumbers(
          bucketSummaries.map((bucket) => bucket.batchCount),
        );
        const bucketQuantityCount = sumFiniteNumbers(
          bucketSummaries.map((bucket) => bucket.quantityCount),
        );
        const quantity =
          bucketSummaries.every((bucket) => Boolean(bucket.unit?.trim())) &&
          batchCount !== null &&
          bucketQuantityCount === batchCount
            ? sumFiniteNumbers(
                bucketSummaries.map(
                  (bucket) => bucket.quantityTotal ?? Number.NaN,
                ),
              )
            : null;

        return {
          bucketDays,
          bucketStart,
          batchCount: batchCount ?? 0,
          quantity,
        };
      },
    );
    const periodTotalOutput = sumFiniteNumbers(
      buckets.map((bucket) => bucket.quantity ?? Number.NaN),
    );
    const useQuantity =
      units.length === 1 &&
      allHaveUnit &&
      completedCount !== null &&
      quantityCount === completedCount &&
      periodTotalOutput !== null;
    const points = buckets.map(
      ({ bucketDays, bucketStart, batchCount, quantity }, bucketIndex) => {
        const value = useQuantity ? (quantity ?? 0) : batchCount;
        const fullStartLabel = bucketStart.toLocaleDateString("tr-TR", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        });
        const bucketEnd = new Date(bucketDays[bucketDays.length - 1]);
        bucketEnd.setHours(23, 59, 59, 999);
        const fullEndLabel = bucketEnd.toLocaleDateString("tr-TR", {
          day: "2-digit",
          month: "long",
          year: "numeric",
        });

        return {
          key: dayKey(bucketStart),
          label:
            periodDays === 7 ||
            periodDays === 90 ||
            bucketIndex % 5 === 0 ||
            bucketIndex === Math.ceil(days.length / bucketSize) - 1
              ? periodDays === 7
                ? bucketStart.toLocaleDateString("en-US", { weekday: "short" })
                : bucketStart.toLocaleDateString("tr-TR", {
                    day: "2-digit",
                    month: "short",
                  })
              : "",
          value,
          accessibleLabel:
            bucketDays.length > 1
              ? `${fullStartLabel} – ${fullEndLabel}`
              : fullStartLabel,
        };
      },
    );

    const maxValue = Math.max(...points.map((point) => point.value), 0);
    const periodTotal = useQuantity
      ? (periodTotalOutput ?? 0)
      : (completedCount ?? 0);

    return {
      points,
      maxValue,
      periodTotal,
      useQuantity,
      unit: useQuantity ? units[0] : null,
      completedCount: completedCount ?? 0,
    };
  }, [completedByDay, periodDays]);

  return (
    <section className="min-h-full bg-[#09090b] p-6 text-white lg:p-8">
      <div className="mb-8 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
            <span>Factory OS</span>
            <span className="text-zinc-700">/</span>
            <span className="text-blue-400">Overview</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Factory Overview
          </h1>
          <p className="mt-2 text-sm text-zinc-500">
            Real-time operational overview of your production facility.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setRefreshKey((current) => current + 1)}
            disabled={dashboardRefreshing}
            aria-busy={dashboardRefreshing}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            <svg
              aria-hidden="true"
              className={dashboardRefreshing ? "motion-safe:animate-spin" : ""}
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M20 7v5h-5" />
              <path d="M4.9 9A8 8 0 0 1 19 7l1 5M4 12v5h5" />
              <path d="M5 17a8 8 0 0 0 14.1-2" />
            </svg>
            <span aria-live="polite">
              {dashboardRefreshing ? "Refreshing…" : "Refresh data"}
            </span>
          </button>
          <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-xs text-zinc-400">
            <StatusDot
              status={
                dashboardRefreshing || productionError || statsError
                  ? "warning"
                  : "good"
              }
            />
            {dashboardRefreshing
              ? "Refreshing dashboard data"
              : productionError || statsError
                ? "Some data could not be loaded"
                : "Data loaded"}
          </div>
          <span className="rounded-lg border border-zinc-800 bg-zinc-900 px-4 py-2 text-sm font-medium text-zinc-300">
            Today
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="group rounded-xl border border-zinc-800 bg-[#111113] p-5 transition hover:border-zinc-700">
          <div className="flex items-start justify-between">
            <p className="text-sm text-zinc-500">Production Output</p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-blue-400">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M3 21h18" />
                <path d="M5 21V9l7-4 7 4v12" />
                <path d="M9 21v-6h6v6" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {showProductionLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : productionError ? (
              <p className="text-sm text-red-400">
                Could not load production data.
              </p>
            ) : todayOutput.count === 0 ? (
              <>
                <p className="text-3xl font-semibold tracking-tight">—</p>
                <p className="mt-1 text-xs text-zinc-600">
                  No batches completed today
                </p>
              </>
            ) : todayOutput.canSum ? (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {todayOutput.total}
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  {todayOutput.units[0]} completed today
                </p>
              </>
            ) : (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {todayOutput.count}
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Batches completed today (mixed units)
                </p>
              </>
            )}
          </div>
        </div>

        <div className="group rounded-xl border border-zinc-800 bg-[#111113] p-5 transition hover:border-zinc-700">
          <div className="flex items-start justify-between">
            <p className="text-sm text-zinc-500">Active Batches</p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-blue-400">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M6 3h12" />
                <path d="M6 21h12" />
                <path d="M7 3v4l5 5-5 5v4" />
                <path d="M17 3v4l-5 5 5 5v4" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {showProductionLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : productionError ? (
              <p className="text-sm text-red-400">
                Could not load production data.
              </p>
            ) : (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {activeBatchCount}
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Currently in production
                </p>
              </>
            )}
          </div>
        </div>

        <div className="group rounded-xl border border-zinc-800 bg-[#111113] p-5 transition hover:border-zinc-700">
          <div className="flex items-start justify-between">
            <p className="text-sm text-zinc-500">Raw Materials</p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-blue-400">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M4 7h16" />
                <path d="M4 12h16" />
                <path d="M4 17h16" />
                <circle cx="7" cy="7" r="1" />
                <circle cx="7" cy="12" r="1" />
                <circle cx="7" cy="17" r="1" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {showInitialStatsLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : statsError ? (
              <p className="text-sm text-red-400">
                Could not load inventory data.
              </p>
            ) : (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {totalMaterials}
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Materials in inventory
                </p>
              </>
            )}
          </div>
        </div>

        <div className="group rounded-xl border border-zinc-800 bg-[#111113] p-5 transition hover:border-zinc-700">
          <div className="flex items-start justify-between">
            <p className="text-sm text-zinc-500">Low Stock</p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-blue-400">
              <svg
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M12 3v18" />
                <path d="M5 12h14" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {showInitialStatsLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : statsError ? (
              <p className="text-sm text-red-400">
                Could not load inventory data.
              </p>
            ) : (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {lowStock}
                </p>
                <p className="mt-1 text-xs text-zinc-600">
                  Below minimum stock
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1.65fr)_minmax(320px,0.75fr)]">
        <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
          <div className="flex items-start justify-between border-b border-zinc-800 p-6">
            <div>
              <p className="text-lg font-semibold">Production Performance</p>
              <p className="mt-1 text-sm text-zinc-500">
                Completed output over the last {periodDays} days
              </p>
            </div>
            <div className="flex flex-col items-end gap-4 sm:flex-row sm:items-center">
              <label className="sr-only" htmlFor="dashboard-period">
                Production performance date range
              </label>
              <select
                id="dashboard-period"
                value={periodDays}
                disabled={productionExporting}
                onChange={(event) => {
                  setPeriodChanging(true);
                  setPeriodDays(Number(event.target.value) as 7 | 30 | 90);
                }}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs text-zinc-200 outline-none focus:border-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value={7}>Last 7 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>
              <div className="flex items-center gap-5 text-xs text-zinc-500">
                <span className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-blue-500" />
                  {periodPerformance.useQuantity
                    ? "Output"
                    : "Completed batches"}
                </span>
              </div>
              <button
                type="button"
                onClick={exportProductionPeriod}
                disabled={
                  productionLoading ||
                  productionExporting ||
                  periodPerformance.completedCount === 0
                }
                className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {productionExporting
                  ? productionExportProgress?.total
                    ? `Exporting ${productionExportProgress.completed} of ${productionExportProgress.total} batches…`
                    : "Preparing export…"
                  : `Export ${periodPerformance.completedCount} batches`}
              </button>
            </div>
          </div>

          {productionExportError && (
            <p
              role="alert"
              className="border-b border-zinc-800 px-6 py-2 text-xs text-red-400"
            >
              {productionExportError}
            </p>
          )}

          <div className="p-6">
            {showProductionLoading ? (
              <p className="py-16 text-center text-sm text-zinc-500">
                Loading production performance...
              </p>
            ) : productionError ? (
              <p className="py-16 text-center text-sm text-red-400">
                Production performance could not be loaded.
              </p>
            ) : periodPerformance.completedCount === 0 ? (
              <p className="py-16 text-center text-sm text-zinc-500">
                No completed production in the last {periodDays} days.
              </p>
            ) : (
              <>
                <div className="mb-5 flex items-end justify-between">
                  <div>
                    <p className="text-2xl font-semibold">
                      {periodPerformance.useQuantity
                        ? `${periodPerformance.periodTotal} ${periodPerformance.unit}`
                        : periodPerformance.periodTotal}
                    </p>
                    <p className="mt-1 text-xs text-zinc-600">
                      {periodPerformance.useQuantity
                        ? `Total completed in ${periodDays} days`
                        : `Completed batches in ${periodDays} days`}
                    </p>
                  </div>
                </div>

                <div aria-hidden="true" className="relative h-64">
                  <div className="absolute inset-0 flex flex-col justify-between">
                    {[100, 75, 50, 25, 0].map((value) => (
                      <div key={value} className="flex items-center gap-3">
                        <span className="w-8 text-right text-[10px] text-zinc-700">
                          {periodPerformance.maxValue === 0
                            ? value === 0
                              ? "0"
                              : ""
                            : Math.round(
                                (periodPerformance.maxValue * value) / 100,
                              )}
                        </span>
                        <div className="h-px flex-1 bg-zinc-800/70" />
                      </div>
                    ))}
                  </div>

                  <div className="absolute bottom-7 left-11 right-0 top-3 flex items-end justify-between gap-4">
                    {periodPerformance.points.map((point) => (
                      <div
                        key={point.key}
                        className="flex h-full flex-1 items-end justify-center"
                      >
                        <div
                          className="w-full max-w-12 rounded-t-md bg-blue-500/80 transition hover:bg-blue-400"
                          style={{
                            height:
                              periodPerformance.maxValue === 0
                                ? "0%"
                                : `${Math.max(
                                    (point.value / periodPerformance.maxValue) *
                                      100,
                                    point.value > 0 ? 6 : 0,
                                  )}%`,
                          }}
                          title={`${point.label}: ${point.value}`}
                        />
                      </div>
                    ))}
                  </div>

                  <div className="absolute bottom-0 left-11 right-0 flex justify-between text-[10px] text-zinc-600">
                    {periodPerformance.points.map((point) => (
                      <span key={point.key}>{point.label}</span>
                    ))}
                  </div>
                </div>

                <table className="sr-only">
                  <caption>
                    Production performance for the last {periodDays} days, by
                    date.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Period</th>
                      <th scope="col">
                        {periodPerformance.useQuantity
                          ? `Output (${periodPerformance.unit})`
                          : "Completed batches"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {periodPerformance.points.map((point) => (
                      <tr key={point.key}>
                        <th scope="row">{point.accessibleLabel}</th>
                        <td>
                          {point.value.toLocaleString("tr-TR")}
                          {periodPerformance.useQuantity
                            ? ` ${periodPerformance.unit}`
                            : ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-blue-500/20 bg-gradient-to-b from-blue-500/[0.07] to-[#111113]">
          <div className="border-b border-blue-500/10 p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-lg font-semibold">Atlas Intelligence</p>
                <p className="mt-1 text-sm text-zinc-500">
                  Operational insights
                </p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
                AI
              </div>
            </div>
          </div>

          <div className="space-y-3 p-6">
            <div className="rounded-lg border border-amber-500/10 bg-amber-500/[0.04] p-4">
              <div className="flex gap-3">
                <StatusDot
                  status={statsUnknown || lowStock > 0 ? "warning" : "good"}
                />
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    Inventory status
                  </p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    {showInitialStatsLoading
                      ? "Loading inventory status..."
                      : statsError
                        ? "Inventory status could not be loaded."
                        : lowStock > 0
                          ? `${lowStock} materials are below the minimum stock level.`
                          : "No materials are currently below the minimum stock level."}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex gap-3">
                <StatusDot
                  status={
                    statsUnknown || pendingAnalysis > 0 ? "warning" : "good"
                  }
                />
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    Analysis status
                  </p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    {showInitialStatsLoading
                      ? "Loading..."
                      : statsError
                        ? "Analysis status could not be loaded."
                        : `${pendingAnalysis} materials are waiting for analysis.`}
                  </p>
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
              <div className="flex gap-3">
                <StatusDot
                  status={statsUnknown || coaMissing > 0 ? "warning" : "good"}
                />
                <div>
                  <p className="text-sm font-medium text-zinc-200">
                    COA status
                  </p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    {showInitialStatsLoading
                      ? "Loading..."
                      : statsError
                        ? "COA status could not be loaded."
                        : `${coaMissing} materials have pending COA.`}
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="border-t border-blue-500/10 p-5">
            <Link
              href="/quality"
              className="flex w-full items-center justify-between text-sm font-medium text-blue-400 transition hover:text-blue-300"
            >
              View all insights
              <ArrowRight />
            </Link>
          </div>
        </div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
        <div className="rounded-xl border border-zinc-800 bg-[#111113]">
          <div className="border-b border-zinc-800 p-6">
            <p className="text-lg font-semibold">Factory Status</p>
            <p className="mt-1 text-sm text-zinc-500">
              Current operational state
            </p>
          </div>

          <div className="divide-y divide-zinc-800">
            {[
              [
                "Production",
                showProductionLoading
                  ? "Loading..."
                  : productionError
                    ? "Unavailable"
                    : activeBatchCount > 0
                      ? `${activeBatchCount} in progress`
                      : "No active batches",
                productionError
                  ? "warning"
                  : activeBatchCount > 0
                    ? "good"
                    : "warning",
              ],
              [
                "Quality",
                showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Unavailable"
                    : pendingAnalysis > 0
                      ? `${pendingAnalysis} pending analyses`
                      : "No pending analyses",
                pendingAnalysis > 0 || statsError ? "warning" : "good",
              ],
              [
                "Warehouse",
                showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Unavailable"
                    : lowStock > 0
                      ? `${lowStock} alerts`
                      : "No stock alerts",
                lowStock > 0 || statsError ? "warning" : "good",
              ],
              [
                "Traceability",
                showProductionLoading || showInitialStatsLoading
                  ? "Checking lot links..."
                  : productionError || statsError
                    ? "Unavailable"
                    : "Lot-to-production history ready",
                productionError || statsError ? "warning" : "good",
              ],
            ].map(([name, state, status]) => (
              <div
                key={name}
                className="flex items-center justify-between px-6 py-4"
              >
                <div className="flex items-center gap-3">
                  <StatusDot
                    status={status as "good" | "warning" | "critical"}
                  />
                  <span className="text-sm text-zinc-300">{name}</span>
                </div>
                <span className="text-xs text-zinc-500">{state}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-[#111113]">
          <div className="flex items-center justify-between border-b border-zinc-800 p-6">
            <div>
              <p className="text-lg font-semibold">Recent Production</p>
              <p className="mt-1 text-sm text-zinc-500">
                Open a batch to review its details
              </p>
            </div>
            <Link
              href="/production"
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              View all
            </Link>
          </div>

          {showProductionLoading ? (
            <p className="px-6 py-10 text-sm text-zinc-500">
              Loading recent production...
            </p>
          ) : productionError ? (
            <p className="px-6 py-10 text-sm text-red-400">
              Recent production could not be loaded.
            </p>
          ) : recentBatches.length === 0 ? (
            <p className="px-6 py-10 text-sm text-zinc-500">
              No production batches yet.
            </p>
          ) : (
            <div className="divide-y divide-zinc-800">
              {recentBatches.map((batch) => (
                <Link
                  key={batch.id}
                  href={`/production/${batch.id}`}
                  aria-label={`Open production batch ${batch.batchNo}, ${batch.productName}`}
                  className="grid grid-cols-[1fr_1.4fr_0.7fr_0.7fr] items-center gap-3 px-6 py-4 transition hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
                >
                  <div>
                    <p className="text-sm font-medium">{batch.batchNo}</p>
                    <p className="mt-1 text-[11px] text-zinc-600">
                      {formatBatchDate(batch)}
                    </p>
                  </div>
                  <p className="text-sm text-zinc-400">{batch.productName}</p>
                  <p className="text-sm text-zinc-400">
                    {batch.status === "COMPLETED" &&
                    batch.actualQuantity === null ? (
                      <span
                        className="text-xs font-medium text-amber-300"
                        title="This completed batch has no recorded actual output quantity."
                      >
                        Missing record
                      </span>
                    ) : (
                      displayQuantity(
                        batch.status === "COMPLETED"
                          ? batch.actualQuantity
                          : batch.plannedQuantity,
                        batch.unit,
                      )
                    )}
                  </p>
                  <span
                    className={`text-xs ${
                      batch.status === "IN_PROGRESS"
                        ? "text-emerald-400"
                        : batch.status === "COMPLETED"
                          ? "text-blue-400"
                          : batch.status === "CANCELLED"
                            ? "text-red-400"
                            : "text-zinc-400"
                    }`}
                  >
                    {formatStatus(batch.status)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-zinc-800 bg-[#111113]">
        <div className="flex items-center justify-between border-b border-zinc-800 p-6">
          <div>
            <p className="text-lg font-semibold">Critical Alerts</p>
            <p className="mt-1 text-sm text-zinc-500">
              Items requiring operational attention
            </p>
          </div>
          <span className="rounded-full bg-red-500/10 px-3 py-1 text-xs font-medium text-red-400">
            {showInitialStatsLoading
              ? "..."
              : statsError
                ? "Unavailable"
                : `${Number(lowStock > 0) + Number(coaMissing > 0) + Number(expiredCoa > 0) + Number(expiringCoa > 0) + Number(missingExpiryCoa > 0)} alert types`}
          </span>
        </div>

        <div className="grid grid-cols-1 divide-y divide-zinc-800 md:grid-cols-2 md:divide-x md:divide-y-0">
          <Link
            href="/warehouse?lowStock=true"
            className="flex items-center gap-4 p-5 transition hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
          >
            <StatusDot
              status={statsUnknown || lowStock > 0 ? "warning" : "good"}
            />
            <div>
              <p className="text-sm font-medium text-zinc-200">
                Materials below threshold
              </p>
              <p className="mt-1 text-xs text-zinc-600">
                {showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load stock alerts."
                    : `${lowStock} materials require replenishment`}
              </p>
            </div>
            <ArrowRight />
          </Link>

          <Link
            href="/quality?coaStatus=PENDING"
            className="flex items-center gap-4 p-5 transition hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
          >
            <StatusDot
              status={statsUnknown || coaMissing > 0 ? "warning" : "good"}
            />
            <div>
              <p className="text-sm font-medium text-zinc-200">Pending COA</p>
              <p className="mt-1 text-xs text-zinc-600">
                {showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load COA alerts."
                    : `${coaMissing} materials have pending COA`}
              </p>
            </div>
            <ArrowRight />
          </Link>

          <Link
            href="/quality?coaExpiry=EXPIRED"
            className="flex items-center gap-4 border-t-0 p-5 transition hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 md:border-t md:border-zinc-800"
          >
            <StatusDot
              status={
                statsUnknown ? "warning" : expiredCoa > 0 ? "critical" : "good"
              }
            />
            <div>
              <p className="text-sm font-medium text-zinc-200">Expired COA</p>
              <p className="mt-1 text-xs text-zinc-600">
                {showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load COA alerts."
                    : `${expiredCoa} lots have expired certificates`}
              </p>
            </div>
            <ArrowRight />
          </Link>

          <Link
            href="/quality?coaExpiry=EXPIRING_SOON"
            className="flex items-center gap-4 border-t-0 p-5 transition hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 md:border-t md:border-zinc-800"
          >
            <StatusDot
              status={statsUnknown || expiringCoa > 0 ? "warning" : "good"}
            />
            <div>
              <p className="text-sm font-medium text-zinc-200">
                COA expiring soon
              </p>
              <p className="mt-1 text-xs text-zinc-600">
                {showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load COA alerts."
                    : `${expiringCoa} lots expire within 30 days`}
              </p>
            </div>
            <ArrowRight />
          </Link>

          <Link
            href="/quality?coaExpiry=MISSING_EXPIRY"
            className="flex items-center gap-4 border-t-0 p-5 transition hover:bg-zinc-900/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 md:border-t md:border-zinc-800"
          >
            <StatusDot
              status={statsUnknown || missingExpiryCoa > 0 ? "warning" : "good"}
            />
            <div>
              <p className="text-sm font-medium text-zinc-200">
                COA expiry date missing
              </p>
              <p className="mt-1 text-xs text-zinc-600">
                {showInitialStatsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load COA alerts."
                    : `${missingExpiryCoa} lots have no expiry date on the latest COA`}
              </p>
            </div>
            <ArrowRight />
          </Link>
        </div>
      </div>
    </section>
  );
}
