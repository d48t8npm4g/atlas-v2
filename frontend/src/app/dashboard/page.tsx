"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import { getRawMaterialDashboardStats } from "@/app/raw-materials/services/rawMaterialService";
import { API_BASE_URL, apiFetch } from "@/lib/api";

const PRODUCTION_API_URL = `${API_BASE_URL}/production-batches`;

type DashboardStats = {
  totalMaterials: number;
  lowStock: number;
  pendingAnalysis: number;
  coaMissing: number;
};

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
}

function StatusDot({
  status,
}: {
  status: "good" | "warning" | "critical";
}) {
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
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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

function uniqueUnits(batches: ProductionBatch[]) {
  return Array.from(
    new Set(
      batches
        .map((batch) => batch.unit?.trim() || "")
        .filter((unit) => unit.length > 0),
    ),
  );
}

function lastSevenDays() {
  const today = startOfDay(new Date());
  const days: Date[] = [];

  for (let offset = 6; offset >= 0; offset -= 1) {
    const day = new Date(today);
    day.setDate(today.getDate() - offset);
    days.push(day);
  }

  return days;
}

export default function DashboardPage() {
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);

  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [productionError, setProductionError] = useState<string | null>(null);
  const [productionLoading, setProductionLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadDashboardData() {
      try {
        setStatsLoading(true);
        setStatsError(null);

        const result = await getRawMaterialDashboardStats();

        if (!active) {
          return;
        }

        setDashboardStats(result);
      } catch (error) {
        console.error("Dashboard data loading error:", error);

        if (!active) {
          return;
        }

        setDashboardStats(null);
        setStatsError("Raw material statistics could not be loaded.");
      } finally {
        if (active) {
          setStatsLoading(false);
        }
      }
    }

    loadDashboardData();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;

    async function loadProductionBatches() {
      try {
        setProductionLoading(true);
        setProductionError(null);

        const response = await apiFetch(PRODUCTION_API_URL, {
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error("Production batches could not be loaded.");
        }

        const data = await response.json();

        if (!active) {
          return;
        }

        if (!Array.isArray(data)) {
          throw new Error("Invalid production batches response format.");
        }

        setBatches(data);
      } catch (error) {
        console.error("Dashboard production loading error:", error);

        if (!active) {
          return;
        }

        setBatches([]);
        setProductionError(
          error instanceof Error
            ? error.message
            : "Production batches could not be loaded.",
        );
      } finally {
        if (active) {
          setProductionLoading(false);
        }
      }
    }

    loadProductionBatches();

    return () => {
      active = false;
    };
  }, []);

  const totalMaterials = dashboardStats?.totalMaterials ?? 0;
  const lowStock = dashboardStats?.lowStock ?? 0;
  const pendingAnalysis = dashboardStats?.pendingAnalysis ?? 0;
  const coaMissing = dashboardStats?.coaMissing ?? 0;

  const activeBatchCount = useMemo(
    () => batches.filter((batch) => batch.status === "IN_PROGRESS").length,
    [batches],
  );

  const recentBatches = useMemo(() => batches.slice(0, 5), [batches]);

  const todayOutput = useMemo(() => {
    const today = startOfDay(new Date());

    const completedToday = batches.filter((batch) => {
      if (batch.status !== "COMPLETED") {
        return false;
      }

      const completedAt = parseDate(batch.completedAt);

      if (!completedAt) {
        return false;
      }

      return dayKey(completedAt) === dayKey(today);
    });

    const units = uniqueUnits(completedToday);
    const quantities = completedToday
      .map((batch) => batch.actualQuantity)
      .filter((quantity): quantity is number =>
        quantity !== null && Number.isFinite(quantity),
      );

    return {
      count: completedToday.length,
      units,
      canSum: units.length === 1 && quantities.length === completedToday.length,
      total: quantities.reduce((sum, quantity) => sum + quantity, 0),
    };
  }, [batches]);

  const weeklyPerformance = useMemo(() => {
    const days = lastSevenDays();
    const weekStart = days[0];
    const weekEnd = new Date(days[days.length - 1]);
    weekEnd.setHours(23, 59, 59, 999);

    const completedThisWeek = batches.filter((batch) => {
      if (batch.status !== "COMPLETED") {
        return false;
      }

      const completedAt = parseDate(batch.completedAt);

      if (!completedAt) {
        return false;
      }

      return completedAt >= weekStart && completedAt <= weekEnd;
    });

    const units = uniqueUnits(completedThisWeek);
    const useQuantity =
      units.length === 1 &&
      completedThisWeek.every(
        (batch) =>
          batch.actualQuantity !== null &&
          Number.isFinite(batch.actualQuantity),
      );

    const points = days.map((day) => {
      const key = dayKey(day);
      const dayBatches = completedThisWeek.filter((batch) => {
        const completedAt = parseDate(batch.completedAt);
        return completedAt ? dayKey(completedAt) === key : false;
      });

      const value = useQuantity
        ? dayBatches.reduce(
            (sum, batch) => sum + (batch.actualQuantity ?? 0),
            0,
          )
        : dayBatches.length;

      return {
        key,
        label: day.toLocaleDateString("en-US", { weekday: "short" }),
        value,
      };
    });

    const maxValue = Math.max(...points.map((point) => point.value), 0);
    const weekTotal = points.reduce((sum, point) => sum + point.value, 0);

    return {
      points,
      maxValue,
      weekTotal,
      useQuantity,
      unit: useQuantity ? units[0] : null,
      completedCount: completedThisWeek.length,
    };
  }, [batches]);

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

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-full border border-zinc-800 bg-zinc-900/70 px-4 py-2 text-xs text-zinc-400">
            <StatusDot status={productionError || statsError ? "warning" : "good"} />
            {productionError || statsError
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
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M3 21h18" />
                <path d="M5 21V9l7-4 7 4v12" />
                <path d="M9 21v-6h6v6" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {productionLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : productionError ? (
              <p className="text-sm text-red-400">Could not load production data.</p>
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
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M6 3h12" />
                <path d="M6 21h12" />
                <path d="M7 3v4l5 5-5 5v4" />
                <path d="M17 3v4l-5 5 5 5v4" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {productionLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : productionError ? (
              <p className="text-sm text-red-400">Could not load production data.</p>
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
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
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
            {statsLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : statsError ? (
              <p className="text-sm text-red-400">Could not load inventory data.</p>
            ) : (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {totalMaterials}
                </p>
                <p className="mt-1 text-xs text-zinc-600">Materials in inventory</p>
              </>
            )}
          </div>
        </div>

        <div className="group rounded-xl border border-zinc-800 bg-[#111113] p-5 transition hover:border-zinc-700">
          <div className="flex items-start justify-between">
            <p className="text-sm text-zinc-500">Low Stock</p>
            <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-2 text-blue-400">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M12 3v18" />
                <path d="M5 12h14" />
              </svg>
            </div>
          </div>
          <div className="mt-6">
            {statsLoading ? (
              <p className="text-3xl font-semibold tracking-tight">...</p>
            ) : statsError ? (
              <p className="text-sm text-red-400">Could not load inventory data.</p>
            ) : (
              <>
                <p className="text-3xl font-semibold tracking-tight">
                  {lowStock}
                </p>
                <p className="mt-1 text-xs text-zinc-600">Below minimum stock</p>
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
                Completed output over the last 7 days
              </p>
            </div>
            <div className="flex items-center gap-5 text-xs text-zinc-500">
              <span className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-blue-500" />
                {weeklyPerformance.useQuantity ? "Output" : "Completed batches"}
              </span>
            </div>
          </div>

          <div className="p-6">
            {productionLoading ? (
              <p className="py-16 text-center text-sm text-zinc-500">
                Loading production performance...
              </p>
            ) : productionError ? (
              <p className="py-16 text-center text-sm text-red-400">
                Production performance could not be loaded.
              </p>
            ) : weeklyPerformance.completedCount === 0 ? (
              <p className="py-16 text-center text-sm text-zinc-500">
                No completed production in the last 7 days.
              </p>
            ) : (
              <>
                <div className="mb-5 flex items-end justify-between">
                  <div>
                    <p className="text-2xl font-semibold">
                      {weeklyPerformance.useQuantity
                        ? `${weeklyPerformance.weekTotal} ${weeklyPerformance.unit}`
                        : weeklyPerformance.weekTotal}
                    </p>
                    <p className="mt-1 text-xs text-zinc-600">
                      {weeklyPerformance.useQuantity
                        ? "Total completed this week"
                        : "Completed batches this week"}
                    </p>
                  </div>
                </div>

                <div className="relative h-64">
                  <div className="absolute inset-0 flex flex-col justify-between">
                    {[100, 75, 50, 25, 0].map((value) => (
                      <div key={value} className="flex items-center gap-3">
                        <span className="w-8 text-right text-[10px] text-zinc-700">
                          {weeklyPerformance.maxValue === 0
                            ? value === 0
                              ? "0"
                              : ""
                            : Math.round(
                                (weeklyPerformance.maxValue * value) / 100,
                              )}
                        </span>
                        <div className="h-px flex-1 bg-zinc-800/70" />
                      </div>
                    ))}
                  </div>

                  <div className="absolute bottom-7 left-11 right-0 top-3 flex items-end justify-between gap-4">
                    {weeklyPerformance.points.map((point) => (
                      <div
                        key={point.key}
                        className="flex h-full flex-1 items-end justify-center"
                      >
                        <div
                          className="w-full max-w-12 rounded-t-md bg-blue-500/80 transition hover:bg-blue-400"
                          style={{
                            height:
                              weeklyPerformance.maxValue === 0
                                ? "0%"
                                : `${Math.max(
                                    (point.value / weeklyPerformance.maxValue) *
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
                    {weeklyPerformance.points.map((point) => (
                      <span key={point.key}>{point.label}</span>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-blue-500/20 bg-gradient-to-b from-blue-500/[0.07] to-[#111113]">
          <div className="border-b border-blue-500/10 p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-lg font-semibold">Atlas Intelligence</p>
                <p className="mt-1 text-sm text-zinc-500">Operational insights</p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
                AI
              </div>
            </div>
          </div>

          <div className="space-y-3 p-6">
            <div className="rounded-lg border border-amber-500/10 bg-amber-500/[0.04] p-4">
              <div className="flex gap-3">
                <StatusDot status={lowStock > 0 ? "warning" : "good"} />
                <div>
                  <p className="text-sm font-medium text-zinc-200">Inventory status</p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    {statsLoading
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
                <StatusDot status={pendingAnalysis > 0 ? "warning" : "good"} />
                <div>
                  <p className="text-sm font-medium text-zinc-200">Analysis status</p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    {statsLoading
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
                <StatusDot status={coaMissing > 0 ? "warning" : "good"} />
                <div>
                  <p className="text-sm font-medium text-zinc-200">COA status</p>
                  <p className="mt-1 text-xs leading-5 text-zinc-500">
                    {statsLoading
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
            <p className="mt-1 text-sm text-zinc-500">Current operational state</p>
          </div>

          <div className="divide-y divide-zinc-800">
            {[
              [
                "Production",
                productionLoading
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
                statsLoading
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
                statsLoading
                  ? "Loading..."
                  : statsError
                    ? "Unavailable"
                    : lowStock > 0
                      ? `${lowStock} alerts`
                      : "No stock alerts",
                lowStock > 0 || statsError ? "warning" : "good",
              ],
              ["Traceability", "Not available", "warning"],
            ].map(([name, state, status]) => (
              <div key={name} className="flex items-center justify-between px-6 py-4">
                <div className="flex items-center gap-3">
                  <StatusDot status={status as "good" | "warning" | "critical"} />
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
              <p className="mt-1 text-sm text-zinc-500">Latest batch activity</p>
            </div>
            <Link
              href="/production"
              className="text-xs font-medium text-blue-400 hover:text-blue-300"
            >
              View all
            </Link>
          </div>

          {productionLoading ? (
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
                <div
                  key={batch.id}
                  className="grid grid-cols-[1fr_1.4fr_0.7fr_0.7fr] items-center gap-3 px-6 py-4"
                >
                  <div>
                    <p className="text-sm font-medium">{batch.batchNo}</p>
                    <p className="mt-1 text-[11px] text-zinc-600">
                      {formatBatchDate(batch)}
                    </p>
                  </div>
                  <p className="text-sm text-zinc-400">{batch.productName}</p>
                  <p className="text-sm text-zinc-400">
                    {displayQuantity(
                      batch.status === "COMPLETED"
                        ? batch.actualQuantity
                        : batch.plannedQuantity,
                      batch.unit,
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
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 rounded-xl border border-zinc-800 bg-[#111113]">
        <div className="flex items-center justify-between border-b border-zinc-800 p-6">
          <div>
            <p className="text-lg font-semibold">Critical Alerts</p>
            <p className="mt-1 text-sm text-zinc-500">Items requiring operational attention</p>
          </div>
          <span className="rounded-full bg-red-500/10 px-3 py-1 text-xs font-medium text-red-400">
            {statsLoading ? "..." : `${lowStock + (coaMissing > 0 ? 1 : 0)} active`}
          </span>
        </div>

        <div className="grid grid-cols-1 divide-y divide-zinc-800 md:grid-cols-2 md:divide-x md:divide-y-0">
          <div className="flex items-center gap-4 p-5">
            <StatusDot status={lowStock > 0 ? "warning" : "good"} />
            <div>
              <p className="text-sm font-medium text-zinc-200">Materials below threshold</p>
              <p className="mt-1 text-xs text-zinc-600">
                {statsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load stock alerts."
                    : `${lowStock} materials require replenishment`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 p-5">
            <StatusDot status={coaMissing > 0 ? "warning" : "good"} />
            <div>
              <p className="text-sm font-medium text-zinc-200">Pending COA</p>
              <p className="mt-1 text-xs text-zinc-600">
                {statsLoading
                  ? "Loading..."
                  : statsError
                    ? "Could not load COA alerts."
                    : `${coaMissing} materials have pending COA`}
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
