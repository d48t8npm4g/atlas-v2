"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createRawMaterial } from "../services/rawMaterialService";
import {
  AnalysisStatus,
  CoaStatus,
} from "../types";
import { useCurrentUser } from "@/lib/useCurrentUser";

export default function NewRawMaterialPage() {
  const router = useRouter();
  const { canWrite, loading: userLoading } = useCurrentUser();

  const [lotNo, setLotNo] = useState("");
  const [name, setName] = useState("");
  const [supplier, setSupplier] = useState("");
  const [warehouse, setWarehouse] = useState("");

  const [quantity, setQuantity] = useState("");
  const [remaining, setRemaining] = useState("");

  const [unit, setUnit] = useState("kg");

  const [coaStatus, setCoaStatus] =
    useState<CoaStatus>("PENDING");

  const [analysisStatus, setAnalysisStatus] =
    useState<AnalysisStatus>("WAITING");

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!userLoading && !canWrite) router.replace("/raw-materials");
  }, [canWrite, router, userLoading]);
  const [error, setError] = useState("");

  async function handleSubmit(
    e: React.FormEvent<HTMLFormElement>,
  ) {
    e.preventDefault();

    setError("");

    if (
      !lotNo.trim() ||
      !name.trim() ||
      !supplier.trim() ||
      !warehouse.trim() ||
      quantity === "" ||
      remaining === ""
    ) {
      setError("Complete all required fields, including both stock quantities.");
      return;
    }

    try {
      setLoading(true);

      await createRawMaterial({
        lotNo: lotNo.trim(),
        name: name.trim(),
        supplier: supplier.trim(),
        warehouse: warehouse.trim(),
        quantity: Number(quantity),
        remaining: Number(remaining),
        unit: unit.trim(),
        coaStatus,
        analysisStatus,
      });

      router.push("/raw-materials");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create raw material.");
    } finally {
      setLoading(false);
    }
  }

  if (userLoading || !canWrite) return null;

  return (
    <div className="text-white">
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-8 text-3xl font-bold">
          ➕ New Raw Material
        </h1>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-8">

          {error && (
            <div role="alert" className="mb-6 rounded-lg border border-red-700 bg-red-900/30 p-3 text-red-300">
              {error}
            </div>
          )}

          <form
            onSubmit={handleSubmit}
            className="space-y-6"
          >
            <div>
              <label htmlFor="lot-number" className="mb-2 block text-sm">
                Lot Number
              </label>

              <input
                id="lot-number"
                value={lotNo}
                onChange={(e) =>
                  setLotNo(e.target.value)
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                required
              />
            </div>

            <div>
              <label htmlFor="material-name" className="mb-2 block text-sm">
                Material Name
              </label>

              <input
                id="material-name"
                value={name}
                onChange={(e) =>
                  setName(e.target.value)
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                required
              />
            </div>

            <div>
              <label htmlFor="supplier" className="mb-2 block text-sm">
                Supplier
              </label>

              <input
                id="supplier"
                value={supplier}
                onChange={(e) =>
                  setSupplier(e.target.value)
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                required
              />
            </div>

            <div>
              <label htmlFor="warehouse" className="mb-2 block text-sm">
                Warehouse
              </label>

              <input
                id="warehouse"
                value={warehouse}
                onChange={(e) =>
                  setWarehouse(e.target.value)
                }
                className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="quantity" className="mb-2 block text-sm">
                  Quantity
                </label>

                <input
                  id="quantity"
                  type="number"
                  min="0"
                  step="any"
                  value={quantity}
                  onChange={(e) =>
                    setQuantity(e.target.value)
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                  required
                />
              </div>

              <div>
                <label htmlFor="remaining" className="mb-2 block text-sm">
                  Remaining
                </label>

                <input
                  id="remaining"
                  type="number"
                  min="0"
                  step="any"
                  value={remaining}
                  onChange={(e) =>
                    setRemaining(e.target.value)
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div>
                <label className="mb-2 block text-sm">
                  Unit
                </label>

                <select
                  value={unit}
                  onChange={(e) =>
                    setUnit(e.target.value)
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                >
                  <option>kg</option>
                  <option>g</option>
                  <option>L</option>
                  <option>mL</option>
                  <option>pcs</option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm">
                  COA
                </label>

                <select
                  value={coaStatus}
                  onChange={(e) =>
                    setCoaStatus(
                      e.target.value as CoaStatus,
                    )
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                >
                  <option value="PENDING">
                    PENDING
                  </option>

                  <option value="APPROVED">
                    APPROVED
                  </option>

                  <option value="REJECTED">
                    REJECTED
                  </option>
                </select>
              </div>

              <div>
                <label className="mb-2 block text-sm">
                  Analysis
                </label>

                <select
                  value={analysisStatus}
                  onChange={(e) =>
                    setAnalysisStatus(
                      e.target.value as AnalysisStatus,
                    )
                  }
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                >
                  <option value="WAITING">
                    WAITING
                  </option>

                  <option value="IN_PROGRESS">
                    IN PROGRESS
                  </option>

                  <option value="COMPLETED">
                    COMPLETED
                  </option>
                </select>
              </div>
            </div>

            <div className="flex gap-4 pt-6">
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-amber-500 px-6 py-3 font-semibold text-black transition hover:bg-amber-400 disabled:opacity-50"
              >
                {loading
                  ? "Saving..."
                  : "Save"}
              </button>

              <button
                type="button"
                onClick={() =>
                  router.push("/raw-materials")
                }
                className="rounded-lg bg-zinc-700 px-6 py-3 hover:bg-zinc-600"
              >
                Cancel
              </button>
            </div>

          </form>
        </div>
      </div>
    </div>
  );
}
