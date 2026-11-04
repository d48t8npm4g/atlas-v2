"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";

import StatusBadge from "@/app/raw-materials/components/StatusBadge";
import {
  getRawMaterialFilterOptions,
  getRawMaterialDashboardStats,
  getRawMaterialsPaginated,
  RawMaterialFilterOptions,
  RawMaterialsMeta,
} from "@/app/raw-materials/services/rawMaterialService";
import {
  StockMovement,
  StockMovementType,
  getRecentStockMovements,
} from "@/app/raw-materials/services/stockMovementService";
import { AnalysisStatus, CoaStatus, RawMaterial, ReleaseStatus } from "@/app/raw-materials/types";

const LOW_STOCK_THRESHOLD = 20;
const MATERIAL_PAGE_LIMIT = 25;
const EXPORT_PAGE_LIMIT = 100;
const RECENT_MOVEMENT_LIMIT = 10;
const RELEASE_STATUSES: ReleaseStatus[] = ["QUARANTINE", "AVAILABLE", "REJECTED"];
const COA_STATUSES: CoaStatus[] = ["PENDING", "APPROVED", "REJECTED"];
const ANALYSIS_STATUSES: AnalysisStatus[] = ["WAITING", "IN_PROGRESS", "COMPLETED"];
const COA_EXPIRY_FILTERS = ["EXPIRED", "EXPIRING_SOON", "MISSING_EXPIRY"] as const;
type CoaExpiryFilter = (typeof COA_EXPIRY_FILTERS)[number];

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

type RecentMovement = StockMovement & {
  rawMaterial: { id: string; lotNo: string; name: string };
};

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

