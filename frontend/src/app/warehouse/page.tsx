"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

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
import {
  AnalysisStatus,
  CoaStatus,
  RawMaterial,
  ReleaseStatus,
} from "@/app/raw-materials/types";
import { collectAllPages } from "@/lib/pagination";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";

const LOW_STOCK_THRESHOLD = 20;
const MATERIAL_PAGE_LIMIT = 25;
const EXPORT_PAGE_LIMIT = 100;
const RECENT_MOVEMENT_LIMIT = 10;
const RELEASE_STATUSES: ReleaseStatus[] = [
  "QUARANTINE",
  "AVAILABLE",
  "REJECTED",
];
const COA_STATUSES: CoaStatus[] = ["PENDING", "APPROVED", "REJECTED"];
const ANALYSIS_STATUSES: AnalysisStatus[] = [
  "WAITING",
  "IN_PROGRESS",
  "COMPLETED",
];
const COA_EXPIRY_FILTERS = [
  "EXPIRED",
  "EXPIRING_SOON",
  "MISSING_EXPIRY",
] as const;
type CoaExpiryFilter = (typeof COA_EXPIRY_FILTERS)[number];

const MOVEMENT_TYPE_LABELS: Record<StockMovementType, string> = {
  IN: "Stok Girişi",
  OUT: "Stok Çıkışı",
  ADJUSTMENT: "Stok Düzeltme",
  RESERVATION: "Rezervasyon",
  RELEASE: "Rezervasyon İptali / Serbest Bırakma",
  REVERSAL: "Ters Kayıt",
};

