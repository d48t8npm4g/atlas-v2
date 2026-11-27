"use client";

import { type FormEvent, useRef, useState } from "react";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";

type BatchOption = { id: string; batchNo: string; status: string };
type Allocation = {
  productionBatchId: string;
  batchNo: string;
  durationMinutes: number;
  amount: string;
};
type AllocationResponse = {
  id: string;
  currency: string;
  totalAmount: string;
  allocations: Allocation[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAllocationResponse(value: unknown): value is AllocationResponse {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.currency === "string" &&
    typeof value.totalAmount === "string" &&
    Array.isArray(value.allocations) &&
    value.allocations.every(
      (allocation) =>
        isRecord(allocation) &&
        typeof allocation.productionBatchId === "string" &&
        typeof allocation.batchNo === "string" &&
        typeof allocation.durationMinutes === "number" &&
        Number.isFinite(allocation.durationMinutes) &&
        typeof allocation.amount === "string",
    )
  );
}

export function SharedOverheadAllocationPanel({
  batches,
}: {
  batches: BatchOption[];
}) {
  const [selected, setSelected] = useState<Map<string, string>>(new Map());
  const [sourceReference, setSourceReference] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("TRY");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AllocationResponse | null>(null);
  const idempotencyKey = useRef<string | null>(null);

  function markChanged() {
    idempotencyKey.current = null;
    setError(null);
    setResult(null);
  }

  function toggleBatch(batch: BatchOption) {
    markChanged();
    setSelected((current) => {
      const next = new Map(current);
      if (next.has(batch.id)) next.delete(batch.id);
      else if (next.size < 100) next.set(batch.id, batch.batchNo);
      return next;
    });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setResult(null);
    if (selected.size < 2) {
      setError("Select at least two completed batches.");
      return;
    }
    if (!idempotencyKey.current) {
      idempotencyKey.current = window.crypto.randomUUID();
    }

    setSaving(true);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/cost/overhead-allocations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productionBatchIds: [...selected.keys()].sort(),
            sourceReference,
            amount: Number(amount),
            currency,
            note,
            idempotencyKey: idempotencyKey.current,
          }),
        },
      );
      const allocation = await readApiResponse(
        response,
        "Shared overhead allocation",
        isAllocationResponse,
      );
      setResult(allocation);
      idempotencyKey.current = null;
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Shared overhead could not be allocated.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Allocate shared overhead
          </h2>
          <p className="mt-1 max-w-3xl text-sm text-zinc-400">
            The amount is distributed by recorded active stage time. Paused
            downtime is excluded. All selected batches must use the same
            currency.
          </p>
        </div>
        <span className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300">
          {selected.size}/100 batches selected
        </span>
      </div>

      <div className="mb-5 grid max-h-44 gap-2 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950/60 p-3 sm:grid-cols-2 lg:grid-cols-3">
        {batches
          .filter((batch) => batch.status === "COMPLETED")
          .map((batch) => (
            <label
              key={batch.id}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-zinc-200 hover:bg-zinc-800/70"
            >
              <input
                type="checkbox"
                checked={selected.has(batch.id)}
                disabled={saving || (!selected.has(batch.id) && selected.size >= 100)}
                onChange={() => toggleBatch(batch)}
                className="h-4 w-4 accent-amber-500"
              />
              <span className="truncate">{batch.batchNo}</span>
            </label>
          ))}
        {batches.every((batch) => batch.status !== "COMPLETED") && (
          <p className="col-span-full py-2 text-sm text-zinc-500">
            No completed batches on this page. Use the batch filters or page
            controls to select completed batches.
          </p>
        )}
      </div>

      {selected.size > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {[...selected].map(([id, batchNo]) => (
            <button
              key={id}
              type="button"
              disabled={saving}
              onClick={() => {
                markChanged();
                setSelected((current) => {
                  const next = new Map(current);
                  next.delete(id);
                  return next;
                });
              }}
              className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300 hover:border-amber-500 hover:text-white"
              aria-label={`Remove batch ${batchNo} from shared overhead allocation`}
            >
              {batchNo} ×
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs text-zinc-400">
          Source reference
          <input
            required
            maxLength={120}
            value={sourceReference}
            onChange={(event) => {
              markChanged();
              setSourceReference(event.target.value);
            }}
            placeholder="Electricity invoice 2026-11"
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
          />
        </label>
        <label className="text-xs text-zinc-400">
          Amount
          <input
            required
            type="number"
            min="0.01"
            max="999999999999999"
            step="0.01"
            value={amount}
            onChange={(event) => {
              markChanged();
              setAmount(event.target.value);
            }}
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
          />
        </label>
        <label className="text-xs text-zinc-400">
          Currency
          <input
            required
            minLength={3}
            maxLength={3}
            value={currency}
            onChange={(event) => {
              markChanged();
              setCurrency(event.target.value.toUpperCase());
            }}
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm uppercase text-white outline-none focus:border-amber-500"
          />
        </label>
        <label className="text-xs text-zinc-400 sm:col-span-2 xl:col-span-1">
          Note
          <input
            required
            maxLength={500}
            value={note}
            onChange={(event) => {
              markChanged();
              setNote(event.target.value);
            }}
            placeholder="Shared monthly overhead"
            className="mt-1.5 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
          />
        </label>
        <button
          type="submit"
          disabled={saving || selected.size < 2 || selected.size > 100}
          className="self-end rounded-lg bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? "Allocating…" : "Allocate by active time"}
        </button>
      </form>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-800 bg-red-950/50 p-3 text-sm text-red-300">
          {error}
        </p>
      )}
      {result && (
        <div
          role="status"
          className="mt-4 rounded-xl border border-emerald-800 bg-emerald-950/40 p-4 text-sm text-emerald-200"
        >
          <p>
            {result.totalAmount} {result.currency} distributed by active
            production time.
          </p>
          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
            {result.allocations.map((allocation) => (
              <li key={allocation.productionBatchId}>
                <a
                  href={`/production/${encodeURIComponent(allocation.productionBatchId)}`}
                  className="underline decoration-emerald-700 underline-offset-2 hover:text-white"
                >
                  {allocation.batchNo}: {allocation.amount} {result.currency}
                  <span className="ml-1 text-emerald-400/80">
                    ({allocation.durationMinutes} active minutes)
                  </span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
