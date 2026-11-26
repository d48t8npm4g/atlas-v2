"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { isProductionBatchSummary } from "../productionBatch";

interface ProductionLineOption {
  id: string;
  code: string;
  name: string;
  targetDurationMinutes: number | null;
  isActive: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isProductionLineList(
  value: unknown,
): value is { data: ProductionLineOption[] } {
  return (
    isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every(
      (line) =>
        isRecord(line) &&
        typeof line.id === "string" &&
        typeof line.code === "string" &&
        typeof line.name === "string" &&
        typeof line.isActive === "boolean" &&
        (line.targetDurationMinutes === null ||
          Number.isSafeInteger(line.targetDurationMinutes)),
    )
  );
}

const API_URL = API_BASE_URL;

export default function CreateBatchPage() {
  const router = useRouter();
  const { canManageProduction, loading: userLoading } = useCurrentUser();

  const [batchNo, setBatchNo] = useState("");
  const [productName, setProductName] = useState("");
  const [plannedQuantity, setPlannedQuantity] = useState("");
  const [unit, setUnit] = useState("kg");
  const [productionLineId, setProductionLineId] = useState("");
  const [productionLines, setProductionLines] = useState<
    ProductionLineOption[]
  >([]);
  const [linesError, setLinesError] = useState("");

  const [loading, setLoading] = useState(false);
  const createInFlight = useRef(false);
  const navigationTimeout = useRef<number | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (!userLoading && !canManageProduction) router.replace("/production");
  }, [canManageProduction, router, userLoading]);

  useEffect(() => {
    if (userLoading || !canManageProduction) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const response = await apiFetch(`${API_URL}/production-lines`, {
            cache: "no-store",
          });
          const result = await readApiResponse(
            response,
            "Load production lines",
            isProductionLineList,
          );
          if (active)
            setProductionLines(result.data.filter((line) => line.isActive));
        } catch (loadError) {
          if (active)
            setLinesError(
              loadError instanceof Error
                ? loadError.message
                : "Hat listesi yüklenemedi.",
            );
        }
      })();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [canManageProduction, userLoading]);

  useEffect(
    () => () => {
      if (navigationTimeout.current !== null) {
        window.clearTimeout(navigationTimeout.current);
      }
    },
    [],
  );

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createInFlight.current || loading || success) return;
    setError("");
    setSuccess("");

    const cleanBatchNo = batchNo.trim();
    const cleanProductName = productName.trim();

    if (!cleanBatchNo) {
      setError("Batch No is required.");
      return;
    }

    if (!cleanProductName) {
      setError("Product Name is required.");
      return;
    }

    let quantity: number | undefined;

    if (plannedQuantity.trim() !== "") {
      quantity = Number(plannedQuantity);

      if (!Number.isFinite(quantity) || quantity <= 0) {
        setError("Planned Quantity must be greater than zero.");
        return;
      }
    }

    try {
      createInFlight.current = true;
      setLoading(true);

      const body: {
        batchNo: string;
        productName: string;
        plannedQuantity?: number;
        unit?: string;
        productionLineId?: string;
      } = {
        batchNo: cleanBatchNo,
        productName: cleanProductName,
        unit,
      };

      if (quantity !== undefined) {
        body.plannedQuantity = quantity;
      }
      if (productionLineId) body.productionLineId = productionLineId;

      const response = await apiFetch(API_URL + "/production-batches", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const createdBatch = await readApiResponse(
        response,
        "Create production batch",
        isProductionBatchSummary,
      );

      setSuccess(`${createdBatch.batchNo} created successfully.`);

      navigationTimeout.current = window.setTimeout(() => {
        navigationTimeout.current = null;
        router.push("/production");
        router.refresh();
      }, 500);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "An unexpected error occurred.",
      );
    } finally {
      createInFlight.current = false;
      setLoading(false);
    }
  };

  if (userLoading || !canManageProduction) return null;

  return (
    <div className="text-white">
      <div className="mx-auto max-w-4xl">
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-3xl font-semibold">Create Production Batch</h1>

            <p className="mt-2 text-sm text-zinc-500">
              Create a new production batch and define its planned output.
            </p>
          </div>

          <button
            type="button"
            onClick={() => router.push("/production")}
            disabled={loading || Boolean(success)}
            className="rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            Back
          </button>
        </div>

        <div className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-6">
          <form onSubmit={handleCreate}>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div>
                <label
                  htmlFor="batch-number"
                  className="mb-2 block text-sm font-medium text-zinc-300"
                >
                  Batch No
                </label>

                <input
                  id="batch-number"
                  type="text"
                  value={batchNo}
                  onChange={(e) => setBatchNo(e.target.value)}
                  maxLength={100}
                  placeholder="e.g. PB-2026-003"
                  required
                  disabled={loading || Boolean(success)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="product-name"
                  className="mb-2 block text-sm font-medium text-zinc-300"
                >
                  Product Name
                </label>

                <input
                  id="product-name"
                  type="text"
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  maxLength={200}
                  placeholder="e.g. Propolis Drops"
                  required
                  disabled={loading || Boolean(success)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="planned-quantity"
                  className="mb-2 block text-sm font-medium text-zinc-300"
                >
                  Planned Quantity
                </label>

                <input
                  id="planned-quantity"
                  type="number"
                  min="0.0000001"
                  step="any"
                  value={plannedQuantity}
                  onChange={(e) => setPlannedQuantity(e.target.value)}
                  placeholder="e.g. 500"
                  disabled={loading || Boolean(success)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-600 focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="production-unit"
                  className="mb-2 block text-sm font-medium text-zinc-300"
                >
                  Unit
                </label>

                <select
                  id="production-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  disabled={loading || Boolean(success)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="kg">kg</option>
                  <option value="g">g</option>
                  <option value="L">L</option>
                  <option value="mL">mL</option>
                  <option value="pcs">pcs</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label
                  htmlFor="production-line"
                  className="mb-2 block text-sm font-medium text-zinc-300"
                >
                  Üretim hattı
                </label>
                <select
                  id="production-line"
                  value={productionLineId}
                  onChange={(event) => setProductionLineId(event.target.value)}
                  disabled={loading || Boolean(success)}
                  className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none focus:border-amber-500 disabled:opacity-60"
                >
                  <option value="">Hat seçilmedi</option>
                  {productionLines.map((line) => (
                    <option key={line.id} value={line.id}>
                      {line.name} ({line.code})
                      {line.targetDurationMinutes
                        ? ` · ${line.targetDurationMinutes} dk hedef`
                        : ""}
                    </option>
                  ))}
                </select>
                {linesError && (
                  <p role="status" className="mt-2 text-xs text-amber-300">
                    Hat listesi alınamadı: {linesError}
                  </p>
                )}
                {!linesError && productionLines.length === 0 && (
                  <p className="mt-2 text-xs text-zinc-500">
                    Henüz aktif hat yok. Hat tanımı olmadan da parti
                    oluşturabilirsin.
                  </p>
                )}
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400"
              >
                {error}
              </div>
            )}

            {success && (
              <div
                role="status"
                className="mt-6 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-400"
              >
                {success}
              </div>
            )}

            <div className="mt-8 flex justify-end gap-3 border-t border-zinc-800 pt-6">
              <button
                type="button"
                onClick={() => router.push("/production")}
                disabled={loading || Boolean(success)}
                className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                Cancel
              </button>

              <button
                type="submit"
                disabled={loading || Boolean(success)}
                className="rounded-xl bg-amber-500 px-5 py-3 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? "Creating..." : "Create Batch"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
