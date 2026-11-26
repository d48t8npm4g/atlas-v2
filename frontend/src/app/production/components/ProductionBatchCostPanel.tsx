"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";

type CostSource = {
  purchaseInvoiceId: string;
  purchaseInvoiceLineId: string;
  supplier: string;
  invoiceNo: string;
  invoiceDate: string;
  postedAt: string | null;
  purchasedQuantity: number;
  unit: string;
  currency: string;
  netAmount: string;
  allocatedCosts: string;
  sourceUnitCost: string;
};

type CostMaterial = {
  id: string;
  rawMaterialId: string;
  lotNo: string;
  materialName: string;
  quantityUsed: number;
  unit: string;
  costStatus: "COSTED" | "NO_PURCHASE_SOURCE" | "MIXED_CURRENCY";
  unitCost: string | null;
  totalCost: string | null;
  currency: string | null;
  sourceCount: number;
  sources: CostSource[] | null;
  usedAt: string;
};

type CostExpense = {
  id: string;
  category: "LABOR" | "ENERGY" | "MACHINE" | "QUALITY" | "OVERHEAD" | "OTHER";
  sourceReference: string;
  amount: string;
  currency: string;
  note: string;
  actor: { id: string; name: string | null; email: string };
  reversesExpenseId: string | null;
  createdAt: string;
};

type CostCurrencySummary = {
  currency: string;
  materialCost: string;
  operatingExpenses: string;
  totalCost: string;
  unitCost: string | null;
  outputQuantity: number | null;
  outputUnit: string | null;
};

type CostReport = {
  status: "ESTIMATE";
  requiresExpenseReview: true;
  materialCostComplete: boolean;
  missingMaterialCostCount: number;
  currencies: CostCurrencySummary[];
  materials: CostMaterial[];
  expenses: CostExpense[];
};

type Props = {
  batchId: string;
  batchStatus: string;
  canManageCosts: boolean;
};

const CATEGORY_LABELS: Record<CostExpense["category"], string> = {
  LABOR: "İşçilik",
  ENERGY: "Enerji",
  MACHINE: "Makine",
  QUALITY: "Kalite",
  OVERHEAD: "Genel gider",
  OTHER: "Diğer",
};

const COST_STATUSES: CostMaterial["costStatus"][] = [
  "COSTED",
  "NO_PURCHASE_SOURCE",
  "MIXED_CURRENCY",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCostSource(value: unknown): value is CostSource {
  return (
    isRecord(value) &&
    typeof value.purchaseInvoiceId === "string" &&
    typeof value.purchaseInvoiceLineId === "string" &&
    typeof value.supplier === "string" &&
    typeof value.invoiceNo === "string" &&
    typeof value.invoiceDate === "string" &&
    (value.postedAt === null || typeof value.postedAt === "string") &&
    typeof value.purchasedQuantity === "number" &&
    Number.isFinite(value.purchasedQuantity) &&
    typeof value.unit === "string" &&
    typeof value.currency === "string" &&
    typeof value.netAmount === "string" &&
    typeof value.allocatedCosts === "string" &&
    typeof value.sourceUnitCost === "string"
  );
}

function isCostMaterial(value: unknown): value is CostMaterial {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.rawMaterialId === "string" &&
    typeof value.lotNo === "string" &&
    typeof value.materialName === "string" &&
    typeof value.quantityUsed === "number" &&
    Number.isFinite(value.quantityUsed) &&
    typeof value.unit === "string" &&
    typeof value.costStatus === "string" &&
    COST_STATUSES.includes(value.costStatus as CostMaterial["costStatus"]) &&
    (value.unitCost === null || typeof value.unitCost === "string") &&
    (value.totalCost === null || typeof value.totalCost === "string") &&
    (value.currency === null || typeof value.currency === "string") &&
    typeof value.sourceCount === "number" &&
    Number.isSafeInteger(value.sourceCount) &&
    (value.sources === null ||
      (Array.isArray(value.sources) && value.sources.every(isCostSource))) &&
    typeof value.usedAt === "string"
  );
}

function isCostExpense(value: unknown): value is CostExpense {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.category === "string" &&
    Object.hasOwn(CATEGORY_LABELS, value.category) &&
    typeof value.sourceReference === "string" &&
    typeof value.amount === "string" &&
    typeof value.currency === "string" &&
    typeof value.note === "string" &&
    isRecord(value.actor) &&
    typeof value.actor.id === "string" &&
    (value.actor.name === null || typeof value.actor.name === "string") &&
    typeof value.actor.email === "string" &&
    (value.reversesExpenseId === null ||
      typeof value.reversesExpenseId === "string") &&
    typeof value.createdAt === "string"
  );
}

