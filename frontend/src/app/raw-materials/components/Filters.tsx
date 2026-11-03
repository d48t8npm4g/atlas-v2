"use client";

import { RawMaterialFilters } from "../page";
import { ReleaseStatus } from "../types";

interface FiltersProps {
  filters: RawMaterialFilters;
  suppliers: string[];
  warehouses: string[];
  coaStatuses: string[];
  analysisStatuses: string[];
  onFilterChange: (
    key: keyof RawMaterialFilters,
    value: string,
  ) => void;
  onClear: () => void;
  hasActiveFilters: boolean;
}

function formatStatus(status: string) {
  return status.replace(/_/g, " ");
}

const RELEASE_STATUSES: ReleaseStatus[] = ["QUARANTINE", "AVAILABLE", "REJECTED"];

export default function Filters({
  filters,
  suppliers,
  warehouses,
  coaStatuses,
  analysisStatuses,
  onFilterChange,
  onClear,
  hasActiveFilters,
}: FiltersProps) {
  return (
    <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end">
        {/* Supplier */}
        <div className="flex-1">
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Supplier
          </label>

          <select
            value={filters.supplier}
            onChange={(event) =>
              onFilterChange("supplier", event.target.value)
            }
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition hover:border-zinc-600 focus:border-amber-500"
          >
            <option value="">All Suppliers</option>

            {suppliers.map((supplier) => (
              <option key={supplier} value={supplier}>
                {supplier}
              </option>
            ))}
          </select>
        </div>

        {/* Warehouse */}
        <div className="flex-1">
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Warehouse
          </label>

          <select
            value={filters.warehouse}
            onChange={(event) =>
              onFilterChange("warehouse", event.target.value)
            }
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition hover:border-zinc-600 focus:border-amber-500"
          >
            <option value="">All Warehouses</option>

            {warehouses.map((warehouse) => (
              <option key={warehouse} value={warehouse}>
                {warehouse}
              </option>
            ))}
          </select>
        </div>

        {/* COA */}
        <div className="flex-1">
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
            COA Status
          </label>

          <select
            value={filters.coaStatus}
            onChange={(event) =>
              onFilterChange("coaStatus", event.target.value)
            }
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition hover:border-zinc-600 focus:border-amber-500"
          >
            <option value="">All COA Statuses</option>

            {coaStatuses.map((status) => (
              <option key={status} value={status}>
                {formatStatus(status)}
              </option>
            ))}
          </select>
        </div>

        {/* Analysis */}
        <div className="flex-1">
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Analysis Status
          </label>

          <select
            value={filters.analysisStatus}
            onChange={(event) =>
              onFilterChange(
                "analysisStatus",
                event.target.value,
              )
            }
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition hover:border-zinc-600 focus:border-amber-500"
          >
            <option value="">All Analysis Statuses</option>

            {analysisStatuses.map((status) => (
              <option key={status} value={status}>
                {formatStatus(status)}
              </option>
            ))}
          </select>
        </div>

        {/* Release */}
        <div className="flex-1">
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
            Release Status
          </label>

          <select
            value={filters.releaseStatus}
            onChange={(event) => onFilterChange("releaseStatus", event.target.value)}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition hover:border-zinc-600 focus:border-amber-500"
          >
            <option value="">All Release Statuses</option>
            {RELEASE_STATUSES.map((status) => (
              <option key={status} value={status}>{formatStatus(status)}</option>
            ))}
          </select>
        </div>

        {/* Clear */}
        {hasActiveFilters && (
          <button
            type="button"
            onClick={onClear}
            className="rounded-xl border border-zinc-700 px-4 py-3 text-sm font-medium text-zinc-400 transition hover:border-red-500/50 hover:bg-red-500/10 hover:text-red-400"
          >
            Clear Filters
          </button>
        )}
      </div>
    </section>
  );
}
