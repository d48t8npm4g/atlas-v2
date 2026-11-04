"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import { getRawMaterial } from "../../services/rawMaterialService";
import {
  createStockMovement,
  CreateStockMovementData,
  StockMovement,
  StockMovementType,
  StockMovementsMeta,
  getStockMovements,
} from "../../services/stockMovementService";
import { RawMaterial } from "../../types";
import { useCurrentUser } from "@/lib/useCurrentUser";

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

const EMPTY_TYPE_COUNTS: Record<StockMovementType, number> = {
  IN: 0,
  OUT: 0,
  ADJUSTMENT: 0,
  RESERVATION: 0,
  RELEASE: 0,
};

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
  const { canWrite } = useCurrentUser();

  const rawMaterialId = params.id as string;

  const [material, setMaterial] = useState<RawMaterial | null>(null);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [movementMeta, setMovementMeta] = useState<StockMovementsMeta | null>(null);
  const [typeCounts, setTypeCounts] = useState(EMPTY_TYPE_COUNTS);
  const [page, setPage] = useState(1);
  const [materialLoading, setMaterialLoading] = useState(true);
  const [movementsLoading, setMovementsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"ALL" | StockMovementType>(
    "ALL",
  );
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [showMovementForm, setShowMovementForm] = useState(false);
  const [movementSubmitting, setMovementSubmitting] = useState(false);
  const [movementFormError, setMovementFormError] = useState("");
  const [movementNotice, setMovementNotice] = useState("");
  const [movementForm, setMovementForm] = useState({
    type: "IN" as StockMovementType,
    quantity: "",
    referenceNo: "",
    reason: "",
    notes: "",
  });

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);

    return () => window.clearTimeout(timeoutId);
  }, [search]);

  useEffect(() => {
    let cancelled = false;

    async function loadMaterial() {
      setMaterialLoading(true);
      try {
        const materialData = await getRawMaterial(rawMaterialId);
        if (cancelled) return;
        setMaterial(materialData);
      } catch (err) {
        if (cancelled) return;
        setMaterial(null);
        setError(
          err instanceof Error
            ? err.message
            : "Raw material could not be loaded.",
        );
      } finally {
        if (!cancelled) setMaterialLoading(false);
      }
    }

    if (rawMaterialId) {
      loadMaterial();
    }

    return () => {
      cancelled = true;
    };
  }, [rawMaterialId, reloadKey]);

  useEffect(() => {
    let cancelled = false;

    async function loadMovements() {
      setMovementsLoading(true);
      try {
        setError(null);
        const movementData = await getStockMovements(
          rawMaterialId,
          page,
          25,
          debouncedSearch,
          typeFilter,
          fromDate,
          toDate,
        );
        if (cancelled) return;
        setMovements(movementData.data);
        setMovementMeta(movementData.meta);
        setTypeCounts(movementData.countsByType);
      } catch (err) {
        if (cancelled) return;
        setMovements([]);
        setMovementMeta(null);
        setTypeCounts(EMPTY_TYPE_COUNTS);
        setError(
          err instanceof Error
            ? err.message
            : "Stock movements could not be loaded.",
        );
      } finally {
        if (!cancelled) setMovementsLoading(false);
      }
    }

    if (rawMaterialId) {
      loadMovements();
    }

    return () => {
      cancelled = true;
    };
  }, [rawMaterialId, page, reloadKey, debouncedSearch, typeFilter, fromDate, toDate]);

  async function exportMovements() {
    setExporting(true);
    setExportError(null);
    try {
      const firstPage = await getStockMovements(
        rawMaterialId, 1, 100, debouncedSearch, typeFilter, fromDate, toDate,
      );
      const allMovements = [...firstPage.data];
      for (let currentPage = 2; currentPage <= firstPage.meta.totalPages; currentPage += 1) {
        const result = await getStockMovements(
          rawMaterialId, currentPage, 100, debouncedSearch, typeFilter, fromDate, toDate,
        );
        allMovements.push(...result.data);
      }

      const csvCell = (value: unknown) => {
        let text = value == null ? "" : String(value);
        if (typeof value !== "number" && /^\s*[=+@\-]/.test(text)) text = `'${text}`;
        return `"${text.replaceAll('"', '""')}"`;
      };
      const rows = [
        ["Date", "Type", "Quantity", "Unit", "Reference", "Reason", "Notes"],
        ...allMovements.map((movement) => [
          new Date(movement.movementDate).toISOString(),
          MOVEMENT_TYPE_LABELS[movement.type],
          movement.quantity,
          movement.unit,
          movement.referenceNo,
          movement.reason,
          movement.notes,
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeLotNo = (material?.lotNo ?? rawMaterialId)
        .normalize("NFC")
        .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
        .replace(/[. ]+$/g, "")
        .trim()
        .slice(0, 100) || rawMaterialId;
      link.href = url;
      link.download = `stock-movements-${safeLotNo}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : "CSV export failed.");
    } finally {
      setExporting(false);
    }
  }

  async function handleCreateMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMovementFormError("");
    setMovementNotice("");

    const quantity = Number(movementForm.quantity);
    const isAdjustment = movementForm.type === "ADJUSTMENT";
    if (
      movementForm.quantity.trim() === "" ||
      !Number.isFinite(quantity) ||
      quantity < 0 ||
      (!isAdjustment && quantity === 0)
    ) {
      setMovementFormError(
        isAdjustment
          ? "Enter an available stock amount of zero or more."
          : "Enter a movement quantity greater than zero.",
      );
      return;
    }

    if (!movementForm.reason.trim()) {
      setMovementFormError("Add a reason so this movement is traceable.");
      return;
    }

    setMovementSubmitting(true);
    try {
      const payload: CreateStockMovementData = {
        type: movementForm.type,
        quantity,
        unit: material?.unit ?? "",
        referenceNo: movementForm.referenceNo.trim() || undefined,
        reason: movementForm.reason.trim(),
        notes: movementForm.notes.trim() || undefined,
      };
      await createStockMovement(rawMaterialId, payload);
      setMovementForm({
        type: "IN",
        quantity: "",
        referenceNo: "",
        reason: "",
        notes: "",
      });
      setPage(1);
      setReloadKey((value) => value + 1);
      setShowMovementForm(false);
      setMovementNotice("Stock movement recorded successfully.");
    } catch (err) {
      setMovementFormError(
        err instanceof Error ? err.message : "Stock movement could not be recorded.",
      );
    } finally {
      setMovementSubmitting(false);
    }
  }

  function clearFilters() {
    setPage(1);
    setSearch("");
    setTypeFilter("ALL");
    setFromDate("");
    setToDate("");
  }

  const filteredMovements = movements;
  const loading = materialLoading || movementsLoading;
  const movementPreview = (() => {
    if (!material || movementForm.quantity.trim() === "") return null;
    const amount = Number(movementForm.quantity);
    if (!Number.isFinite(amount)) return null;

    const reserved = material.reserved ?? 0;
    let total = material.quantity;
    let available = material.remaining;
    let nextReserved = reserved;
    let error = "";

    if (amount < 0) error = "Quantity cannot be negative.";
    else if (movementForm.type !== "ADJUSTMENT" && amount === 0) {
      error = "Movement quantity must be greater than zero.";
    }

    if (movementForm.type === "IN") {
      total += amount;
      available += amount;
    } else if (movementForm.type === "OUT") {
      available -= amount;
      if (!error && amount > material.remaining) error = "Movement exceeds available stock.";
    } else if (movementForm.type === "ADJUSTMENT") {
      available = amount;
      if (!error && amount + reserved > material.quantity) {
        error = `Available plus reserved stock cannot exceed ${material.quantity} ${material.unit}.`;
      }
    } else if (movementForm.type === "RESERVATION") {
      available -= amount;
      nextReserved += amount;
      if (!error && amount > material.remaining) error = "Reservation exceeds available stock.";
    } else {
      available += amount;
      nextReserved -= amount;
      if (!error && amount > reserved) error = "Release exceeds reserved stock.";
    }

    return { total, available, reserved: nextReserved, error };
  })();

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
                  {movementMeta?.total ?? movements.length} matching movements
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

        {canWrite && (
          <section className="mb-6 overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
            <div className="flex flex-col gap-3 border-b border-zinc-800 px-6 py-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Record stock movement</h2>
                <p className="mt-1 text-sm text-zinc-500">
                  Add a traceable receipt, issue, reservation, release, or stock correction for this lot.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowMovementForm((open) => !open);
                  setMovementFormError("");
                  setMovementNotice("");
                }}
                className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/20"
              >
                {showMovementForm ? "Cancel" : "New movement"}
              </button>
            </div>

            {movementNotice && !showMovementForm && (
              <p role="status" className="px-6 py-4 text-sm text-emerald-300">
                {movementNotice}
              </p>
            )}

            {showMovementForm && (
              <form onSubmit={handleCreateMovement} className="space-y-5 p-6">
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  <label className="flex flex-col gap-2 text-sm text-zinc-300">
                    Movement type
                    <select
                      value={movementForm.type}
                      onChange={(event) =>
                        setMovementForm((current) => ({
                          ...current,
                          type: event.target.value as StockMovementType,
                        }))
                      }
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    >
                      {(Object.keys(MOVEMENT_TYPE_LABELS) as StockMovementType[]).map((type) => (
                        <option key={type} value={type}>{MOVEMENT_TYPE_LABELS[type]}</option>
                      ))}
                    </select>
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300">
                    {movementForm.type === "ADJUSTMENT" ? "New available stock" : "Movement quantity"}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={movementForm.type === "ADJUSTMENT" ? 0 : undefined}
                      step="any"
                      required
                      value={movementForm.quantity}
                      onChange={(event) =>
                        setMovementForm((current) => ({ ...current, quantity: event.target.value }))
                      }
                      aria-describedby="movement-quantity-help"
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                    <span id="movement-quantity-help" className="text-xs text-zinc-500">
                      {movementForm.type === "ADJUSTMENT"
                        ? `Enter the target available stock in ${material.unit}; zero is allowed.`
                        : `Unit: ${material.unit}`}
                    </span>
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300">
                    Reference (optional)
                    <input
                      value={movementForm.referenceNo}
                      maxLength={120}
                      onChange={(event) =>
                        setMovementForm((current) => ({ ...current, referenceNo: event.target.value }))
                      }
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300 md:col-span-2 xl:col-span-3">
                    Reason <span className="text-amber-400">Required</span>
                    <input
                      required
                      maxLength={500}
                      value={movementForm.reason}
                      onChange={(event) =>
                        setMovementForm((current) => ({ ...current, reason: event.target.value }))
                      }
                      className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </label>

                  <label className="flex flex-col gap-2 text-sm text-zinc-300 md:col-span-2 xl:col-span-3">
                    Notes (optional)
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={movementForm.notes}
                      onChange={(event) =>
                        setMovementForm((current) => ({ ...current, notes: event.target.value }))
                      }
                      className="resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
                    />
                  </label>
                </div>

                {movementPreview && (
                  <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 px-4 py-3 text-sm">
                    <p className="text-zinc-400">
                      Current: {material.quantity} {material.unit} total · {material.remaining} {material.unit} available · {material.reserved ?? 0} {material.unit} reserved
                    </p>
                    <p className="mt-1 font-medium text-zinc-200">
                      After movement: {movementPreview.total} {material.unit} total · {movementPreview.available} {material.unit} available · {movementPreview.reserved} {material.unit} reserved
                    </p>
                    {movementPreview.error && (
                      <p role="alert" className="mt-2 text-sm text-red-300">
                        {movementPreview.error}
                      </p>
                    )}
                  </div>
                )}

                {movementForm.type === "ADJUSTMENT" && (
                  <p className="rounded-xl border border-amber-500/20 bg-amber-500/5 px-4 py-3 text-sm text-amber-200">
                    Stock correction sets the available balance to the amount entered; it is not a plus/minus change. The target cannot exceed total quantity minus {material.reserved} {material.unit} reserved.
                  </p>
                )}

                {(movementForm.type === "OUT" || movementForm.type === "RESERVATION") && (
                  <p className="rounded-xl border border-zinc-700 bg-zinc-950/60 px-4 py-3 text-sm text-zinc-400">
                    Consumption and reservation are allowed only when this lot is released and its COA is current. Available now: {material.remaining} {material.unit}.
                  </p>
                )}

                {movementForm.type === "RELEASE" && (
                  <p className="rounded-xl border border-zinc-700 bg-zinc-950/60 px-4 py-3 text-sm text-zinc-400">
                    Reserved now: {material.reserved} {material.unit}. A release cannot exceed this amount.
                  </p>
                )}

                {movementFormError && (
                  <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
                    {movementFormError}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={movementSubmitting || Boolean(movementPreview?.error)}
                    className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {movementSubmitting ? "Recording…" : "Record movement"}
                  </button>
                </div>
              </form>
            )}
          </section>
        )}

        <section className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <div className="border-b border-zinc-800 px-6 py-5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Movement History</h2>
                <p className="mt-1 text-sm text-zinc-500">
                Search, type and date filters cover the full history for this lot. Counts by type show all movements.
                </p>
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <div className="relative min-w-[220px] flex-1">
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => {
                      setPage(1);
                      setSearch(event.target.value);
                    }}
                    placeholder="Search reference, reason, notes..."
                    aria-label="Search stock movements"
                    autoComplete="off"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-white outline-none transition placeholder:text-zinc-500 hover:border-zinc-600 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
                  />
                </div>

                <select
                  value={typeFilter}
                  onChange={(event) =>
                    {
                      setPage(1);
                      setTypeFilter(event.target.value as "ALL" | StockMovementType);
                    }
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
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  From date
                  <input
                    type="date"
                    value={fromDate}
                    max={toDate || undefined}
                    onChange={(event) => { setPage(1); setFromDate(event.target.value); }}
                    className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 outline-none focus:border-amber-500"
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs text-zinc-500">
                  To date
                  <input
                    type="date"
                    value={toDate}
                    min={fromDate || undefined}
                    onChange={(event) => { setPage(1); setToDate(event.target.value); }}
                    className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-200 outline-none focus:border-amber-500"
                  />
                </label>
                <button
                  type="button"
                  onClick={clearFilters}
                  disabled={!search && typeFilter === "ALL" && !fromDate && !toDate}
                  className="self-end rounded-xl border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Clear filters
                </button>
                <button
                  type="button"
                  onClick={exportMovements}
                  disabled={exporting || !movementMeta?.total || search.trim() !== debouncedSearch}
                  className="self-end rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-black hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {exporting ? "Exporting..." : `Export ${movementMeta?.total ?? 0} rows`}
                </button>
              </div>
            </div>
            {exportError && <p role="alert" className="mt-3 text-sm text-red-400">{exportError}</p>}
          </div>

          {movements.length === 0 && movementMeta?.total === 0 && !search.trim() && typeFilter === "ALL" && !fromDate && !toDate && (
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

          {movements.length === 0 && movementMeta?.total === 0 && (search.trim() || typeFilter !== "ALL" || fromDate || toDate) && (
            <div className="px-6 py-16 text-center">
              <p className="text-sm font-medium text-zinc-300">
                No matching movements
              </p>
              <p className="mt-2 text-sm text-zinc-600">
                Try changing the search, movement type or date range.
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

          {movementMeta && movementMeta.totalPages > 1 && (
            <nav aria-label="Stock movement pages" className="flex flex-col gap-3 border-t border-zinc-800 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
              <p aria-live="polite" aria-atomic="true" className="text-sm text-zinc-500">
                Page {movementMeta.page}. Showing {(movementMeta.page - 1) * movementMeta.limit + 1}–
                {Math.min(movementMeta.page * movementMeta.limit, movementMeta.total)} of {movementMeta.total}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!movementMeta.hasPreviousPage || loading}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="px-2 py-2 text-sm text-zinc-500">
                  Page {movementMeta.page} of {movementMeta.totalPages}
                </span>
                <button
                  type="button"
                  disabled={!movementMeta.hasNextPage || loading}
                  onClick={() => setPage((current) => current + 1)}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}