const MOVEMENT_TYPE_STYLES: Record<StockMovementType, string> = {
  IN: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
  OUT: "border-red-500/30 bg-red-500/10 text-red-400",
  ADJUSTMENT: "border-amber-500/30 bg-amber-500/10 text-amber-400",
  RESERVATION: "border-blue-500/30 bg-blue-500/10 text-blue-400",
  RELEASE: "border-violet-500/30 bg-violet-500/10 text-violet-400",
  REVERSAL: "border-zinc-500/30 bg-zinc-500/10 text-zinc-300",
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

function WarehouseContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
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
  const [coaExpiryFilter, setCoaExpiryFilter] = useState<CoaExpiryFilter | "">(
    "",
  );
  const [filterOptions, setFilterOptions] = useState<RawMaterialFilterOptions>({
    suppliers: [],
    warehouses: [],
    coaStatuses: [],
    analysisStatuses: [],
  });
  const [filterOptionsError, setFilterOptionsError] = useState<string | null>(
    null,
  );
  const [filterOptionsLoading, setFilterOptionsLoading] = useState(true);
  const [filterOptionsReloadKey, setFilterOptionsReloadKey] = useState(0);
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;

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

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const requestedSupplier = getSingleQueryValue(query, "supplier") ?? "";
      const requestedWarehouse = getSingleQueryValue(query, "warehouse") ?? "";
      const requestedReleaseStatus = getSingleQueryValue(
        query,
        "releaseStatus",
      );
      const requestedCoaStatus = getSingleQueryValue(query, "coaStatus");
      const requestedAnalysisStatus = getSingleQueryValue(
        query,
        "analysisStatus",
      );
      const requestedCoaExpiry = getSingleQueryValue(query, "coaExpiry");

      setSearch(requestedSearch.length <= 100 ? requestedSearch : "");
      setDebouncedSearch(
        requestedSearch.length <= 100 ? requestedSearch.trim() : "",
      );
      setSupplierFilter(
        requestedSupplier.length <= 200 ? requestedSupplier : "",
      );
      setWarehouseFilter(
        requestedWarehouse.length <= 100 ? requestedWarehouse : "",
      );
      setLowStockOnly(getSingleQueryValue(query, "lowStock") === "true");
      setReleaseFilter(
        requestedReleaseStatus &&
          RELEASE_STATUSES.includes(requestedReleaseStatus as ReleaseStatus)
          ? (requestedReleaseStatus as ReleaseStatus)
          : "",
      );
      setCoaFilter(
        requestedCoaStatus &&
          COA_STATUSES.includes(requestedCoaStatus as CoaStatus)
          ? (requestedCoaStatus as CoaStatus)
          : "",
      );
      setAnalysisFilter(
        requestedAnalysisStatus &&
          ANALYSIS_STATUSES.includes(requestedAnalysisStatus as AnalysisStatus)
          ? (requestedAnalysisStatus as AnalysisStatus)
          : "",
      );
      setCoaExpiryFilter(
        requestedCoaExpiry &&
          COA_EXPIRY_FILTERS.includes(requestedCoaExpiry as CoaExpiryFilter)
          ? (requestedCoaExpiry as CoaExpiryFilter)
          : "",
      );
      setPage(1);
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

    setOptionalParameter("search", search);
    setOptionalParameter("supplier", supplierFilter);
    setOptionalParameter("warehouse", warehouseFilter);
    setOptionalParameter("releaseStatus", releaseFilter);
    setOptionalParameter("coaStatus", coaFilter);
    setOptionalParameter("analysisStatus", analysisFilter);
    setOptionalParameter("coaExpiry", coaExpiryFilter);
    setOptionalParameter("lowStock", lowStockOnly ? "true" : "");

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    analysisFilter,
    coaExpiryFilter,
    coaFilter,
    filtersReady,
    lowStockOnly,
    pathname,
    releaseFilter,
    router,
    search,
    searchParamsKey,
    supplierFilter,
    warehouseFilter,
  ]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getRawMaterialFilterOptions(controller.signal)
      .then((options) => {
        if (!active) return;
        setFilterOptions(options);
        setFilterOptionsError(null);
      })
      .catch((err) => {
        if (active) {
          setFilterOptionsError(
            err instanceof Error
              ? err.message
              : "Filter options could not be loaded.",
          );
        }
      })
      .finally(() => {
        if (active) setFilterOptionsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [filterOptionsReloadKey]);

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
    const controller = new AbortController();

    async function loadWarehouse() {
      try {
        setLoading(true);
        setError(null);
        const materialsResponse = await getRawMaterialsPaginated(
          {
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
          },
          { signal: controller.signal },
        );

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
      controller.abort();
    };
  }, [
    filtersReady,
    lowStockOnly,
    reloadKey,
    page,
    debouncedSearch,
    supplierFilter,
    warehouseFilter,
    releaseFilter,
    coaFilter,
    analysisFilter,
    coaExpiryFilter,
  ]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getRawMaterialDashboardStats(controller.signal)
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
        setStatsError(
          err instanceof Error
            ? err.message
            : "Warehouse statistics could not be loaded.",
        );
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    getRecentStockMovements(RECENT_MOVEMENT_LIMIT, controller.signal)
      .then((movements) => {
        if (!active) return;
        setRecentMovements(movements);
        setMovementsError(null);
      })
      .catch((err) => {
        if (!active) return;
        setRecentMovements([]);
        setMovementsError(
          err instanceof Error
            ? err.message
            : "Stock movements could not be loaded.",
        );
      })
      .finally(() => {
        if (active) setMovementsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [reloadKey]);

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
      exportControllerRef.current = null;
    },
    [],
  );

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
    },
    [
      analysisFilter,
      coaExpiryFilter,
      coaFilter,
      debouncedSearch,
      lowStockOnly,
      releaseFilter,
      search,
      supplierFilter,
      warehouseFilter,
    ],
  );

  const lowStockMaterials = useMemo(
    () =>
      materials.filter((material) => material.remaining <= LOW_STOCK_THRESHOLD),
    [materials],
  );

  const hasFilters = Boolean(
    search.trim() ||
    supplierFilter ||
    warehouseFilter ||
    releaseFilter ||
    coaFilter ||
    analysisFilter ||
    coaExpiryFilter ||
    lowStockOnly,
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
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setExporting(true);
    setExportProgress({ completed: 0, total: 0 });
    setExportError(null);

    try {
      const params = {
        search: debouncedSearch,
        supplier: supplierFilter || undefined,
        warehouse: warehouseFilter || undefined,
        releaseStatus: releaseFilter || undefined,
        coaStatus: coaFilter || undefined,
        analysisStatus: analysisFilter || undefined,
        coaExpiry: coaExpiryFilter || undefined,
        lowStock: lowStockOnly,
        limit: EXPORT_PAGE_LIMIT,
      };
      const firstPage = await getRawMaterialsPaginated(
        { ...params, page: 1 },
        { signal: controller.signal },
      );
      const rows = await collectAllPages(
        firstPage,
        (requestedPage, signal) =>
          getRawMaterialsPaginated(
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
          ]
            .map(csvCell)
            .join(","),
        ),
      ];
      downloadCsvFile(
        `atlas-inventory-${new Date().toISOString().slice(0, 10)}.csv`,
        lines.join("\r\n"),
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      setExportError(
        err instanceof Error ? err.message : "Inventory export failed.",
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
                <p className="mt-4 text-3xl font-semibold tracking-tight">
                  ...
                </p>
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
                <p className="mt-4 text-3xl font-semibold tracking-tight">
                  ...
                </p>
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
                      <span className="ml-2 text-zinc-400">
                        {material.name}
                      </span>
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
                  Search and filter all inventory lots. Quantities are kept in
                  their original units.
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
                  <label
                    htmlFor="warehouse-search"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    Search inventory
                  </label>
                  <input
                    id="warehouse-search"
                    type="search"
                    value={search}
                    maxLength={100}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Lot, material, or supplier"
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-blue-500"
                  />
                </div>
                <div>
                  <label
                    htmlFor="warehouse-supplier-filter"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    Supplier
                  </label>
                  <select
                    id="warehouse-supplier-filter"
                    value={supplierFilter}
                    onChange={(event) => {
                      setSupplierFilter(event.target.value);
                      setPage(1);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All suppliers</option>
                    {filterOptions.suppliers.map((supplier) => (
                      <option key={supplier} value={supplier}>
                        {supplier}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="warehouse-location-filter"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    Warehouse
                  </label>
                  <select
                    id="warehouse-location-filter"
                    value={warehouseFilter}
                    onChange={(event) => {
                      setWarehouseFilter(event.target.value);
                      setPage(1);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All warehouses</option>
                    {filterOptions.warehouses.map((warehouse) => (
                      <option key={warehouse} value={warehouse}>
                        {warehouse}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="warehouse-release-filter"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    Release status
                  </label>
                  <select
                    id="warehouse-release-filter"
                    value={releaseFilter}
                    onChange={(event) => {
                      setReleaseFilter(
                        event.target.value as ReleaseStatus | "",
                      );
                      setPage(1);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All release statuses</option>
                    {RELEASE_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="warehouse-coa-filter"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    COA status
                  </label>
                  <select
                    id="warehouse-coa-filter"
                    value={coaFilter}
                    onChange={(event) => {
                      setCoaFilter(event.target.value as CoaStatus | "");
                      setPage(1);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All COA statuses</option>
                    {COA_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="warehouse-analysis-filter"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    Analysis status
                  </label>
                  <select
                    id="warehouse-analysis-filter"
                    value={analysisFilter}
                    onChange={(event) => {
                      setAnalysisFilter(
                        event.target.value as AnalysisStatus | "",
                      );
                      setPage(1);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All analysis statuses</option>
                    {ANALYSIS_STATUSES.map((status) => (
                      <option key={status} value={status}>
                        {status.replace(/_/g, " ")}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="warehouse-coa-expiry-filter"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500"
                  >
                    COA expiry
                  </label>
                  <select
                    id="warehouse-coa-expiry-filter"
                    value={coaExpiryFilter}
                    onChange={(event) => {
                      setCoaExpiryFilter(
                        event.target.value as CoaExpiryFilter | "",
                      );
                      setPage(1);
                    }}
                    className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-blue-500"
                  >
                    <option value="">All COA dates</option>
                    <option value="EXPIRED">Expired</option>
                    <option value="EXPIRING_SOON">
                      Expires within 30 days
                    </option>
                    <option value="MISSING_EXPIRY">Expiry date missing</option>
                  </select>
                </div>
                <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-300">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(event) => {
                      setLowStockOnly(event.target.checked);
                      setPage(1);
                    }}
                    className="h-4 w-4 accent-red-500"
                  />
                  Low stock only
                </label>
              </div>
              {filterOptionsError && (
                <div
                  className="mt-2 flex flex-wrap items-center gap-3 text-xs text-amber-400"
                  role="status"
                >
                  Supplier/warehouse options unavailable: {filterOptionsError}
                  <button
                    type="button"
                    onClick={() => {
                      setFilterOptionsLoading(true);
                      setFilterOptionsReloadKey((value) => value + 1);
                    }}
                    disabled={filterOptionsLoading}
                    aria-label="Retry loading supplier and warehouse filter options"
                    className="rounded-md border border-amber-500/40 px-3 py-1.5 font-medium text-amber-300 transition hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:cursor-wait disabled:opacity-50"
                  >
                    {filterOptionsLoading ? "Retrying…" : "Try again"}
                  </button>
                </div>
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
                  {exportError && (
                    <p className="text-xs text-red-400" role="alert">
                      {exportError}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={exportInventoryCsv}
                    disabled={
                      loading ||
                      exporting ||
                      !meta?.total ||
                      search.trim() !== debouncedSearch
                    }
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
              <p
                aria-live="polite"
                aria-atomic="true"
                className="text-sm text-zinc-500"
              >
                Page{" "}
                <span className="font-medium text-zinc-200">{meta.page}</span>{" "}
                of{" "}
                <span className="font-medium text-zinc-200">
                  {meta.totalPages}
                </span>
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
                Latest movements across active lots, newest first. Select a lot
                to view its full history.
              </p>
            </div>

            {movementsLoading ? (
              <p className="px-6 py-12 text-center text-sm text-zinc-500">
                Loading stock movements...
              </p>
            ) : movementsError ? (
              <p
                className="px-6 py-12 text-center text-sm text-red-400"
                role="alert"
              >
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
                            <span className="text-zinc-500">
                              {movement.unit}
                            </span>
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

export default function WarehousePage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading warehouse…
        </div>
      }
    >
      <WarehouseContent />
    </Suspense>
  );
}