function isCostReport(value: unknown): value is CostReport {
  return (
    isRecord(value) &&
    value.status === "ESTIMATE" &&
    value.requiresExpenseReview === true &&
    typeof value.materialCostComplete === "boolean" &&
    typeof value.missingMaterialCostCount === "number" &&
    Number.isSafeInteger(value.missingMaterialCostCount) &&
    Array.isArray(value.currencies) &&
    value.currencies.every(
      (currency) =>
        isRecord(currency) &&
        typeof currency.currency === "string" &&
        typeof currency.materialCost === "string" &&
        typeof currency.operatingExpenses === "string" &&
        typeof currency.totalCost === "string" &&
        (currency.unitCost === null || typeof currency.unitCost === "string") &&
        (currency.outputQuantity === null ||
          (typeof currency.outputQuantity === "number" &&
            Number.isFinite(currency.outputQuantity))) &&
        (currency.outputUnit === null || typeof currency.outputUnit === "string"),
    ) &&
    Array.isArray(value.materials) &&
    value.materials.every(isCostMaterial) &&
    Array.isArray(value.expenses) &&
    value.expenses.every(isCostExpense)
  );
}

function displayAmount(value: string | null, currency: string) {
  if (value === null) return "—";
  const amount = Number(value);
  if (!Number.isFinite(amount)) return `${value} ${currency}`;
  try {
    return new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency,
      maximumFractionDigits: 6,
    }).format(amount);
  } catch {
    return `${value} ${currency}`;
  }
}

