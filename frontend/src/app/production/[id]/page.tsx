"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch } from "@/lib/api";
import { useCurrentUser } from "@/lib/useCurrentUser";

type ProductionBatchStatus =
  | "PLANNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

interface ProductionBatchMaterial {
  id: string;
  quantityUsed: number;
  unit: string;
  createdAt: string;
  rawMaterial: {
    id: string;
    lotNo: string;
    name: string;
    supplier: string;
    warehouse: string;
    quantity: number;
    remaining: number;
    unit: string;
    coaStatus: string;
    analysisStatus: string;
    releaseStatus: string;
  };
}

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
  materials: ProductionBatchMaterial[];
}

interface RawMaterial {
  id: string;
  lotNo: string;
  name: string;
  supplier: string;
  warehouse: string;
  quantity: number;
  remaining: number;
  unit: string;
  coaStatus: string;
  analysisStatus: string;
  releaseStatus: string;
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

export default function ProductionBatchDetailPage() {
  const params = useParams();
  const router = useRouter();
  const { canWrite, isAdmin } = useCurrentUser();

  const id = params.id as string;

  const [batch, setBatch] = useState<ProductionBatch | null>(null);
  const [rawMaterials, setRawMaterials] = useState<RawMaterial[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadingMaterials, setLoadingMaterials] = useState(false);
  const [addingMaterial, setAddingMaterial] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [removingMaterialId, setRemovingMaterialId] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [materialError, setMaterialError] = useState<string | null>(null);
  const [materialSuccess, setMaterialSuccess] = useState("");

  const [showAddMaterial, setShowAddMaterial] = useState(false);
  const [selectedRawMaterialId, setSelectedRawMaterialId] = useState("");
  const [quantityUsed, setQuantityUsed] = useState("");

  // Complete Batch state
  const [showCompleteBatch, setShowCompleteBatch] = useState(false);
  const [actualQuantity, setActualQuantity] = useState("");

  async function loadBatch() {
    try {
      setLoading(true);
      setError(null);

      const response = await apiFetch(
        API_URL + "/production-batches/" + id,
        {
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error("Production batch could not be loaded.");
      }

      const data = await response.json();

      setBatch(data);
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

  async function loadRawMaterials() {
    try {
      setLoadingMaterials(true);
      setMaterialError(null);

      const response = await apiFetch(
        API_URL + "/raw-materials",
        {
          cache: "no-store",
        },
      );

      if (!response.ok) {
        throw new Error("Raw materials could not be loaded.");
      }

      const data = await response.json();

      const materials: RawMaterial[] = Array.isArray(data)
        ? data
        : Array.isArray(data?.data)
          ? data.data
          : [];

      setRawMaterials(
        materials.filter(
          (material: RawMaterial) =>
            material.releaseStatus === "AVAILABLE" &&
            Number(material.remaining) > 0,
        ),
      );
    } catch (err) {
      setMaterialError(
        err instanceof Error
          ? err.message
          : "Raw materials could not be loaded.",
      );
    } finally {
      setLoadingMaterials(false);
    }
  }

  useEffect(() => {
    if (!id) {
      return;
    }

    let cancelled = false;

    async function load() {
      try {
        const response = await apiFetch(
          API_URL + "/production-batches/" + id,
          {
            cache: "no-store",
          },
        );

        if (!response.ok) {
          throw new Error("Production batch could not be loaded.");
        }

        const data = await response.json();

        if (cancelled) {
          return;
        }

        setBatch(data);
        setError(null);
      } catch (err) {
        if (cancelled) {
          return;
        }

        setError(
          err instanceof Error
            ? err.message
            : "An unexpected error occurred.",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, [id]);

  async function updateStatus(status: ProductionBatchStatus) {
    if (!batch) {
      return;
    }

    try {
      setUpdatingStatus(true);
      setError(null);

      const response = await apiFetch(
        API_URL + "/production-batches/" + batch.id + "/status",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status,
          }),
        },
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);

        throw new Error(
          data?.message ?? "Status could not be updated.",
        );
      }

      await loadBatch();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Status update failed.",
      );
    } finally {
      setUpdatingStatus(false);
    }
  }

  function openAddMaterial() {
    setMaterialError(null);
    setMaterialSuccess("");
    setSelectedRawMaterialId("");
    setQuantityUsed("");
    setShowAddMaterial(true);

    loadRawMaterials();
  }

  function closeAddMaterial() {
    if (addingMaterial) {
      return;
    }

    setShowAddMaterial(false);
    setMaterialError(null);
    setMaterialSuccess("");
    setSelectedRawMaterialId("");
    setQuantityUsed("");
  }

  async function addMaterial() {
    if (!batch) {
      return;
    }

    setMaterialError(null);
    setMaterialSuccess("");

    if (!selectedRawMaterialId) {
      setMaterialError("Please select a raw material.");
      return;
    }

    const quantity = Number(quantityUsed);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      setMaterialError("Quantity used must be greater than zero.");
      return;
    }

    const selectedMaterial = rawMaterials.find(
      (material) => material.id === selectedRawMaterialId,
    );

    if (!selectedMaterial) {
      setMaterialError("Selected raw material could not be found.");
      return;
    }

    if (quantity > Number(selectedMaterial.remaining)) {
      setMaterialError(
        "Quantity exceeds the available stock of the selected material.",
      );
      return;
    }

    try {
      setAddingMaterial(true);

      const response = await apiFetch(
        API_URL +
          "/production-batches/" +
          batch.id +
          "/materials",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            rawMaterialId: selectedRawMaterialId,
            quantityUsed: quantity,
            unit: selectedMaterial.unit,
          }),
        },
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.message ?? "Raw material could not be added.",
        );
      }