function csvCell(value: string | number | null | undefined) {
  let text = value == null ? "" : String(value);
  if (/^\s*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export default function WarehousePage() {
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [totalMaterials, setTotalMaterials] = useState<number | null>(null);
  const [lowStockCount, setLowStockCount] = useState<number | null>(null);
  const [recentMovements, setRecentMovements] = useState<RecentMovement[]>([]);
  const [movementsLoading, setMovementsLoading] = useState(true);
  const [movementsError, setMovementsError] = useState<string | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<RawMaterialsMeta | null>(null);
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [supplierFilter, setSupplierFilter] = useState("");
  const [warehouseFilter, setWarehouseFilter] = useState("");
  const [releaseFilter, setReleaseFilter] = useState<ReleaseStatus | "">("");
  const [coaFilter, setCoaFilter] = useState<CoaStatus | "">("");
  const [analysisFilter, setAnalysisFilter] = useState<AnalysisStatus | "">("");
  const [coaExpiryFilter, setCoaExpiryFilter] = useState<CoaExpiryFilter | "">("");
  const [filterOptions, setFilterOptions] = useState<RawMaterialFilterOptions>({
    suppliers: [],
    warehouses: [],
    coaStatuses: [],
    analysisStatuses: [],
  });
  const [filterOptionsError, setFilterOptionsError] = useState<string | null>(null);
  const [filtersReady, setFiltersReady] = useState(false);

  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const requestedLowStock =
        new URLSearchParams(window.location.search).get("lowStock") === "true";
      const query = new URLSearchParams(window.location.search);
      const requestedReleaseStatus = query.get("releaseStatus");
      const requestedCoaStatus = query.get("coaStatus");
      const requestedAnalysisStatus = query.get("analysisStatus");
      const requestedCoaExpiry = query.get("coaExpiry");
      setLowStockOnly(requestedLowStock);
      if (requestedReleaseStatus && RELEASE_STATUSES.includes(requestedReleaseStatus as ReleaseStatus)) {
        setReleaseFilter(requestedReleaseStatus as ReleaseStatus);
      }
      if (requestedCoaStatus && COA_STATUSES.includes(requestedCoaStatus as CoaStatus)) {
        setCoaFilter(requestedCoaStatus as CoaStatus);
      }
      if (requestedAnalysisStatus && ANALYSIS_STATUSES.includes(requestedAnalysisStatus as AnalysisStatus)) {
        setAnalysisFilter(requestedAnalysisStatus as AnalysisStatus);
      }
      if (requestedCoaExpiry && COA_EXPIRY_FILTERS.includes(requestedCoaExpiry as CoaExpiryFilter)) {
        setCoaExpiryFilter(requestedCoaExpiry as CoaExpiryFilter);
      }
      setFiltersReady(true);
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let active = true;
    getRawMaterialFilterOptions()
      .then((options) => {
        if (active) setFilterOptions(options);
      })
      .catch((err) => {
        if (active) {
          setFilterOptionsError(
            err instanceof Error ? err.message : "Filter options could not be loaded.",
          );
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!filtersReady) return;
    let cancelled = false;

    async function loadWarehouse() {
      try {
        setLoading(true);
        setError(null);
        const materialsResponse = await getRawMaterialsPaginated({
          page,
          limit: MATERIAL_PAGE_LIMIT,
          lowStock: lowStockOnly,
          search: debouncedSearch,
          supplier: supplierFilter || undefined,
          warehouse: warehouseFilter || undefined,
          releaseStatus: releaseFilter || undefined,
          coaStatus: coaFilter || undefined,
          analysisStatus: analysisFilter || undefined,
          coaExpiry: coaExpiryFilter || undefined,
        });

        if (cancelled) {
          return;
        }

        setMaterials(materialsResponse.data);
        setMeta(materialsResponse.meta);
      } catch (err) {
        if (cancelled) {
          return;
        }

        setMaterials([]);
        setMeta(null);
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
  }, [filtersReady, lowStockOnly, reloadKey, page, debouncedSearch, supplierFilter, warehouseFilter, releaseFilter, coaFilter, analysisFilter, coaExpiryFilter]);

  useEffect(() => {
    let active = true;
    getRawMaterialDashboardStats()
      .then((stats) => {
        if (!active) return;
        setTotalMaterials(stats.totalMaterials);
        setLowStockCount(stats.lowStock);
        setStatsError(null);
      })
      .catch((err) => {
        if (!active) return;
        setTotalMaterials(null);
        setLowStockCount(null);
        setStatsError(err instanceof Error ? err.message : "Warehouse statistics could not be loaded.");
      });
    return () => { active = false; };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    getRecentStockMovements(RECENT_MOVEMENT_LIMIT)
      .then((movements) => {
        if (!active) return;
        setRecentMovements(movements);
        setMovementsError(null);
      })
      .catch((err) => {
        if (!active) return;
        setRecentMovements([]);
        setMovementsError(err instanceof Error ? err.message : "Stock movements could not be loaded.");
      })
      .finally(() => {
        if (active) setMovementsLoading(false);
      });
    return () => { active = false; };
  }, [reloadKey]);

  const lowStockMaterials = useMemo(
    () =>
      materials.filter(
        (material) => material.remaining <= LOW_STOCK_THRESHOLD,
      ),
    [materials],
  );

  const hasFilters = Boolean(
    search.trim() || supplierFilter || warehouseFilter || releaseFilter || coaFilter || analysisFilter || coaExpiryFilter || lowStockOnly,
  );

  function clearFilters() {
    setSearch("");
    setDebouncedSearch("");
    setSupplierFilter("");
    setWarehouseFilter("");
    setReleaseFilter("");
    setCoaFilter("");
    setAnalysisFilter("");
    setCoaExpiryFilter("");
    setLowStockOnly(false);
    setPage(1);
  }

  async function exportInventoryCsv() {
    setExporting(true);
    setExportError(null);

    try {
      const params = {
        search: search.trim(),
        supplier: supplierFilter || undefined,
        warehouse: warehouseFilter || undefined,
        releaseStatus: releaseFilter || undefined,
        coaStatus: coaFilter || undefined,
        analysisStatus: analysisFilter || undefined,
        coaExpiry: coaExpiryFilter || undefined,
        lowStock: lowStockOnly,
        limit: EXPORT_PAGE_LIMIT,
      };
      const firstPage = await getRawMaterialsPaginated({ ...params, page: 1 });
      const rows = [...firstPage.data];
      for (let nextPage = 2; nextPage <= firstPage.meta.totalPages; nextPage += 1) {
        const result = await getRawMaterialsPaginated({ ...params, page: nextPage });
        rows.push(...result.data);
      }

      const headings = [
        "Lot number",
        "Material",
        "Supplier",
        "Warehouse",
        "Total quantity",
        "Reserved quantity",
        "Available quantity",
        "Unit",
        "Analysis status",
        "COA status",
        "Release status",
        "Latest COA expiry date",
      ];
      const lines = [
        headings.map(csvCell).join(","),
        ...rows.map((material) =>
          [
            material.lotNo,
            material.name,
            material.supplier,
            material.warehouse,
            material.quantity,
            material.reserved ?? 0,
            material.remaining,
            material.unit,
            material.analysisStatus.replace(/_/g, " "),
            material.coaStatus.replace(/_/g, " "),
            material.releaseStatus?.replace(/_/g, " ") ?? "",
            material.latestCoa?.expiryDate ?? "",
          ].map(csvCell).join(","),
        ),
      ];
      const blob = new Blob([`\uFEFF${lines.join("\r\n")}`], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `atlas-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : "Inventory export failed.",
      );
    } finally {
      setExporting(false);
    }
  }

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
            onClick={() => {
              setMovementsLoading(true);
              setStatsError(null);
              setReloadKey((value) => value + 1);
            }}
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
              {totalMaterials === null ? (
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
              {lowStockCount === null ? (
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

          {statsError && (
            <p className="mt-3 text-xs text-amber-400" role="status">
              Warehouse summary unavailable: {statsError}
            </p>
          )}

          {(lowStockCount ?? 0) > 0 && (
            <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/[0.04] p-5">
              <p className="text-sm font-semibold text-zinc-200">
                Low stock: {lowStockCount} lots across inventory
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Showing {lowStockMaterials.length} low-stock lots on this page.
              </p>
              {lowStockMaterials.length > 0 && (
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
              )}
            </div>
          )}

          <div className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
            <div className="border-b border-zinc-800 px-6 py-5">
              <div className="mb-4">
                <p className="text-lg font-semibold">Stock list</p>
                <p className="mt-1 text-sm text-zinc-500">
                  Search and filter all inventory lots. Quantities are kept in their original units.
                </p>
                {meta && (
                  <p className="mt-2 text-xs text-zinc-600" aria-live="polite">
                    {loading
                      ? "Updating inventory…"
                      : `Showing ${meta.total === 0 ? 0 : (meta.page - 1) * meta.limit + 1}–${Math.min(meta.page * meta.limit, meta.total)} of ${meta.total} lots`}
                  </p>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-[minmax(260px,1fr)_repeat(6,160px)_auto] 2xl:items-end">
                <div>
                  <label htmlFor="warehouse-search" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Search inventory
                  </label>
                  <input
                    id="warehouse-search"
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Lot, material, or supplier"
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label htmlFor="warehouse-supplier-filter" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Supplier
                  </label>
                  <select
                    id="warehouse-supplier-filter"
                    value={supplierFilter}
                    onChange={(event) => { setSupplierFilter(event.target.value); setPage(1); }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All suppliers</option>
                    {filterOptions.suppliers.map((supplier) => <option key={supplier} value={supplier}>{supplier}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="warehouse-location-filter" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Warehouse
                  </label>
                  <select
                    id="warehouse-location-filter"
                    value={warehouseFilter}
                    onChange={(event) => { setWarehouseFilter(event.target.value); setPage(1); }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All warehouses</option>
                    {filterOptions.warehouses.map((warehouse) => <option key={warehouse} value={warehouse}>{warehouse}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="warehouse-release-filter" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Release status
                  </label>
                  <select
                    id="warehouse-release-filter"
                    value={releaseFilter}
                    onChange={(event) => { setReleaseFilter(event.target.value as ReleaseStatus | ""); setPage(1); }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All release statuses</option>
                    {RELEASE_STATUSES.map((status) => (
                      <option key={status} value={status}>{status.replace(/_/g, " ")}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="warehouse-coa-filter" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    COA status
                  </label>
                  <select
                    id="warehouse-coa-filter"
                    value={coaFilter}
                    onChange={(event) => { setCoaFilter(event.target.value as CoaStatus | ""); setPage(1); }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All COA statuses</option>
                    {COA_STATUSES.map((status) => (
                      <option key={status} value={status}>{status.replace(/_/g, " ")}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="warehouse-analysis-filter" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    Analysis status
                  </label>
                  <select
                    id="warehouse-analysis-filter"
                    value={analysisFilter}
                    onChange={(event) => { setAnalysisFilter(event.target.value as AnalysisStatus | ""); setPage(1); }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All analysis statuses</option>
                    {ANALYSIS_STATUSES.map((status) => (
                      <option key={status} value={status}>{status.replace(/_/g, " ")}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="warehouse-coa-expiry-filter" className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
                    COA expiry
                  </label>
                  <select
                    id="warehouse-coa-expiry-filter"
                    value={coaExpiryFilter}
                    onChange={(event) => { setCoaExpiryFilter(event.target.value as CoaExpiryFilter | ""); setPage(1); }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All COA dates</option>
                    <option value="EXPIRED">Expired</option>
                    <option value="EXPIRING_SOON">Expires within 30 days</option>
                    <option value="MISSING_EXPIRY">Expiry date missing</option>
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(event) => { setLowStockOnly(event.target.checked); setPage(1); }}
                    className="h-4 w-4 accent-red-500"
                  />
                  Low stock only
                </label>
              </div>
              {filterOptionsError && (
                <p className="mt-2 text-xs text-amber-400" role="status">
                  Supplier/warehouse options unavailable: {filterOptionsError}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={clearFilters}
                  disabled={!hasFilters}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-xs text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Clear filters
                </button>
                <div className="flex items-center gap-3">
                  {exportError && <p className="text-xs text-red-400" role="alert">{exportError}</p>}
                  <button
                    type="button"
                    onClick={exportInventoryCsv}
                    disabled={loading || exporting || !meta?.total || search.trim() !== debouncedSearch}
                    className="rounded-lg border border-zinc-700 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {exporting ? "Preparing CSV…" : "Export all matching lots"}
                  </button>
                </div>
              </div>
            </div>

            {loading ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                Loading warehouse inventory...
              </p>
            ) : materials.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                {hasFilters
                  ? "No lots match the current search and filters."
                  : "No raw materials in inventory."}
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

          {!loading && !error && meta && meta.totalPages > 1 && (
            <nav
              aria-label="Warehouse inventory pages"
              className="mt-4 flex items-center justify-between rounded-xl border border-zinc-800 bg-[#111113] px-5 py-4"
            >
              <p aria-live="polite" aria-atomic="true" className="text-sm text-zinc-500">
                Page <span className="font-medium text-zinc-200">{meta.page}</span> of{" "}
                <span className="font-medium text-zinc-200">{meta.totalPages}</span>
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

          <div className="mt-6 overflow-hidden rounded-xl border border-zinc-800 bg-[#111113]">
            <div className="border-b border-zinc-800 px-6 py-5">
              <p className="text-lg font-semibold">Recent stock movements</p>
              <p className="mt-1 text-sm text-zinc-500">
                Latest movements across active lots, newest first. Select a lot to view its full history.
              </p>
            </div>

            {movementsLoading ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                Loading stock movements...
              </p>
            ) : movementsError ? (
              <p className="px-6 py-12 text-center text-sm text-red-400" role="alert">
                {movementsError}
              </p>
            ) : recentMovements.length === 0 ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                No stock movements recorded yet.
              </p>
            ) : (
              <>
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
                                {movement.rawMaterial.lotNo}
                              </p>
                              <p className="mt-1 text-xs text-zinc-500">
                                {movement.rawMaterial.name}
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
                      <Link
                        href={`/raw-materials/${movement.rawMaterialId}/stock-movements`}
                        aria-label={`View stock movement history for lot ${movement.rawMaterial.lotNo}`}
                        className="mt-3 block rounded-md outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <p className="font-mono text-sm text-amber-400">
                          {movement.rawMaterial.lotNo}
                        </p>
                        <p className="text-sm text-zinc-300">
                          {movement.rawMaterial.name}
                        </p>
                      </Link>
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
