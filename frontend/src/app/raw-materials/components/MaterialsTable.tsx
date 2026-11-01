"use client";

import Link from "next/link";
import { useState } from "react";

import StatusBadge from "./StatusBadge";
import { RawMaterial } from "../types";
import { archiveRawMaterial } from "../services/rawMaterialService";

interface MaterialsTableProps {
  materials: RawMaterial[];
  loading: boolean;
  error: string;
  onArchived?: (id: string) => void;
  canWrite: boolean;
  isAdmin: boolean;
}

function coaVariant(status: string) {
  switch (status) {
    case "APPROVED":
      return "success";

    case "PENDING":
      return "warning";

    default:
      return "danger";
  }
}

function analysisVariant(status: string) {
  switch (status) {
    case "COMPLETED":
      return "success";

    case "IN_PROGRESS":
      return "info";

    default:
      return "warning";
  }
}

function releaseVariant(status?: string) {
  switch (status) {
    case "AVAILABLE":
      return "success";

    case "QUARANTINE":
      return "warning";

    case "REJECTED":
      return "danger";

    default:
      return "warning";
  }
}

function stockColor(remaining: number) {
  if (remaining <= 20) {
    return "text-red-400";
  }

  if (remaining <= 50) {
    return "text-yellow-400";
  }

  return "text-green-400";
}

function stockLabel(remaining: number) {
  if (remaining <= 20) {
    return "Low Stock";
  }

  if (remaining <= 50) {
    return "Medium";
  }

  return "Available";
}

function formatStatus(status?: string) {
  if (!status) {
    return "—";
  }

  return status.replace(/_/g, " ");
}

