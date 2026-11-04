"use client";

import {
  useEffect,
  useState,
  ChangeEvent,
  FormEvent,
} from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import { RawMaterial } from "../../types";
import { useCurrentUser } from "@/lib/useCurrentUser";
import {
  getRawMaterial,
  updateRawMaterial,
} from "../../services/rawMaterialService";

type FormState = Omit<
  RawMaterial,
  "id" | "quantity" | "remaining"
> & {
  quantity: string;
  remaining: string;
  adjustmentReason: string;
};

type StockSnapshot = {
  quantity: number;
  remaining: number;
  unit: string;
};

const INITIAL_FORM: FormState = {
  lotNo: "",
  name: "",
  supplier: "",
  warehouse: "",
  quantity: "",
  remaining: "",
  unit: "",
  coaStatus: "PENDING",
  analysisStatus: "WAITING",
  adjustmentReason: "",
};

function FieldLabel({
  children,
  required = false,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-zinc-500">
      {children}
      {required && (
        <span className="ml-1 text-amber-400">*</span>
      )}
    </label>
  );
}

const inputClass =
  "w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20";

const selectClass =
  "w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-200 outline-none transition focus:border-amber-500 focus:ring-1 focus:ring-amber-500/20";

export default function EditRawMaterialPage() {
  const params = useParams();
  const router = useRouter();
  const { canWrite, loading: userLoading } = useCurrentUser();

  const id = params?.id as string;

  const [form, setForm] =
    useState<FormState>(INITIAL_FORM);
  const [stockSnapshot, setStockSnapshot] =
    useState<StockSnapshot | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    if (!userLoading && !canWrite) router.replace("/raw-materials");
  }, [canWrite, router, userLoading]);

  useEffect(() => {
    if (!id) return;

    let active = true;

    async function loadRawMaterial() {
      setLoading(true);
      setError("");

      try {
        const data = await getRawMaterial(id);

        if (!active) return;

        setForm({
          lotNo: data.lotNo,
          name: data.name,
          supplier: data.supplier,
          warehouse: data.warehouse,
          quantity: String(data.quantity),
          remaining: String(data.remaining),
          unit: data.unit,
          coaStatus: data.coaStatus,
          analysisStatus: data.analysisStatus,
          adjustmentReason: "",
        });
        setStockSnapshot({
          quantity: data.quantity,
          remaining: data.remaining,
          unit: data.unit,
        });
      } catch (err) {
        console.error(
          "Failed to load raw material:",
          err,
        );

        if (!active) return;

        setError(
          "Raw material could not be loaded. Please check the backend connection.",
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadRawMaterial();

    return () => {
      active = false;
    };
  }, [id]);

  function handleChange(
    event: ChangeEvent<
      HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
    >,
  ) {
    const { name, value } = event.target;

    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function handleSubmit(
    event: FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();

    setError("");
    setSuccess("");

    if (!form.lotNo.trim()) {
      setError("Lot No is required.");
      return;
    }

    if (!form.name.trim()) {
      setError("Material name is required.");
      return;
    }

    if (!form.supplier.trim()) {
      setError("Supplier is required.");
      return;
    }

    if (!form.warehouse.trim()) {
      setError("Warehouse is required.");
      return;
    }

    if (!form.unit.trim()) {
      setError("Unit is required.");
      return;
    }

    const quantity = Number(form.quantity);
    const remaining = Number(form.remaining);

    if (
      form.quantity === "" ||
      Number.isNaN(quantity)
    ) {
      setError("Quantity is required.");
      return;
    }

    if (
      form.remaining === "" ||
      Number.isNaN(remaining)
    ) {
      setError("Remaining quantity is required.");
      return;
    }

    if (quantity < 0) {
      setError("Quantity cannot be negative.");
      return;
    }

    if (remaining < 0) {
      setError("Remaining quantity cannot be negative.");
      return;
    }

    if (remaining > quantity) {
      setError(
        "Remaining quantity cannot be greater than the original quantity.",
      );
      return;
    }

    const inventoryChanged = Boolean(
      stockSnapshot &&
        (quantity !== stockSnapshot.quantity ||
          remaining !== stockSnapshot.remaining ||
          form.unit.trim() !== stockSnapshot.unit),
    );
    if (inventoryChanged && !form.adjustmentReason.trim()) {
      setError("Explain why the stock quantity or unit is changing.");
      return;
    }

    try {
      setSaving(true);

      const updateData = {
        lotNo: form.lotNo.trim(),
        name: form.name.trim(),
        supplier: form.supplier.trim(),
        warehouse: form.warehouse.trim(),
        quantity,
        remaining,
        unit: form.unit.trim(),
        coaStatus: form.coaStatus,
        analysisStatus: form.analysisStatus,
        ...(inventoryChanged
          ? { adjustmentReason: form.adjustmentReason.trim() }
          : {}),
      };
      await updateRawMaterial(id, updateData);

      setSuccess(
        "Raw material updated successfully.",
      );

      setTimeout(() => {
        router.push(`/raw-materials/${id}`);
      }, 700);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "The raw material could not be updated.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1200px] items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="h-9 w-9 motion-safe:animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />

            <p className="text-sm text-zinc-500">
              Loading raw material...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (error && !form.name) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1200px] items-center justify-center">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-xl text-red-400">
              !
            </div>

            <h1 className="mt-4 text-lg font-semibold text-zinc-100">
              Unable to load raw material
            </h1>

            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {error}
            </p>

            <Link
              href="/raw-materials"
              className="mt-6 inline-flex rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
            >
              Back to Raw Materials
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const quantityNumber =
    form.quantity === ""
      ? 0
      : Number(form.quantity);

  const remainingNumber =
    form.remaining === ""
      ? 0
      : Number(form.remaining);

  const remainingPercentage =
    quantityNumber > 0
      ? Math.min(
          Math.max(
            (remainingNumber / quantityNumber) * 100,
            0,
          ),
          100,
        )
      : 0;

  const stockNeedsReason = Boolean(
    stockSnapshot &&
      (quantityNumber !== stockSnapshot.quantity ||
        remainingNumber !== stockSnapshot.remaining ||
        form.unit.trim() !== stockSnapshot.unit),
  );

  if (userLoading || !canWrite) return null;

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1200px]">
        {/* Breadcrumb */}
        <div className="mb-6 flex items-center gap-2 text-sm">
          <Link
            href="/raw-materials"
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            Raw Materials
          </Link>

          <span className="text-zinc-700">/</span>

          <Link
            href={`/raw-materials/${id}`}
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            {form.name || "Material"}
          </Link>

          <span className="text-zinc-700">/</span>

          <span className="text-zinc-300">
            Edit
          </span>
        </div>

        {/* Header */}
        <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="mb-3 inline-flex items-center rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-medium text-amber-400">
              EDIT MODE
            </div>

            <h1 className="text-2xl font-semibold tracking-tight text-white lg:text-3xl">
              Edit Raw Material
            </h1>

            <p className="mt-2 text-sm text-zinc-500">
              Update the inventory and quality information for this
              raw material.
            </p>
          </div>

          <Link
            href={`/raw-materials/${id}`}
            className="inline-flex w-fit rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
          >
            ← Back to Details
          </Link>
        </div>

        {/* Alerts */}
        {error && (
          <div role="alert" className="mb-6 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-400">
            {error}
          </div>
        )}

        {success && (
          <div role="status" className="mb-6 rounded-xl border border-green-500/20 bg-green-500/10 px-4 py-3 text-sm text-green-400">
            {success}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Material Information */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
            <div className="border-b border-zinc-800 px-6 py-5">
              <h2 className="text-base font-semibold text-zinc-100">
                Material Information
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Basic identification and supplier information.
              </p>
            </div>

            <div className="grid gap-6 p-6 md:grid-cols-2">
              <div>
                <FieldLabel required>
                  Lot No
                </FieldLabel>

                <input
                  name="lotNo"
                  value={form.lotNo}
                  onChange={handleChange}
                  placeholder="e.g. HP-2026-001"
                  className={inputClass}
                />
              </div>

              <div>
                <FieldLabel required>
                  Material Name
                </FieldLabel>

                <input
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder="e.g. Ham Propolis"
                  className={inputClass}
                />
              </div>

              <div>
                <FieldLabel required>
                  Supplier
                </FieldLabel>

                <input
                  name="supplier"
                  value={form.supplier}
                  onChange={handleChange}
                  placeholder="Supplier name"
                  className={inputClass}
                />
              </div>

              <div>
                <FieldLabel required>
                  Warehouse
                </FieldLabel>

                <input
                  name="warehouse"
                  value={form.warehouse}
                  onChange={handleChange}
                  placeholder="e.g. A-01"
                  className={inputClass}
                />
              </div>

              <div>
                <FieldLabel required>
                  Unit
                </FieldLabel>

                <input
                  name="unit"
                  value={form.unit}
                  onChange={handleChange}
                  placeholder="e.g. kg"
                  className={inputClass}
                />
                <p className="mt-2 text-xs leading-5 text-zinc-500">
                  Changing the unit is blocked after stock movements exist so the recorded history stays consistent.
                </p>
              </div>
            </div>
          </section>

          {/* Stock */}
          <section className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
            <div className="border-b border-zinc-800 px-6 py-5">
              <h2 className="text-base font-semibold text-zinc-100">
                Stock Information
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Current quantity and remaining inventory.
              </p>
            </div>

            <div className="grid gap-6 p-6 md:grid-cols-2">
              <div>
                <FieldLabel required>
                  Original Quantity
                </FieldLabel>

                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    name="quantity"
                    value={form.quantity}
                    onChange={handleChange}
                    className={`${inputClass} pr-16`}
                  />

                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-zinc-600">
                    {form.unit || "unit"}
                  </span>
                </div>
              </div>

              <div>
                <FieldLabel required>
                  Remaining Quantity
                </FieldLabel>

                <div className="relative">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    name="remaining"
                    value={form.remaining}
                    onChange={handleChange}
                    className={`${inputClass} pr-16`}
                  />

                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-zinc-600">
                    {form.unit || "unit"}
                  </span>
                </div>
              </div>
            </div>

            {stockNeedsReason && (
              <div className="border-t border-zinc-800 px-6 py-5">
                <label
                  className="mb-2 block text-sm font-medium text-zinc-300"
                  htmlFor="adjustment-reason"
                >
                  Reason for stock change <span className="text-amber-400">*</span>
                </label>
                <textarea
                  id="adjustment-reason"
                  name="adjustmentReason"
                  value={form.adjustmentReason}
                  onChange={handleChange}
                  maxLength={500}
                  required
                  rows={3}
                  placeholder="Explain why the quantity or unit is changing."
                  className={`${inputClass} resize-y`}
                />
                <p className="mt-2 text-xs text-zinc-500">
                  This reason is saved to the lot&apos;s stock movement history.
                </p>
              </div>
            )}

            {quantityNumber > 0 && (
              <div className="border-t border-zinc-800 px-6 py-5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="text-zinc-600">
                    Remaining stock
                  </span>

                  <span className="text-zinc-400">
                    {remainingPercentage.toFixed(0)}%
                  </span>
                </div>

                <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-amber-500 transition-all"
                    style={{
                      width: `${remainingPercentage}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Quality */}
          <section className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
            <div className="border-b border-zinc-800 px-6 py-5">
              <h2 className="text-base font-semibold text-zinc-100">
                Quality Status
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Update the current COA and laboratory analysis
                status.
              </p>
            </div>

            <div className="grid gap-6 p-6 md:grid-cols-2">
              <div>
                <FieldLabel>
                  COA Status
                </FieldLabel>

                <select
                  name="coaStatus"
                  value={form.coaStatus}
                  onChange={handleChange}
                  className={selectClass}
                >
                  <option value="PENDING">
                    Pending
                  </option>

                  <option value="APPROVED">
                    Approved
                  </option>

                  <option value="REJECTED">
                    Rejected
                  </option>
                </select>

                <p className="mt-2 text-xs text-zinc-600">
                  Certificate of Analysis status
                </p>
              </div>

              <div>
                <FieldLabel>
                  Analysis Status
                </FieldLabel>

                <select
                  name="analysisStatus"
                  value={form.analysisStatus}
                  onChange={handleChange}
                  className={selectClass}
                >
                  <option value="WAITING">
                    Waiting
                  </option>

                  <option value="IN_PROGRESS">
                    In Progress
                  </option>

                  <option value="COMPLETED">
                    Completed
                  </option>
                </select>

                <p className="mt-2 text-xs text-zinc-600">
                  Laboratory analysis status
                </p>
              </div>
            </div>
          </section>

          {/* Actions */}
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link
              href={`/raw-materials/${id}`}
              className="rounded-xl border border-zinc-700 bg-zinc-950 px-6 py-3 text-center text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
            >
              Cancel
            </Link>

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-amber-500 px-6 py-3 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving
                ? "Saving Changes..."
                : "Save Changes"}
            </button>
          </div>
        </form>

        {/* Footer information */}
        <div className="mt-6 rounded-xl border border-zinc-800/70 bg-zinc-900/40 px-5 py-4">
          <p className="text-xs leading-5 text-zinc-600">
            Changes made here are saved directly to the Atlas
            inventory database through the raw material API.
          </p>
        </div>
      </div>
    </div>
  );
}
