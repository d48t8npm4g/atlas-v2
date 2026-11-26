"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createRawMaterial } from "../services/rawMaterialService";
import { useCurrentUser } from "@/lib/useCurrentUser";

export default function NewRawMaterialPage() {
  const router = useRouter();
  const { canManageRawMaterials, loading: userLoading } = useCurrentUser();

  const [lotNo, setLotNo] = useState("");
  const [name, setName] = useState("");
  const [supplier, setSupplier] = useState("");
  const [warehouse, setWarehouse] = useState("");

  const [quantity, setQuantity] = useState("");
  const [remaining, setRemaining] = useState("");

  const [unit, setUnit] = useState("kg");

  const [loading, setLoading] = useState(false);
  const createInFlight = useRef(false);

  useEffect(() => {
    if (!userLoading && !canManageRawMaterials)
      router.replace("/raw-materials");
  }, [canManageRawMaterials, router, userLoading]);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (createInFlight.current || loading) return;

    setError("");

    if (
      !lotNo.trim() ||
      !name.trim() ||
      !supplier.trim() ||
      !warehouse.trim() ||
      quantity === "" ||
      remaining === ""
    ) {
      setError(
        "Complete all required fields, including both stock quantities.",
      );
      return;
    }

    const parsedQuantity = Number(quantity);
    const parsedRemaining = Number(remaining);
    if (
      !Number.isFinite(parsedQuantity) ||
      !Number.isFinite(parsedRemaining) ||
      parsedQuantity < 0 ||
      parsedRemaining < 0
    ) {
      setError("Enter finite stock quantities of zero or more.");
      return;
    }
    if (parsedRemaining > parsedQuantity) {
      setError("Remaining stock cannot exceed the total quantity.");
      return;
    }

    try {
      createInFlight.current = true;
      setLoading(true);

      await createRawMaterial({
        lotNo: lotNo.trim(),
        name: name.trim(),
        supplier: supplier.trim(),
        warehouse: warehouse.trim(),
        quantity: parsedQuantity,
        remaining: parsedRemaining,
        unit: unit.trim(),
      });

      router.push("/raw-materials");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create raw material.",
      );
    } finally {
      createInFlight.current = false;
      setLoading(false);
    }
  }

  if (userLoading || !canManageRawMaterials) return null;

  return (
    <div className="text-white">
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-8 text-3xl font-bold">➕ New Raw Material</h1>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-8">
          {error && (
            <div
              role="alert"
              className="mb-6 rounded-lg border border-red-700 bg-red-900/30 p-3 text-red-300"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <div>
              <label htmlFor="lot-number" className="mb-2 block text-sm">
                Lot Number
              </label>

              <input
                id="lot-number"
                value={lotNo}
                maxLength={100}
                disabled={loading}
                onChange={(e) => setLotNo(e.target.value)}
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
                maxLength={200}
                disabled={loading}
                onChange={(e) => setName(e.target.value)}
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
                maxLength={200}
                disabled={loading}
                onChange={(e) => setSupplier(e.target.value)}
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
                maxLength={100}
                disabled={loading}
                onChange={(e) => setWarehouse(e.target.value)}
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
                  disabled={loading}
                  onChange={(e) => setQuantity(e.target.value)}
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
                  disabled={loading}
                  onChange={(e) => setRemaining(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                  required
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="unit" className="mb-2 block text-sm">
                  Unit
                </label>

                <select
                  id="unit"
                  value={unit}
                  disabled={loading}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-800 p-3"
                >
                  <option>kg</option>
                  <option>g</option>
                  <option>L</option>
                  <option>mL</option>
                  <option>pcs</option>
                </select>
              </div>

              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-sm text-zinc-300 sm:col-span-2">
                New lots start in quarantine. COA and analysis status are set
                from their records; add the COA and complete a lab analysis to
                make the lot available for production.
              </div>
            </div>

            <div className="flex gap-4 pt-6">
              <button
                type="submit"
                disabled={loading}
                className="rounded-lg bg-amber-500 px-6 py-3 font-semibold text-black transition hover:bg-amber-400 disabled:opacity-50"
              >
                {loading ? "Saving..." : "Save"}
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={() => router.push("/raw-materials")}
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