export default function MaterialsTable({
  materials,
  loading,
  error,
  onArchived,
  canWrite,
  isAdmin,
}: MaterialsTableProps) {
  const [deletingId, setDeletingId] =
    useState<string | null>(null);

  async function handleDelete(material: RawMaterial) {
    const confirmed = window.confirm(
      `Archive "${material.name}" (${material.lotNo})? Its quality and stock history will be kept.`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setDeletingId(material.id);

      await archiveRawMaterial(material.id);

      onArchived?.(material.id);
    } catch (err) {
      console.error(
        "Failed to archive raw material:",
        err,
      );

      window.alert(
        "The raw material could not be archived. Please try again.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  if (loading) {
    return (
      <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
        <div className="flex min-h-[320px] items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />

            <p className="text-sm text-zinc-400">
              Loading raw materials...
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="rounded-2xl border border-red-900/50 bg-zinc-900/80 shadow-xl">
        <div className="flex min-h-[320px] items-center justify-center px-6">
          <div className="max-w-md text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-xl text-red-400">
              !
            </div>

            <h3 className="text-sm font-semibold text-zinc-200">
              Unable to load raw materials
            </h3>

            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {error}
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-zinc-800 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-semibold tracking-tight text-white">
              Raw Materials Inventory
            </h2>

            <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-400">
              {materials.length} records
            </span>
          </div>

          <p className="mt-1 text-sm text-zinc-500">
            Track incoming raw materials across all warehouses.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2 text-sm">
            <span className="text-zinc-500">Total</span>{" "}
            <span className="font-semibold text-amber-400">
              {materials.length}
            </span>
          </div>

          {canWrite && <Link
            href="/raw-materials/new"
            className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-black transition hover:bg-amber-400"
          >
            + Add Material
          </Link>}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1250px] text-sm">
          <thead className="border-b border-zinc-800 bg-zinc-950/60">
            <tr>
              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                #
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Lot No
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Material
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Supplier
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Warehouse
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Stock
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                COA
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Analysis
              </th>

              <th className="px-6 py-4 text-left text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Release
              </th>

              <th className="px-6 py-4 text-center text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Actions
              </th>
            </tr>
          </thead>

          <tbody>
            {materials.length === 0 ? (
              <tr>
                <td
                  colSpan={10}
                  className="px-6 py-16 text-center"
                >
                  <div className="mx-auto max-w-sm">
                    <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-zinc-800 text-zinc-500">
                      —
                    </div>

                    <h3 className="text-sm font-semibold text-zinc-300">
                      No raw materials found
                    </h3>

                    <p className="mt-2 text-sm text-zinc-500">
                      Try changing your search or filters.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              materials.map((material, index) => (
                <tr
                  key={material.id}
                  className="group border-b border-zinc-800/70 transition hover:bg-zinc-800/40"
                >
                  {/* Index */}
                  <td className="px-6 py-4 text-zinc-600">
                    {String(index + 1).padStart(2, "0")}
                  </td>

                  {/* Lot */}
                  <td className="px-6 py-4">
                    <Link
                      href={`/raw-materials/${material.id}`}
                      className="font-mono text-xs font-medium text-zinc-300 transition hover:text-amber-400"
                    >
                      {material.lotNo}
                    </Link>
                  </td>

                  {/* Material */}
                  <td className="px-6 py-4">
                    <div className="min-w-[180px]">
                      <Link
                        href={`/raw-materials/${material.id}`}
                        className="font-semibold text-zinc-100 transition hover:text-amber-400"
                      >
                        {material.name}
                      </Link>

                      <div className="mt-1 text-xs text-zinc-600">
                        Raw Material
                      </div>
                    </div>
                  </td>

                  {/* Supplier */}
                  <td className="px-6 py-4">
                    <span className="text-zinc-400">
                      {material.supplier}
                    </span>
                  </td>

                  {/* Warehouse */}
                  <td className="px-6 py-4">
                    <span className="inline-flex rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-400">
                      {material.warehouse}
                    </span>
                  </td>

                  {/* Stock */}
                  <td className="px-6 py-4">
                    <div className="flex min-w-[110px] flex-col gap-1">
                      <span
                        className={`font-semibold ${stockColor(
                          material.remaining,
                        )}`}
                      >
                        {material.remaining} {material.unit}
                      </span>

                      <span
                        className={`text-[10px] font-medium uppercase tracking-wider ${stockColor(
                          material.remaining,
                        )}`}
                      >
                        {stockLabel(material.remaining)}
                      </span>
                    </div>
                  </td>

                  {/* COA */}
                  <td className="px-6 py-4">
                    <StatusBadge
                      text={formatStatus(material.coaStatus)}
                      variant={coaVariant(material.coaStatus)}
                    />
                  </td>

                  {/* Analysis */}
                  <td className="px-6 py-4">
                    <StatusBadge
                      text={formatStatus(material.analysisStatus)}
                      variant={analysisVariant(
                        material.analysisStatus,
                      )}
                    />
                  </td>

                  {/* Release */}
                  <td className="px-6 py-4">
                    <StatusBadge
                      text={formatStatus(material.releaseStatus)}
                      variant={releaseVariant(
                        material.releaseStatus,
                      )}
                    />
                  </td>

                  {/* Actions */}
                  <td className="px-6 py-4">
                    <div className="flex justify-center gap-2">
                      <Link
                        href={`/raw-materials/${material.id}`}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-sky-500 hover:bg-sky-500/10 hover:text-sky-400"
                      >
                        View
                      </Link>

                      {canWrite && <Link
                        href={`/raw-materials/${material.id}/edit`}
                        className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-amber-500 hover:bg-amber-500/10 hover:text-amber-400"
                      >
                        Edit
                      </Link>}

                      {isAdmin && <button
                        type="button"
                        onClick={() =>
                          handleDelete(material)
                        }
                        disabled={
                          deletingId === material.id
                        }
                        title="Archive raw material"
                        className="rounded-lg border border-red-900/50 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:border-red-500 hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {deletingId === material.id
                          ? "Archiving..."
                          : "Archive"}
                      </button>}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      {materials.length > 0 && (
        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/30 px-6 py-4">
          <p className="text-xs text-zinc-600">
            Showing{" "}
            <span className="font-medium text-zinc-400">
              {materials.length}
            </span>{" "}
            raw material records
          </p>

          <div className="flex items-center gap-2 text-xs text-zinc-600">
            <span className="h-2 w-2 rounded-full bg-green-400" />
            Inventory connected
          </div>
        </div>
      )}
    </section>
  );
}
