"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

import {
  getRawMaterialDashboardStats,
  RawMaterialDashboardStats,
} from "@/app/raw-materials/services/rawMaterialService";

export default function AiAssistantPage() {
  const [stats, setStats] = useState<RawMaterialDashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadStats() {
      try {
        setLoading(true);
        setError(null);

        const result = await getRawMaterialDashboardStats(controller.signal);

        if (cancelled) {
          return;
        }

        setStats(result);
      } catch (err) {
        if (cancelled) {
          return;
        }

        setStats(null);
        setError(
          err instanceof Error
            ? err.message
            : "Operational snapshot could not be loaded.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadStats();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadKey]);

  const insights = stats
    ? [
        {
          title: "Replenish low-stock lots",
          description: "Review active lots at or below the current low-stock threshold.",
          count: stats.lowStock,
          href: "/warehouse?lowStock=true",
          tone: "red" as const,
        },
        {
          title: "Complete incoming analyses",
          description: "Open lots whose analysis is still waiting.",
          count: stats.pendingAnalysis,
          href: "/quality?analysisStatus=WAITING",
          tone: "amber" as const,
        },
        {
          title: "Review pending COA documents",
          description: "Check certificates that still need quality approval.",
          count: stats.coaMissing,
          href: "/quality?coaStatus=PENDING",
          tone: "amber" as const,
        },
        {
          title: "Resolve expired COAs",
          description: "Expired certificates can prevent a lot from being released for use.",
          count: stats.expiredCoa,
          href: "/quality?coaExpiry=EXPIRED",
          tone: "red" as const,
        },
        {
          title: "Review COAs expiring soon",
          description: "These certificates expire within the next 30 days.",
          count: stats.expiringCoa,
          href: "/quality?coaExpiry=EXPIRING_SOON",
          tone: "amber" as const,
        },
        {
          title: "Complete missing expiry dates",
          description: "The latest COA exists, but its expiry date is not recorded.",
          count: stats.missingExpiryCoa,
          href: "/quality?coaExpiry=MISSING_EXPIRY",
          tone: "amber" as const,
        },
      ].filter((item) => item.count > 0)
    : [];

  const toneClasses = {
    red: "border-red-500/20 bg-red-500/[0.04] text-red-300",
    amber: "border-amber-500/20 bg-amber-500/[0.04] text-amber-300",
  } as const;

  return (
    <section className="min-h-full bg-[#09090b] text-white">
      <div className="mb-8 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
            <span>Factory OS</span>
            <span className="text-zinc-700">/</span>
            <span className="text-blue-400">AI Assistant</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            AI Assistant
          </h1>
          <p className="mt-2 text-sm text-zinc-500">
            Operational guidance from current inventory and quality data.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm text-zinc-500">Connection status</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-amber-400">
              Not connected
            </p>
            <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-500">
              An AI language model is not connected. The follow-ups below are
              transparent rule-based checks from Atlas data, not generated answers.
            </p>
          </div>
          <span className="inline-flex w-fit rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-400">
            Offline
          </span>
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
        <div className="border-b border-zinc-800 px-6 py-5">
          <p className="text-lg font-semibold">Operational snapshot</p>
          <p className="mt-1 text-sm text-zinc-500">
            Inventory counts from the existing dashboard API. These figures are
            not generated by an assistant.
          </p>
        </div>

        {loading ? (
          <p className="px-6 py-12 text-center text-sm text-zinc-500">
            Loading operational snapshot...
          </p>
        ) : error ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-red-400">
              Operational snapshot unavailable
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
        ) : !stats ? (
          <p className="px-6 py-12 text-center text-sm text-zinc-500">
            No operational snapshot is available.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-6 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">Total lots</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight">
                {stats.totalMaterials}
              </p>
              <p className="mt-1 text-xs text-zinc-600">Raw material lots</p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">Low stock</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-red-400">
                {stats.lowStock}
              </p>
              <p className="mt-1 text-xs text-zinc-600">Remaining 20 or below</p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">Pending analysis</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-amber-400">
                {stats.pendingAnalysis}
              </p>
              <p className="mt-1 text-xs text-zinc-600">
                Lots with analysis status WAITING
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">Expired COA</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-red-400">{stats.expiredCoa}</p>
              <p className="mt-1 text-xs text-zinc-600">Latest certificate expired</p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">COA expiring soon</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-amber-400">{stats.expiringCoa}</p>
              <p className="mt-1 text-xs text-zinc-600">Expires within 30 days</p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">Missing expiry date</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-amber-400">{stats.missingExpiryCoa}</p>
              <p className="mt-1 text-xs text-zinc-600">Latest COA has no expiry date</p>
            </div>
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
              <p className="text-sm text-zinc-500">Pending COA</p>
              <p className="mt-4 text-3xl font-semibold tracking-tight text-amber-400">{stats.coaMissing}</p>
              <p className="mt-1 text-xs text-zinc-600">Awaiting quality review</p>
            </div>
          </div>
        )}
      </div>

      {!loading && !error && stats && (
        <section className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
          <div className="border-b border-zinc-800 px-6 py-5">
            <p className="text-lg font-semibold">Recommended follow-ups</p>
            <p className="mt-1 text-sm text-zinc-500">Rule-based checks link to the matching filtered records.</p>
          </div>
          {insights.length === 0 ? (
            <p className="px-6 py-10 text-sm text-emerald-300">No inventory or COA follow-ups are currently flagged.</p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {insights.map((insight) => (
                <li key={insight.title}>
                  <Link href={insight.href} className="flex flex-col gap-3 px-6 py-5 transition hover:bg-zinc-900/70 sm:flex-row sm:items-center sm:justify-between">
                    <span>
                      <span className="block font-medium text-zinc-100">{insight.title}</span>
                      <span className="mt-1 block text-sm text-zinc-500">{insight.description}</span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className={`rounded-full border px-3 py-1 text-sm font-semibold ${toneClasses[insight.tone]}`}>{insight.count}</span>
                      <span className="text-sm text-blue-400">Review →</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </section>
  );
}