export function ProductionBatchCostPanel({
  batchId,
  batchStatus,
  canManageCosts,
}: Props) {
  const [report, setReport] = useState<CostReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState("");
  const [category, setCategory] = useState<CostExpense["category"]>("LABOR");
  const [sourceReference, setSourceReference] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("TRY");
  const [note, setNote] = useState("");
  const requestKeyRef = useRef<string | null>(null);
  const reversalKeysRef = useRef(new Map<string, string>());
  const controllerRef = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/cost`,
        { signal: controller.signal },
      );
      const result = await readApiResponse(
        response,
        "Üretim maliyetini yükleme",
        isCostReport,
      );
      if (!controller.signal.aborted) setReport(result);
    } catch (loadError) {
      if (!controller.signal.aborted) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Maliyet bilgisi yüklenemedi.",
        );
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => {
      window.clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [load]);

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    if (!sourceReference.trim() || !note.trim()) {
      setError("Kaynak numarası ve açıklama gerekli.");
      return;
    }
    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setError("Tutar sıfırdan büyük olmalı.");
      return;
    }
    if (!requestKeyRef.current) requestKeyRef.current = crypto.randomUUID();

    setSaving(true);
    setError(null);
    setSuccess("");
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/cost/expenses`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            category,
            sourceReference: sourceReference.trim(),
            idempotencyKey: requestKeyRef.current,
            amount: numericAmount,
            currency: currency.trim().toUpperCase(),
            note: note.trim(),
          }),
        },
      );
      await readApiResponse(response, "Parti giderini kaydetme", isCostExpense);
      requestKeyRef.current = null;
      setAmount("");
      setSourceReference("");
      setNote("");
      setSuccess("Gider kaydı eklendi.");
      await load();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Gider kaydı eklenemedi. Aynı işlemi tekrar deneyebilirsin.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function reverseExpense(expense: CostExpense) {
    if (saving || expense.reversesExpenseId) return;
    const alreadyReversed = report?.expenses.some(
      (candidate) => candidate.reversesExpenseId === expense.id,
    );
    if (alreadyReversed) return;
    if (
      !window.confirm(
        `${expense.sourceReference} kaynaklı ${displayAmount(expense.amount, expense.currency)} giderin tam ters kaydı oluşturulsun mu?`,
      )
    ) {
      return;
    }
    let idempotencyKey = reversalKeysRef.current.get(expense.id);
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID();
      reversalKeysRef.current.set(expense.id, idempotencyKey);
    }
    setSaving(true);
    setError(null);
    setSuccess("");
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/cost/expenses/${encodeURIComponent(expense.id)}/reverse`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            idempotencyKey,
            sourceReference: `REV-${expense.id}`,
            note: `Ters kayıt: ${expense.sourceReference}`,
          }),
        },
      );
      await readApiResponse(
        response,
        "Gider ters kaydı oluşturma",
        isCostExpense,
      );
      reversalKeysRef.current.delete(expense.id);
      setSuccess("Tam ters gider kaydı oluşturuldu.");
      await load();
    } catch (reverseError) {
      setError(
        reverseError instanceof Error
          ? reverseError.message
          : "Ters kayıt oluşturulamadı.",
      );
    } finally {
      setSaving(false);
    }
  }

  const reversedExpenseIds = new Set(
    report?.expenses
      .map((expense) => expense.reversesExpenseId)
      .filter((id): id is string => id !== null) ?? [],
  );

  return (
    <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Parti maliyeti</h2>
          <p className="mt-1 text-sm text-zinc-400">
            Hammadde alış maliyeti kullanım anında sabitlenir; giderler kaynak
            numarasıyla izlenir.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || saving}
          className="min-h-10 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 hover:border-amber-400 disabled:opacity-50"
        >
          Yenile
        </button>
      </div>

      <div
        role="note"
        className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/5 p-4 text-sm text-amber-100"
      >
        Bu bir maliyet tahminidir. Fatura vergisi hariç tutulur; alış faturasında
        dağıtılan ek giderler dahildir. İşçilik ve genel giderlerin tamamı
        girilmeden kesin birim maliyet sayılmaz.
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-950/60 p-3 text-sm text-red-200">
          {error}
        </p>
      )}
      {success && (
        <p role="status" className="mt-4 rounded-lg bg-emerald-950/50 p-3 text-sm text-emerald-200">
          {success}
        </p>
      )}

      {loading && !report ? (
        <p className="mt-5 text-sm text-zinc-400">Maliyet yükleniyor…</p>
      ) : report ? (
        <>
          {report.missingMaterialCostCount > 0 && (
            <p className="mt-4 text-sm text-amber-200">
              {report.missingMaterialCostCount} hammadde lotunda kullanılabilir
              alış maliyeti yok veya para birimleri karışık. Bu kalemler toplamı
              eksik bırakır.
            </p>
          )}

          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {report.currencies.map((summary) => (
              <article
                key={summary.currency}
                className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4"
              >
                <p className="text-xs uppercase tracking-wide text-zinc-500">
                  Para birimi: {summary.currency}
                </p>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-zinc-400">Hammadde</dt>
                    <dd className="font-medium text-white">
                      {displayAmount(summary.materialCost, summary.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-zinc-400">İşletme giderleri</dt>
                    <dd className="font-medium text-white">
                      {displayAmount(summary.operatingExpenses, summary.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-t border-zinc-800 pt-2">
                    <dt className="font-semibold text-zinc-200">Toplam</dt>
                    <dd className="font-semibold text-amber-200">
                      {displayAmount(summary.totalCost, summary.currency)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-zinc-400">Birim maliyet</dt>
                    <dd className="font-medium text-white">
                      {summary.unitCost === null || !summary.outputUnit
                        ? "Çıktı miktarı girilmedi"
                        : `${displayAmount(summary.unitCost, summary.currency)} / ${summary.outputUnit}`}
                    </dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>

          <div className="mt-5 overflow-x-auto rounded-xl border border-zinc-800">
            <table className="min-w-full divide-y divide-zinc-800 text-left text-sm">
              <thead className="bg-zinc-950 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-3">Hammadde lotu</th>
                  <th className="px-4 py-3">Tüketim</th>
                  <th className="px-4 py-3">Birim maliyet</th>
                  <th className="px-4 py-3">Toplam</th>
                  <th className="px-4 py-3">Kaynak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {report.materials.map((material) => (
                  <tr key={material.id}>
                    <td className="px-4 py-3">
                      <span className="font-mono text-amber-200">{material.lotNo}</span>
                      <span className="mt-1 block text-xs text-zinc-500">
                        {material.materialName}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-200">
                      {material.quantityUsed.toLocaleString("tr-TR")} {material.unit}
                    </td>
                    <td className="px-4 py-3 text-zinc-200">
                      {material.currency
                        ? displayAmount(material.unitCost, material.currency)
                        : material.costStatus === "MIXED_CURRENCY"
                          ? "Karışık para birimi"
                          : "Alış kaynağı yok"}
                    </td>
                    <td className="px-4 py-3 text-zinc-200">
                      {material.currency && material.totalCost !== null
                        ? displayAmount(material.totalCost, material.currency)
                        : "Eksik"}
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {material.sources && material.sources.length > 0 ? (
                        <details>
                          <summary className="cursor-pointer text-amber-200">
                            {material.sourceCount} alış faturası
                          </summary>
                          <ul className="mt-2 space-y-2 text-xs text-zinc-400">
                            {material.sources.map((source) => (
                              <li key={source.purchaseInvoiceLineId}>
                                {source.supplier} · {source.invoiceNo} · {source.invoiceDate.slice(0, 10)}
                                <br />
                                Net {source.netAmount} + ek gider {source.allocatedCosts} {source.currency}
                              </li>
                            ))}
                          </ul>
                        </details>
                      ) : (
                        <span className="text-zinc-500">Kayıt yok</span>
                      )}
                    </td>
                  </tr>
                ))}
                {report.materials.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-zinc-500">
                      Bu partide kayıtlı hammadde tüketimi yok.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {canManageCosts && batchStatus === "COMPLETED" && (
            <form
              onSubmit={addExpense}
              className="mt-5 grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 md:grid-cols-2 xl:grid-cols-6"
            >
              <label className="text-xs text-zinc-400">
                Gider türü
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value as CostExpense["category"])}
                  disabled={saving}
                  className="mt-1 min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                >
                  {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-zinc-400 md:col-span-2">
                Kaynak / belge numarası
                <input
                  value={sourceReference}
                  onChange={(event) => setSourceReference(event.target.value)}
                  maxLength={120}
                  required
                  disabled={saving}
                  className="mt-1 min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs text-zinc-400">
                Tutar
                <input
                  type="number"
                  min="0.01"
                  max="999999999999999"
                  step="0.01"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  required
                  disabled={saving}
                  className="mt-1 min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                />
              </label>
              <label className="text-xs text-zinc-400">
                Para birimi
                <input
                  value={currency}
                  onChange={(event) => setCurrency(event.target.value.toUpperCase().slice(0, 3))}
                  minLength={3}
                  maxLength={3}
                  required
                  disabled={saving}
                  className="mt-1 min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm uppercase text-white"
                />
              </label>
              <label className="text-xs text-zinc-400 md:col-span-2 xl:col-span-4">
                Açıklama
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  maxLength={500}
                  required
                  disabled={saving}
                  className="mt-1 min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                />
              </label>
              <div className="flex items-end xl:col-span-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-11 w-full rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-black hover:bg-amber-400 disabled:opacity-50"
                >
                  {saving ? "Kaydediliyor…" : "Gider ekle"}
                </button>
              </div>
            </form>
          )}

          {batchStatus !== "COMPLETED" && canManageCosts && (
            <p className="mt-4 text-sm text-zinc-400">
              İşçilik ve diğer parti giderleri, parti tamamlandıktan sonra eklenebilir.
            </p>
          )}

          <div className="mt-5">
            <h3 className="text-sm font-semibold text-zinc-200">Gider defteri</h3>
            {report.expenses.length === 0 ? (
              <p className="mt-2 text-sm text-zinc-500">Henüz ek gider kaydı yok.</p>
            ) : (
              <ul className="mt-3 divide-y divide-zinc-800 rounded-xl border border-zinc-800">
                {report.expenses.map((expense) => (
                  <li key={expense.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="min-w-0">
                      <p className="font-medium text-white">
                        {expense.reversesExpenseId ? "Ters kayıt · " : ""}
                        {CATEGORY_LABELS[expense.category]} · {expense.sourceReference}
                      </p>
                      <p className="mt-1 text-xs text-zinc-500">
                        {expense.note} · {expense.actor.name || expense.actor.email}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-zinc-100">
                        {expense.reversesExpenseId ? "−" : ""}
                        {displayAmount(expense.amount, expense.currency)}
                      </span>
                      {canManageCosts &&
                        batchStatus === "COMPLETED" &&
                        !expense.reversesExpenseId &&
                        !reversedExpenseIds.has(expense.id) && (
                          <button
                            type="button"
                            onClick={() => void reverseExpense(expense)}
                            disabled={saving}
                            className="min-h-10 rounded-lg border border-red-500/30 px-3 text-xs text-red-300 hover:bg-red-950/40 disabled:opacity-50"
                          >
                            Tam ters kayıt
                          </button>
                        )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
