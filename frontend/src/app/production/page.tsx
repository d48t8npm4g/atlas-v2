"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { useCurrentUser } from "@/lib/useCurrentUser";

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
  updatedAt: string;
  materials: {
    id: string;
    quantityUsed: number;
    unit: string;
    rawMaterial: {
      lotNo: string;
      name: string;
      remaining: number;
      unit: string;
      releaseStatus: string;
    };
  }[];
}

const API_URL = API_BASE_URL;

function getStatusClass(status: ProductionBatchStatus) {
  switch (status) {
    case "COMPLETED":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400";
    case "IN_PROGRESS":
      return "border-blue-500/30 bg-blue-500/10 text-blue-400";
    case "CANCELLED":
      return "border-red-500/30 bg-red-500/10 text-red-400";
    default:
      return "border-yellow-500/30 bg-yellow-500/10 text-yellow-400";
  }
}

function formatStatus(status: ProductionBatchStatus) {
  return status.replace("_", " ");
}

export default function ProductionPage() {
  const router = useRouter();
  const { canWrite } = useCurrentUser();

  const [batches, setBatches] = useState<ProductionBatch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadBatches() {
      try {
        setLoading(true);
        setError(null);

        const response = await apiFetch(
          API_URL + "/production-batches",
          {
            cache: "no-store",
          },
        );

        if (!response.ok) {
          throw new Error("Production batches could not be loaded.");
        }

        const data = await response.json();
        setBatches(data);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred.",
        );
      } finally {
        setLoading(false);
      }
    }

    loadBatches();
  }, []);

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1500px]">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <div className="mb-2 flex items-center gap-3">
              <h1 className="text-3xl font-semibold">Production</h1>

              <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs text-zinc-400">
                {batches.length} batches
              </span>
            </div>

            <p className="text-sm text-zinc-500">
              Manage production batches and material consumption.
            </p>
          </div>

          {canWrite && <button
            type="button"
            onClick={() => router.push("/production/create")}
            className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-amber-400"
          >
            + Create Batch
          </button>}
        </div>

        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Total Batches
            </p>
            <p className="mt-2 text-2xl font-semibold">
              {batches.length}
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Planned
            </p>
            <p className="mt-2 text-2xl font-semibold text-yellow-400">
              {batches.filter((batch) => batch.status === "PLANNED").length}
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              In Progress
            </p>
            <p className="mt-2 text-2xl font-semibold text-blue-400">
              {batches.filter((batch) => batch.status === "IN_PROGRESS").length}
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Completed
            </p>
            <p className="mt-2 text-2xl font-semibold text-emerald-400">
              {batches.filter((batch) => batch.status === "COMPLETED").length}
            </p>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">
          <div className="border-b border-zinc-800 px-6 py-5">
            <h2 className="text-lg font-semibold">Production Batches</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Production planning and material usage overview.
            </p>
          </div>

          {loading && (
            <div className="px-6 py-12 text-center text-sm text-zinc-500">
              Loading production batches...
            </div>
          )}

          {error && (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-red-400">{error}</p>
            </div>
          )}

          {!loading && !error && batches.length === 0 && (
            <div className="px-6 py-12 text-center">
              <p className="text-sm text-zinc-500">
                No production batches found.
              </p>
            </div>
          )}

          {!loading && !error && batches.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-zinc-800 text-left">
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Batch No
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Product
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Planned
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Actual
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Materials
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Status
                    </th>
                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Action
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {batches.map((batch) => (
                    <tr
                      key={batch.id}
                      className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                    >
                      <td className="px-6 py-5">
                        <span className="font-medium text-white">
                          {batch.batchNo}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <div>
                          <p className="font-medium text-white">
                            {batch.productName}
                          </p>
                          <p className="mt-1 text-xs text-zinc-500">
                            Production batch
                          </p>
                        </div>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-medium text-zinc-200">
                          {batch.plannedQuantity ?? "-"} {batch.unit ?? ""}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-medium text-zinc-200">
                          {batch.actualQuantity ?? "-"}{" "}
                          {batch.actualQuantity ? batch.unit : ""}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
                          {batch.materials.length} material
                          {batch.materials.length !== 1 ? "s" : ""}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span
                          className={
                            "inline-flex rounded-full border px-3 py-1.5 text-xs font-medium " +
                            getStatusClass(batch.status)
                          }
                        >
                          {formatStatus(batch.status)}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <button
                          type="button"
                          onClick={() =>
                            router.push("/production/" + batch.id)
                          }
                          className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {!loading && !error && batches.length > 0 && (
          <div className="mt-4 flex items-center justify-between text-sm text-zinc-500">
            <span>
              Showing {batches.length} production batch
              {batches.length !== 1 ? "es" : ""}
            </span>

            <span className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Production connected
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