      setMaterialSuccess("Raw material added successfully.");
      setSelectedRawMaterialId("");
      setQuantityUsed("");

      await loadBatch();
      await loadRawMaterials();
    } catch (err) {
      setMaterialError(
        err instanceof Error
          ? err.message
          : "Raw material could not be added.",
      );
    } finally {
      setAddingMaterial(false);
    }
  }

  async function removeMaterial(materialId: string) {
    if (!batch) {
      return;
    }

    const material = batch.materials.find(
      (item) => item.id === materialId,
    );

    if (!material) {
      return;
    }

    const confirmed = window.confirm(
      `${material.rawMaterial.lotNo} lotunu bu production batch'ten kaldırmak istediğinize emin misiniz?`,
    );

    if (!confirmed) {
      return;
    }

    try {
      setRemovingMaterialId(materialId);
      setMaterialError(null);
      setMaterialSuccess("");

      const response = await apiFetch(
        API_URL +
          "/production-batches/" +
          batch.id +
          "/materials/" +
          material.rawMaterial.id,
        {
          method: "DELETE",
        },
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.message ??
            "Raw material could not be removed.",
        );
      }

      setMaterialSuccess(
        "Raw material removed successfully.",
      );

      await loadBatch();
      await loadRawMaterials();
    } catch (err) {
      setMaterialError(
        err instanceof Error
          ? err.message
          : "Raw material could not be removed.",
      );
    } finally {
      setRemovingMaterialId(null);
    }
  }

  // ---------------------------------------------------------
  // COMPLETE BATCH
  // ---------------------------------------------------------

  function openCompleteBatch() {
    setError(null);
    setActualQuantity("");
    setShowCompleteBatch(true);
  }

  function closeCompleteBatch() {
    if (updatingStatus) {
      return;
    }

    setShowCompleteBatch(false);
    setActualQuantity("");
  }

  async function completeBatch() {
    if (!batch) {
      return;
    }

    const quantity = Number(actualQuantity);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError(
        "Actual quantity must be greater than zero when completing a production batch.",
      );
      return;
    }

    try {
      setUpdatingStatus(true);
      setError(null);

      const response = await apiFetch(
        API_URL + "/production-batches/" + batch.id + "/status",
        {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            status: "COMPLETED",
            actualQuantity: quantity,
          }),
        },
      );

      const data = await response.json().catch(() => null);

      if (!response.ok) {
        throw new Error(
          data?.message ?? "Production batch could not be completed.",
        );
      }

      setShowCompleteBatch(false);
      setActualQuantity("");

      await loadBatch();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Production batch could not be completed.",
      );
    } finally {
      setUpdatingStatus(false);
    }
  }

  const waitingForCurrentBatch =
    loading || (Boolean(id) && batch !== null && batch.id !== id);

  if (waitingForCurrentBatch) {
    return (
      <div className="text-white">
        <div className="mx-auto max-w-[1400px]">
          <p className="text-sm text-zinc-500">
            Loading production batch...
          </p>
        </div>
      </div>
    );
  }

  if (error && !batch) {
    return (
      <div className="text-white">
        <div className="mx-auto max-w-[1400px]">
          <button
            type="button"
            onClick={() => router.push("/production")}
            className="mb-6 text-sm text-zinc-400 hover:text-white"
          >
            ← Back to Production
          </button>

          <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-6">
            <p className="text-red-400">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!batch) {
    return null;
  }

  const canAddMaterial =
    canWrite &&
    (batch.status === "PLANNED" || batch.status === "IN_PROGRESS");

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1400px]">

        {/* BACK */}
        <button
          type="button"
          onClick={() => router.push("/production")}
          className="mb-6 text-sm text-zinc-400 transition hover:text-white"
        >
          ← Back to Production
        </button>

        {/* HEADER */}
        <div className="mb-8 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-semibold">
                {batch.batchNo}
              </h1>

              <span
                className={
                  "rounded-full border px-3 py-1.5 text-xs font-medium " +
                  getStatusClass(batch.status)
                }
              >
                {formatStatus(batch.status)}
              </span>
            </div>

            <p className="text-lg font-medium text-zinc-200">
              {batch.productName}
            </p>

            <p className="mt-1 text-sm text-zinc-500">
              Production batch details and material consumption.
            </p>
          </div>

          {canWrite && <div className="flex flex-wrap gap-2">

            {/* START PRODUCTION */}
            {batch.status === "PLANNED" && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={() => updateStatus("IN_PROGRESS")}
                className="rounded-xl bg-blue-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {updatingStatus
                  ? "Starting..."
                  : "Start Production"}
              </button>
            )}

            {/* COMPLETE BATCH */}
            {batch.status === "IN_PROGRESS" && (
              <button
                type="button"
                disabled={updatingStatus}
                onClick={openCompleteBatch}
                className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Complete Batch
              </button>
            )}

            {/* CANCEL */}
            {batch.status !== "COMPLETED" &&
              batch.status !== "CANCELLED" && (
                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => updateStatus("CANCELLED")}
                  className="rounded-xl border border-red-500/30 px-4 py-2.5 text-sm font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>
              )}
          </div>}
        </div>

        {/* ERROR */}
        {error && (
          <div className="mb-6 rounded-xl border border-red-500/20 bg-red-500/5 p-4">
            <p className="text-sm text-red-400">{error}</p>
          </div>
        )}

        {/* COMPLETE BATCH FORM */}
        {canWrite && showCompleteBatch && batch.status === "IN_PROGRESS" && (
          <div className="mb-6 rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-6">
            <div className="mb-5">
              <h2 className="text-lg font-semibold text-white">
                Complete Production Batch
              </h2>

              <p className="mt-1 text-sm text-zinc-400">
                Enter the actual quantity produced before completing
                this batch.
              </p>
            </div>

            <div className="max-w-md">
              <label className="mb-2 block text-sm font-medium text-zinc-300">
                Actual Quantity
              </label>

              <div className="flex gap-3">
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={actualQuantity}
                  onChange={(e) =>
                    setActualQuantity(e.target.value)
                  }
                  placeholder={
                    batch.plannedQuantity
                      ? String(batch.plannedQuantity)
                      : "e.g. 485"
                  }
                  disabled={updatingStatus}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
                />

                <div className="flex items-center rounded-xl border border-zinc-700 bg-zinc-900 px-4 text-sm text-zinc-400">
                  {batch.unit ?? ""}
                </div>
              </div>

              <p className="mt-2 text-xs text-zinc-500">
                Planned quantity:{" "}
                {batch.plannedQuantity ?? "-"}{" "}
                {batch.unit ?? ""}
              </p>

              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={completeBatch}
                  disabled={
                    updatingStatus ||
                    !actualQuantity
                  }
                  className="rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {updatingStatus
                    ? "Completing..."
                    : "Confirm Completion"}
                </button>

                <button
                  type="button"
                  onClick={closeCompleteBatch}
                  disabled={updatingStatus}
                  className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STATS */}
        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">

          {/* PLANNED */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Planned Quantity
            </p>

            <p className="mt-2 text-2xl font-semibold">
              {batch.plannedQuantity ?? "-"}{" "}
              {batch.unit ?? ""}
            </p>
          </div>

          {/* ACTUAL */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Actual Quantity
            </p>

            <p className="mt-2 text-2xl font-semibold">
              {batch.actualQuantity ?? "-"}{" "}
              {batch.actualQuantity !== null &&
              batch.actualQuantity !== undefined
                ? batch.unit ?? ""
                : ""}
            </p>
          </div>

          {/* MATERIALS */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Materials
            </p>

            <p className="mt-2 text-2xl font-semibold">
              {batch.materials.length}
            </p>
          </div>

          {/* CREATED */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Created
            </p>

            <p className="mt-2 text-sm font-medium text-zinc-200">
              {new Date(batch.createdAt).toLocaleString("tr-TR")}
            </p>
          </div>
        </div>

        {/* RAW MATERIALS */}
        <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/60">

          <div className="flex flex-col gap-4 border-b border-zinc-800 px-6 py-5 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-lg font-semibold">
                Raw Materials
              </h2>

              <p className="mt-1 text-sm text-zinc-500">
                Materials consumed by this production batch.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <span className="rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs text-zinc-400">
                {batch.materials.length} material
                {batch.materials.length !== 1 ? "s" : ""}
              </span>

              {canAddMaterial && (
                <button
                  type="button"
                  onClick={openAddMaterial}
                  className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
                >
                  + Add Material
                </button>
              )}
            </div>
          </div>

          {/* ADD MATERIAL FORM */}
          {showAddMaterial && canAddMaterial && (
            <div className="border-b border-zinc-800 bg-zinc-950/60 px-6 py-6">

              <div className="mb-5">
                <h3 className="text-base font-semibold text-white">
                  Add Raw Material
                </h3>

                <p className="mt-1 text-sm text-zinc-500">
                  Only released and available stock can be consumed.
                </p>
              </div>

              {loadingMaterials && (
                <p className="mb-4 text-sm text-zinc-500">
                  Loading available raw materials...
                </p>
              )}

              {materialError && (
                <div className="mb-4 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3">
                  <p className="text-sm text-red-400">
                    {materialError}
                  </p>
                </div>
              )}

              {materialSuccess && (
                <div className="mb-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3">
                  <p className="text-sm text-emerald-400">
                    {materialSuccess}
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_220px_auto]">

                {/* RAW MATERIAL */}
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-300">
                    Raw Material
                  </label>

                  <select
                    value={selectedRawMaterialId}
                    onChange={(e) =>
                      setSelectedRawMaterialId(e.target.value)
                    }
                    disabled={
                      addingMaterial ||
                      loadingMaterials
                    }
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="">
                      Select available raw material
                    </option>

                    {rawMaterials.map((material) => (
                      <option
                        key={material.id}
                        value={material.id}
                      >
                        {material.lotNo} — {material.name} —{" "}
                        {material.remaining} {material.unit}
                      </option>
                    ))}
                  </select>
                </div>

                {/* QUANTITY */}
                <div>
                  <label className="mb-2 block text-sm font-medium text-zinc-300">
                    Quantity Used
                  </label>

                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={quantityUsed}
                    onChange={(e) =>
                      setQuantityUsed(e.target.value)
                    }
                    placeholder="e.g. 20"
                    disabled={addingMaterial}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>

                {/* BUTTONS */}
                <div className="flex items-end gap-2">

                  <button
                    type="button"
                    onClick={addMaterial}
                    disabled={
                      addingMaterial ||
                      loadingMaterials ||
                      rawMaterials.length === 0
                    }
                    className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {addingMaterial ? "Adding..." : "Add"}
                  </button>

                  <button
                    type="button"
                    onClick={closeAddMaterial}
                    disabled={addingMaterial}
                    className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Close
                  </button>
                </div>
              </div>

              {!loadingMaterials &&
                rawMaterials.length === 0 && (
                  <p className="mt-4 text-sm text-amber-400">
                    No AVAILABLE raw material with remaining stock
                    was found.
                  </p>
                )}
            </div>
          )}

          {/* EMPTY MATERIALS */}
          {batch.materials.length === 0 &&
            !showAddMaterial && (
              <div className="px-6 py-12 text-center">
                <p className="text-sm text-zinc-500">
                  No raw materials have been added to this batch yet.
                </p>

                {canAddMaterial && (
                  <button
                    type="button"
                    onClick={openAddMaterial}
                    className="mt-4 text-sm font-medium text-amber-400 hover:text-amber-300"
                  >
                    Add the first raw material
                  </button>
                )}
              </div>
            )}

          {/* MATERIAL TABLE */}
          {batch.materials.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">

                <thead>
                  <tr className="border-b border-zinc-800 text-left">

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Lot No
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Material
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Used
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Remaining
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Release
                    </th>

                    <th className="px-6 py-4 text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Warehouse
                    </th>

                    <th className="px-6 py-4 text-right text-xs font-medium uppercase tracking-wider text-zinc-500">
                      Action
                    </th>

                  </tr>
                </thead>

                <tbody>
                  {batch.materials.map((material) => (
                    <tr
                      key={material.id}
                      className="border-b border-zinc-800 last:border-0 hover:bg-zinc-800/30"
                    >

                      <td className="px-6 py-5">
                        <span className="font-medium text-white">
                          {material.rawMaterial.lotNo}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <div>
                          <p className="font-medium text-white">
                            {material.rawMaterial.name}
                          </p>

                          <p className="mt-1 text-xs text-zinc-500">
                            {material.rawMaterial.supplier}
                          </p>
                        </div>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-semibold text-white">
                          {material.quantityUsed}{" "}
                          {material.unit}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="font-medium text-emerald-400">
                          {material.rawMaterial.remaining}{" "}
                          {material.rawMaterial.unit}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-400">
                          {material.rawMaterial.releaseStatus}
                        </span>
                      </td>

                      <td className="px-6 py-5">
                        <span className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs text-zinc-300">
                          {material.rawMaterial.warehouse}
                        </span>
                      </td>

                      <td className="px-6 py-5 text-right">
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => removeMaterial(material.id)}
                            disabled={removingMaterialId === material.id}
                            className="rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {removingMaterialId === material.id
                              ? "Removing..."
                              : "Remove"}
                          </button>
                        )}
                      </td>

                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* DATES */}
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Started At
            </p>

            <p className="mt-2 text-sm text-zinc-200">
              {batch.startedAt
                ? new Date(
                    batch.startedAt,
                  ).toLocaleString("tr-TR")
                : "Not started"}
            </p>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6">
            <p className="text-xs uppercase tracking-wider text-zinc-500">
              Completed At
            </p>

            <p className="mt-2 text-sm text-zinc-200">
              {batch.completedAt
                ? new Date(
                    batch.completedAt,
                  ).toLocaleString("tr-TR")
                : "Not completed"}
            </p>
          </div>

        </div>
      </div>
    </div>
  );
}
