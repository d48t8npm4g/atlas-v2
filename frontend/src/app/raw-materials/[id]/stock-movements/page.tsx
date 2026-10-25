"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import { getRawMaterial } from "../../services/rawMaterialService";
import {
  StockMovement,
  StockMovementType,
  getStockMovements,
} from "../../services/stockMovementService";
import { RawMaterial } from "../../types";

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

const FILTER_OPTIONS: Array<{ value: "ALL" | StockMovementType; label: string }> =
  [
    { value: "ALL", label: "Tümü" },
    { value: "IN", label: MOVEMENT_TYPE_LABELS.IN },
    { value: "OUT", label: MOVEMENT_TYPE_LABELS.OUT },
    { value: "ADJUSTMENT", label: MOVEMENT_TYPE_LABELS.ADJUSTMENT },
    { value: "RESERVATION", label: MOVEMENT_TYPE_LABELS.RESERVATION },
    { value: "RELEASE", label: MOVEMENT_TYPE_LABELS.RELEASE },
  ];

function formatDateTime(date: string) {
  return new Date(date).toLocaleString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function displayValue(value: string | null | undefined) {
  if (!value || value.trim().length === 0) {
    return "—";
  }

  return value;
}

export default function StockMovementsPage() {
  const params = useParams();
  const router = useRouter();

  const rawMaterialId = params.id as string;

  const [material, setMaterial] = useState<RawMaterial | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | StockMovementType>(
    "ALL",
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      try {
        setLoading(true);
        setError(null);

        const [materialData, movementData] = await Promise.all([
          getRawMaterial(rawMaterialId),
          getStockMovements(rawMaterialId),
        ]);

        if (cancelled) {
          return;
        }

        setMaterial(materialData);
        setMovements(movementData);
      } catch (err) {
        if (cancelled) {
          return;
        }

        setMaterial(null);
        setMovements([]);
        setError(
          err instanceof Error
            ? err.message
            : "Stock movements could not be loaded.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    if (rawMaterialId) {
      loadData();
    }

    return () => {
      cancelled = true;
    };
  }, [rawMaterialId, reloadKey]);

  const filteredMovements = useMemo(() => {
    const query = search.trim().toLowerCase();

    return movements
      .filter((movement) => {
        if (typeFilter !== "ALL" && movement.type !== typeFilter) {
          return false;
        }

        if (!query) {
          return true;
        }

        const haystack = [
          MOVEMENT_TYPE_LABELS[movement.type],
          movement.type,
          String(movement.quantity),
          movement.unit,
          movement.referenceNo ?? "",
          movement.reason ?? "",
          movement.notes ?? "",
        ]
          .join(" ")
          .toLowerCase();

        return haystack.includes(query);
      })
      .sort(
        (a, b) =>
          new Date(b.movementDate).getTime() -
          new Date(a.movementDate).getTime(),
      );
  }, [movements, search, typeFilter]);

  const typeCounts = useMemo(() => {
    const counts: Record<StockMovementType, number> = {
      IN: 0,
      OUT: 0,
      ADJUSTMENT: 0,
      RESERVATION: 0,
      RELEASE: 0,
    };

    for (const movement of movements) {
      counts[movement.type] += 1;
    }

    return counts;
  }, [movements]);

  if (loading) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <p className="text-sm text-zinc-500">
            Loading stock movements...
          </p>
        </div>
      </div>
    );
  }

  if (error || !material) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-xl text-red-400">
              !
            </div>

            <h1 className="mt-4 text-lg font-semibold text-zinc-100">
              Stock movements unavailable
            </h1>

            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {error ||
                "The requested raw material or stock movements could not be loaded."}
            </p>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => setReloadKey((value) => value + 1)}
                className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
              >
                Retry
              </button>

              <button
                type="button"
                onClick={() =>
                  router.push(`/raw-materials/${rawMaterialId}`)
                }
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
              >
                Back to Material
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1400px]">
        <div className="mb-6 flex items-center gap-2 text-sm">
          <Link
            href="/raw-materials"
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            Raw Materials
          </Link>

          <span className="text-zinc-700">/</span>

          <Link
            href={`/raw-materials/${material.id}`}
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            {material.name}
          </Link>

          <span className="text-zinc-700">/</span>

          <span className="text-zinc-300">Stock Movements</span>
        </div>

        <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
          <div className="flex flex-col gap-6 border-b border-zinc-800 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-medium text-amber-400">
                  {material.lotNo}
                </span>

                <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs font-medium uppercase text-zinc-400">
                  {movements.length} movements
                </span>
              </div>

              <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white lg:text-3xl">
                Stock Movements
              </h1>

              <p className="mt-2 text-sm text-zinc-500">
                Incoming, consumption and adjustment history for{" "}
                <span className="text-zinc-300">{material.name}</span>.
              </p>
            </div>

            <Link
              href={`/raw-materials/${material.id}`}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
            >
              ← Back to Material
            </Link>
          </div>

          <div className="grid gap-4 p-6 sm:grid-cols-2 lg:grid-cols-5">
            {(
              Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]
            ).map((type) => (
              <div
                key={type}
                className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
              >
                <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
                  {MOVEMENT_TYPE_LABELS[type]}
                </p>
                <p className="mt-2 text-xl font-semibold text-zinc-100">
                  {typeCounts[type]}
                </p>
              </div>
            ))}
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <div className="border-b border-zinc-800 px-6 py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Movement History</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Showing movements for this raw material lot only.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative min-w-[220px] flex-1">
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search reference, reason, notes..."
                    aria-label="Search stock movements"
                    autoComplete="off"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-white outline-none transition placeholder:text-zinc-500 hover:border-zinc-600 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                  />
                </div>

                <select
                  value={typeFilter}
                  onChange={(event) =>
                    setTypeFilter(
                      event.target.value as "ALL" | StockMovementType,
                    )
                  }
                  aria-label="Filter by movement type"
                  className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-200 outline-none transition hover:border-zinc-600 focus:border-amber-500"
                >
                  {FILTER_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {movements.length === 0 && (
            <div className="px-6 py-16 text-center">
              <p className="text-sm font-medium text-zinc-300">
                No stock movements yet
              </p>
              <p className="mt-2 text-sm text-zinc-600">
                Movements will appear here when stock is received, used, or
                adjusted for this lot.
              </p>
            </div>
          )}

          {movements.length > 0 && filteredMovements.length === 0 && (
            <div className="px-6 py-16 text-center">
              <p className="text-sm font-medium text-zinc-300">
                No matching movements
              </p>
              <p className="mt-2 text-sm text-zinc-600">
                Try a different search term or movement type filter.
              </p>
            </div>
          )}

          {filteredMovements.length > 0 && (
            <>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[900px]">
                  <thead>
                    <tr className="border-b border-zinc-800 text-left">
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Type
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Quantity
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Reference
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Reason
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Notes
                      </th>
                      <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                        Date
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {filteredMovements.map((movement) => (
                      <tr
                        key={movement.id}
                        className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                      >
                        <td className="px-6 py-5">
                          <span
                            className={`inline-flex rounded-lg border px-2.5 py-1 text-xs font-medium ${MOVEMENT_TYPE_STYLES[movement.type]}`}
                          >
                            {MOVEMENT_TYPE_LABELS[movement.type]}
                          </span>
                        </td>

                        <td className="px-6 py-5">
                          <span className="font-medium text-zinc-100">
                            {movement.quantity}
                          </span>{" "}
                          <span className="text-sm text-zinc-500">
                            {movement.unit}
                          </span>
                        </td>

                        <td className="px-6 py-5 font-mono text-sm text-zinc-300">
                          {displayValue(movement.referenceNo)}
                        </td>

                        <td className="max-w-[220px] px-6 py-5 text-sm text-zinc-400">
                          {displayValue(movement.reason)}
                        </td>

                        <td className="max-w-[240px] px-6 py-5 text-sm text-zinc-500">
                          {displayValue(movement.notes)}
                        </td>

                        <td className="px-6 py-5 text-sm text-zinc-400">
                          {formatDateTime(movement.movementDate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-3 p-4 md:hidden">
                {filteredMovements.map((movement) => (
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

                    <p className="mt-3 text-base font-semibold text-zinc-100">
                      {movement.quantity}{" "}
                      <span className="text-sm font-normal text-zinc-500">
                        {movement.unit}
                      </span>
                    </p>

                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between gap-4">
                        <dt className="text-zinc-600">Reference</dt>
                        <dd className="font-mono text-zinc-300">
                          {displayValue(movement.referenceNo)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-zinc-600">Reason</dt>
                        <dd className="text-right text-zinc-400">
                          {displayValue(movement.reason)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-4">
                        <dt className="text-zinc-600">Notes</dt>
                        <dd className="text-right text-zinc-500">
                          {displayValue(movement.notes)}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
