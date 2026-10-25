"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import StatusBadge from "@/app/raw-materials/components/StatusBadge";
import {
  getRawMaterialDashboardStats,
  getRawMaterialsPaginated,
} from "@/app/raw-materials/services/rawMaterialService";
import {
  StockMovement,
  StockMovementType,
  getStockMovements,
} from "@/app/raw-materials/services/stockMovementService";
import { RawMaterial, ReleaseStatus } from "@/app/raw-materials/types";

const LOW_STOCK_THRESHOLD = 20;
const MATERIAL_PAGE_LIMIT = 100;
const RECENT_MOVEMENT_LIMIT = 10;

const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  IN: "Stok Girişi",
  OUT: "Stok Çıkışı",
  ADJUSTMENT: "Stok Düzeltme",
  RESERVATION: "Rezervasyon",
  RELEASE: "Rezervasyon İptali / Serbest Bırakma",
};

const MOVEMENT_TYPE_STYLES: Record<StockMovementType, string> = {
  IN: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  OUT: "border-red-500/30 bg-red-500/10 text-red-400",
  ADJUSTMENT: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  RESERVATION: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  RELEASE: "border-violet-500/30 bg-violet-500/10 text-violet-400",
};

interface RecentMovement extends StockMovement {
  lotNo: string;
  materialName: string;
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

function remainingColor(remaining: number) {
  if (remaining <= LOW_STOCK_THRESHOLD) {
    return "text-red-400";
  }

  if (remaining <= 50) {
    return "text-yellow-400";
  }

  return "text-emerald-400";
}

function formatDateTime(date: string) {
  return new Date(date).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function WarehousePage() {
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [totalMaterials, setTotalMaterials] = useState<number | null>(null);
  const [lowStockCount, setLowStockCount] = useState<number | null>(null);
  const [recentMovements, setRecentMovements] = useState<RecentMovement[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [movementsError, setMovementsError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadWarehouse() {
      try {
        setLoading(true);
        setError(null);
        setMovementsError(null);

        const [stats, materialsResponse] = await Promise.all([
          getRawMaterialDashboardStats(),
          getRawMaterialsPaginated({
            page: 1,
            limit: MATERIAL_PAGE_LIMIT,
          }),
        ]);

        if (cancelled) {
          return;
        }

        const loadedMaterials = materialsResponse.data;

        setTotalMaterials(stats.totalMaterials);
        setLowStockCount(stats.lowStock);
        setMaterials(loadedMaterials);

        const movementResults = await Promise.allSettled(
          loadedMaterials.map(async (material) => {
            const movements = await getStockMovements(material.id);

            return movements.map((movement) => ({
              ...movement,
              lotNo: material.lotNo,
              materialName: material.name,
            }));
          }),
        );

        if (cancelled) {
          return;
        }

        const merged: RecentMovement[] = [];
        let failedCount = 0;

        for (const result of movementResults) {
          if (result.status === "fulfilled") {
            merged.push(...result.value);
          } else {
            failedCount += 1;
          }
        }

        merged.sort(
          (a, b) =>
            new Date(b.movementDate).getTime() -
            new Date(a.movementDate).getTime(),
        );

        setRecentMovements(merged.slice(0, RECENT_MOVEMENT_LIMIT));

        if (failedCount > 0 && merged.length === 0) {
          setMovementsError("Stock movements could not be loaded.");
        } else if (failedCount > 0) {
          setMovementsError(
            "Some stock movements could not be loaded.",
          );
        }
      } catch (err) {
        if (cancelled) {
          return;
        }

        setMaterials([]);
        setRecentMovements([]);
        setTotalMaterials(null);
        setLowStockCount(null);
        setError(
          err instanceof Error
            ? err.message
            : "Warehouse data could not be loaded.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    loadWarehouse();

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const lowStockMaterials = useMemo(
    () =>
      materials.filter(
        (material) => material.remaining <= LOW_STOCK_THRESHOLD,
      ),
    [materials],
  );

  return (
    <section className="min-h-full bg-[#09090b] text-white">
      <div className="mb-8 flex flex-col justify-between gap-5 xl:flex-row xl:items-end">
        <div>
          <div className="mb-3 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
            <span>Factory OS</span>
            <span className="text-zinc-700">/</span>
            <span className="text-blue-400">Warehouse</span>
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Warehouse
          </h1>
          <p className="mt-2 text-sm text-zinc-500">
            Inventory levels and recent stock movements by raw material lot.
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-8 text-center">
          <p className="text-sm font-medium text-red-400">
            Warehouse data unavailable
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
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
              <p className="text-sm text-zinc-500">Total raw materials</p>
              {loading ? (
                <p className="mt-4 text-3xl font-semibold tracking-tight">...</p>
              ) : (
                <p className="mt-4 text-3xl font-semibold tracking-tight">
                  {totalMaterials ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-zinc-600">Lots in inventory</p>
            </div>

            <div className="rounded-xl border border-zinc-800 bg-[#111113] p-5">
              <p className="text-sm text-zinc-500">Low stock</p>
              {loading ? (
                <p className="mt-4 text-3xl font-semibold tracking-tight">...</p>
              ) : (
                <p className="mt-4 text-3xl font-semibold tracking-tight text-red-400">
                  {lowStockCount ?? 0}
                </p>
              )}
              <p className="mt-1 text-xs text-zinc-600">
                Remaining {LOW_STOCK_THRESHOLD} or below
              </p>
            </div>
          </div>

          {!loading && lowStockMaterials.length > 0 && (
            <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/[0.04] p-5">
              <p className="text-sm font-semibold text-zinc-200">
                Materials below threshold
              </p>
              <div className="mt-4 flex flex-wrap gap-2">
                {lowStockMaterials.map((material) => (
                  <Link
                    key={material.id}
                    href={`/raw-materials/${material.id}`}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-300 transition hover:border-zinc-600"
                  >
                    <span className="font-mono text-amber-400">
                      {material.lotNo}
                    </span>
                    <span className="ml-2 text-zinc-400">{material.name}</span>
                    <span className="ml-2 text-red-400">
                      {material.remaining} {material.unit}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
            <div className="border-b border-zinc-800 px-6 py-5">
              <p className="text-lg font-semibold">Stock list</p>
              <p className="mt-1 text-sm text-zinc-500">
                Remaining quantity per lot. Units are shown individually and are
                not summed.
              </p>
            </div>

            {loading ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                Loading warehouse inventory...
              </p>
            ) : materials.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                No raw materials in inventory.
              </p>
            ) : (
              <>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[720px]">
                    <thead>
                      <tr className="border-b border-zinc-800 text-left">
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Lot
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Material
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Warehouse
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Remaining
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
                          <td className="px-6 py-4 text-sm text-zinc-400">
                            {material.warehouse || "—"}
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`text-sm font-medium ${remainingColor(material.remaining)}`}
                            >
                              {material.remaining}
                            </span>
                            <span className="ml-1 text-sm text-zinc-500">
                              {material.unit}
                            </span>
                          </td>
                          <td className="px-6 py-4">
                            {material.releaseStatus ? (
                              <StatusBadge
                                text={material.releaseStatus.replace("_", " ")}
                                variant={releaseVariant(material.releaseStatus)}
                              />
                            ) : (
                              <span className="text-sm text-zinc-600">—</span>
                            )}
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3 text-xs">
                              <Link
                                href={`/raw-materials/${material.id}`}
                                className="text-blue-400 hover:text-blue-300"
                              >
                                Details
                              </Link>
                              <Link
                                href={`/raw-materials/${material.id}/stock-movements`}
                                className="text-zinc-400 hover:text-zinc-200"
                              >
                                Movements
                              </Link>
                            </div>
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
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs text-amber-400">
                            {material.lotNo}
                          </p>
                          <p className="mt-1 text-sm font-medium text-zinc-100">
                            {material.name}
                          </p>
                        </div>
                        {material.releaseStatus ? (
                          <StatusBadge
                            text={material.releaseStatus.replace("_", " ")}
                            variant={releaseVariant(material.releaseStatus)}
                          />
                        ) : null}
                      </div>
                      <p className="mt-3 text-sm text-zinc-500">
                        {material.warehouse || "—"}
                      </p>
                      <p
                        className={`mt-2 text-base font-semibold ${remainingColor(material.remaining)}`}
                      >
                        {material.remaining}{" "}
                        <span className="text-sm font-normal text-zinc-500">
                          {material.unit}
                        </span>
                      </p>
                      <div className="mt-4 flex gap-4 text-xs">
                        <Link
                          href={`/raw-materials/${material.id}`}
                          className="text-blue-400"
                        >
                          Details
                        </Link>
                        <Link
                          href={`/raw-materials/${material.id}/stock-movements`}
                          className="text-zinc-400"
                        >
                          Movements
                        </Link>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
            <div className="border-b border-zinc-800 px-6 py-5">
              <p className="text-lg font-semibold">Recent stock movements</p>
              <p className="mt-1 text-sm text-zinc-500">
                Latest movements across loaded lots, newest first.
              </p>
            </div>

            {loading ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                Loading stock movements...
              </p>
            ) : movementsError && recentMovements.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-red-400">
                {movementsError}
              </p>
            ) : recentMovements.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                No stock movements recorded yet.
              </p>
            ) : (
              <>
                {movementsError ? (
                  <p className="border-b border-zinc-800 px-6 py-3 text-xs text-amber-400">
                    {movementsError}
                  </p>
                ) : null}

                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full min-w-[800px]">
                    <thead>
                      <tr className="border-b border-zinc-800 text-left">
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Date
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Lot
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Type
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Quantity
                        </th>
                        <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                          Reference
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {recentMovements.map((movement) => (
                        <tr
                          key={movement.id}
                          className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                        >
                          <td className="px-6 py-4 text-sm text-zinc-400">
                            {formatDateTime(movement.movementDate)}
                          </td>
                          <td className="px-6 py-4">
                            <Link
                              href={`/raw-materials/${movement.rawMaterialId}/stock-movements`}
                              className="block"
                            >
                              <p className="font-mono text-sm text-amber-400">
                                {movement.lotNo}
                              </p>
                              <p className="mt-1 text-xs text-zinc-500">
                                {movement.materialName}
                              </p>
                            </Link>
                          </td>
                          <td className="px-6 py-4">
                            <span
                              className={`inline-flex rounded-lg border px-2.5 py-1 text-xs font-medium ${MOVEMENT_TYPE_STYLES[movement.type]}`}
                            >
                              {MOVEMENT_TYPE_LABELS[movement.type]}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-sm text-zinc-200">
                            {movement.quantity}{" "}
                            <span className="text-zinc-500">{movement.unit}</span>
                          </td>
                          <td className="px-6 py-4 font-mono text-sm text-zinc-400">
                            {movement.referenceNo?.trim() || "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="space-y-3 p-4 md:hidden">
                  {recentMovements.map((movement) => (
                    <article
                      key={movement.id}
                      className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className={`inline-flex rounded-lg border px-2.5 py-1 text-xs font-medium ${MOVEMENT_TYPE_STYLES[movement.type]}`}
                        >
                          {MOVEMENT_TYPE_LABELS[movement.type]}
                        </span>
                        <span className="text-xs text-zinc-500">
                          {formatDateTime(movement.movementDate)}
                        </span>
                      </div>
                      <p className="mt-3 font-mono text-sm text-amber-400">
                        {movement.lotNo}
                      </p>
                      <p className="text-sm text-zinc-300">
                        {movement.materialName}
                      </p>
                      <p className="mt-2 text-sm text-zinc-200">
                        {movement.quantity} {movement.unit}
                      </p>
                    </article>
                  ))}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
