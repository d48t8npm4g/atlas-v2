"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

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

const MATERIAL_PAGE_LIMIT = 25;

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

export default function QualityPage() {
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [meta, setMeta] = useState<RawMaterialsMeta>(EMPTY_META);
  const [page, setPage] = useState(1);
  const [totalMaterials, setTotalMaterials] = useState<number | null>(null);
  const [pendingAnalysis, setPendingAnalysis] = useState<number | null>(null);
  const [pendingCoa, setPendingCoa] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadQuality() {
      try {
        setLoading(true);
        setError(null);

        const [stats, materialsResponse] = await Promise.all([
          getRawMaterialDashboardStats(),
          getRawMaterialsPaginated({
            page,
            limit: MATERIAL_PAGE_LIMIT,
          }),
        ]);

        if (cancelled) {
          return;
        }

        setTotalMaterials(stats.totalMaterials);
        setPendingAnalysis(stats.pendingAnalysis);
        setPendingCoa(stats.coaMissing);
        setMaterials(materialsResponse.data);
        setMeta(materialsResponse.meta);
      } catch (err) {
        if (cancelled) {
          return;
        }

        setMaterials([]);
        setMeta(EMPTY_META);
        setTotalMaterials(null);
        setPendingAnalysis(null);
        setPendingCoa(null);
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
    };
  }, [page, reloadKey]);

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
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
              <p className="text-sm text-zinc-500">Total lots</p>
              {loading ? (
                <p className="mt-4 text-3xl font-semibold tracking-tight">...</p>
              ) : (
                <p className="mt-4 text-3xl font-semibold tracking-tight">
                  {totalMaterials ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-zinc-600">Raw material lots</p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
              <p className="text-sm text-zinc-500">Pending analysis</p>
              {loading ? (
                <p className="mt-4 text-3xl font-semibold tracking-tight">...</p>
              ) : (
                <p className="mt-4 text-3xl font-semibold tracking-tight text-amber-400">
                  {pendingAnalysis ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-zinc-600">
                Lots with analysis status WAITING
              </p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
              <p className="text-sm text-zinc-500">Pending COA</p>
              {loading ? (
                <p className="mt-4 text-3xl font-semibold tracking-tight">...</p>
              ) : (
                <p className="mt-4 text-3xl font-semibold tracking-tight text-amber-400">
                  {pendingCoa ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-zinc-600">
                Lots with COA status PENDING
              </p>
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
                No raw material lots found.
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
                            <StatusBadge
                              text={formatStatus(material.coaStatus)}
                              variant={coaVariant(material.coaStatus)}
                            />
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
              <p className="text-sm text-zinc-500">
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
