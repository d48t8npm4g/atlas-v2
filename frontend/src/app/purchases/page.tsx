"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthSession } from "@/lib/AuthSessionContext";
import {
  cancelPurchaseInvoice,
  createPurchaseInvoice,
  downloadPurchaseInvoiceFile,
  listInvoiceLots,
  listPurchaseInvoices,
  postPurchaseInvoice,
  uploadPurchaseInvoiceFile,
  type PurchaseInvoice,
  type PurchaseInvoiceLineInput,
} from "./purchaseInvoiceService";
import type { RawMaterial } from "@/app/raw-materials/types";

type DraftLine = {
  key: string;
  rawMaterialId: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
};

const EMPTY_LINE = (): DraftLine => ({
  key: crypto.randomUUID(),
  rawMaterialId: "",
  quantity: "",
  unitPrice: "",
  taxRate: "20",
});

function money(value: string | number, currency: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

function invoiceDateInputValue() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const value = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

export default function PurchasesPage() {
  const { user } = useAuthSession();
  const canManage = user?.role === "ADMIN" || user?.role === "WAREHOUSE";
  const canView =
    canManage || user?.role === "RESPONSIBLE_MANAGER";
  const [invoices, setInvoices] = useState<PurchaseInvoice[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [supplier, setSupplier] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(
    invoiceDateInputValue(),
  );
  const [currency, setCurrency] = useState("TRY");
  const [additionalCosts, setAdditionalCosts] = useState("0");
  const [lotSearch, setLotSearch] = useState("");
  const [materials, setMaterials] = useState<RawMaterial[]>([]);
  const [lines, setLines] = useState<DraftLine[]>([EMPTY_LINE()]);
  const [invoiceDocument, setInvoiceDocument] = useState<File | null>(null);
  const [draftFiles, setDraftFiles] = useState<Record<string, File | null>>({});

  const reload = useCallback(async (requestedPage = 1) => {
    setLoading(true);
    try {
      const result = await listPurchaseInvoices(requestedPage);
      setInvoices(result.data);
      setTotalPages(result.meta.totalPages);
      setPage(result.meta.page);
      setError("");
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Load the role-scoped invoice list after user access resolves.
    if (canView) void reload(1);
  }, [canView, reload]);

  const searchLots = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await listInvoiceLots(lotSearch);
      setMaterials((current) => {
        const selected = current.filter((material) =>
          lines.some((line) => line.rawMaterialId === material.id),
        );
        const combined = new Map(
          [...selected, ...result].map((material) => [material.id, material]),
        );
        return [...combined.values()];
      });
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      setBusy(false);
    }
  };

  const selectedMaterialIds = useMemo(
    () => new Set(lines.map((line) => line.rawMaterialId).filter(Boolean)),
    [lines],
  );
  const matchingMaterials = materials.filter(
    (material) =>
      !supplier.trim() ||
      material.supplier.trim().toLocaleLowerCase("tr-TR") ===
        supplier.trim().toLocaleLowerCase("tr-TR"),
  );

  const editLine = (key: string, field: keyof DraftLine, value: string) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key ? { ...line, [field]: value } : line,
      ),
    );
  };

  const onMaterialSelected = (key: string, rawMaterialId: string) => {
    const material = materials.find((candidate) => candidate.id === rawMaterialId);
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? { ...line, rawMaterialId, quantity: "", unitPrice: "" }
          : line,
      ),
    );
    if (material && !supplier.trim()) setSupplier(material.supplier);
  };

  const createDraft = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const invoiceLines: PurchaseInvoiceLineInput[] = lines.map((line) => {
        const material = materials.find(
          (candidate) => candidate.id === line.rawMaterialId,
        );
        if (!material) throw new Error("Her fatura satırı için bir lot seçin.");
        const quantity = Number(line.quantity);
        const unitPrice = Number(line.unitPrice);
        const taxRate = Number(line.taxRate);
        if (
          !Number.isFinite(quantity) ||
          quantity <= 0 ||
          !Number.isFinite(unitPrice) ||
          unitPrice < 0 ||
          !Number.isFinite(taxRate) ||
          taxRate < 0 ||
          taxRate > 100
        ) {
          throw new Error("Miktar, birim fiyat ve KDV oranını kontrol edin.");
        }
        return {
          rawMaterialId: material.id,
          quantity,
          unit: material.unit,
          unitPrice,
          taxRate,
        };
      });
      const created = await createPurchaseInvoice({
        supplier: supplier.trim(),
        invoiceNo: invoiceNo.trim(),
        invoiceDate,
        currency,
        additionalCosts: Number(additionalCosts || 0),
        lines: invoiceLines,
      });
      if (invoiceDocument) {
        try {
          await uploadPurchaseInvoiceFile(created.id, invoiceDocument);
          setNotice("Fatura taslağı ve dosyası kaydedildi. Stok girişi için aşağıdan kesinleştirin.");
        } catch (uploadError) {
          setNotice(`Taslak kaydedildi (${created.invoiceNo}); dosya yüklenemedi: ${friendlyError(uploadError)}`);
        }
      } else {
        setNotice(`Fatura taslağı kaydedildi (${created.invoiceNo}). Stoğa işlemek için fatura dosyasını ekleyin.`);
      }
      setSupplier("");
      setInvoiceNo("");
      setAdditionalCosts("0");
      setLines([EMPTY_LINE()]);
      setInvoiceDocument(null);
      const fileInput = documentRef.current;
      if (fileInput) fileInput.value = "";
      await reload(1);
    } catch (createError) {
      setError(friendlyError(createError));
    } finally {
      setBusy(false);
    }
  };

  const documentRef = useRef<HTMLInputElement>(null);

  const uploadDraftFile = async (invoice: PurchaseInvoice) => {
    const file = draftFiles[invoice.id];
    if (!file) {
      setError("Önce yüklemek istediğiniz fatura dosyasını seçin.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await uploadPurchaseInvoiceFile(invoice.id, file);
      setDraftFiles((current) => ({ ...current, [invoice.id]: null }));
      setNotice(`${invoice.invoiceNo} faturası için dosya yüklendi.`);
      await reload(page);
    } catch (uploadError) {
      setError(friendlyError(uploadError));
    } finally {
      setBusy(false);
    }
  };

  const postDraft = async (invoice: PurchaseInvoice) => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const storageKey = `atlas.purchase-invoice.post.${invoice.id}`;
      let idempotencyKey = sessionStorage.getItem(storageKey);
      if (!idempotencyKey) {
        idempotencyKey = crypto.randomUUID();
        sessionStorage.setItem(storageKey, idempotencyKey);
      }
      await postPurchaseInvoice(invoice.id, idempotencyKey);
      sessionStorage.removeItem(storageKey);
      setNotice(`${invoice.invoiceNo} faturası stoğa işlendi.`);
      await reload(page);
    } catch (postError) {
      setError(friendlyError(postError));
    } finally {
      setBusy(false);
    }
  };

  const cancelDraft = async (invoice: PurchaseInvoice) => {
    if (!window.confirm(`${invoice.invoiceNo} taslağı iptal edilsin mi?`)) return;
    setBusy(true);
    setError("");
    try {
      await cancelPurchaseInvoice(invoice.id);
      setNotice(`${invoice.invoiceNo} taslağı iptal edildi.`);
      await reload(page);
    } catch (cancelError) {
      setError(friendlyError(cancelError));
    } finally {
      setBusy(false);
    }
  };

  if (!canView) {
    return (
      <main className="mx-auto max-w-5xl p-6 text-zinc-200">
        <h1 className="text-2xl font-semibold">Satın alma faturaları</h1>
        <p className="mt-3 text-zinc-400">Bu ekran için mesul müdür, depo veya yönetici yetkisi gerekir.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-7xl space-y-8 p-4 text-zinc-100 sm:p-6">
      <header>
        <p className="text-sm font-medium uppercase tracking-[0.18em] text-blue-400">Stok ve maliyet kaydı</p>
        <h1 className="mt-2 text-3xl font-semibold">Satın alma faturaları</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-400">
          Tedarikçi belgesini mevcut lotlara bağlayın. Taslağı stoğa işlemek, miktar girişini ve değişmez stok hareketini tek işlemde kaydeder.
        </p>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-800 bg-red-950/50 p-4 text-red-200">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-800 bg-emerald-950/40 p-4 text-emerald-200">{notice}</p>}

      {canManage && <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Yeni fatura taslağı</h2>
        <p className="mt-1 text-sm text-zinc-400">Lot satırları faturadaki tedarikçiyle ve ölçü birimiyle eşleşmelidir.</p>
        <form className="mt-6 space-y-6" onSubmit={createDraft}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <label className="block text-sm text-zinc-300">
              Tedarikçi
              <input required maxLength={200} value={supplier} disabled={lines.some((line) => line.rawMaterialId !== "")} onChange={(event) => setSupplier(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white disabled:opacity-60" />
            </label>
            <label className="block text-sm text-zinc-300">
              Fatura numarası
              <input required maxLength={120} value={invoiceNo} onChange={(event) => setInvoiceNo(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white" />
            </label>
            <label className="block text-sm text-zinc-300">
              Fatura tarihi
              <input required type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white" />
            </label>
            <label className="block text-sm text-zinc-300">
              Para birimi
              <select value={currency} onChange={(event) => setCurrency(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white">
                <option value="TRY">TRY — Türk lirası</option>
                <option value="EUR">EUR — Euro</option>
                <option value="USD">USD — ABD doları</option>
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 sm:flex-row sm:items-end">
            <label className="block flex-1 text-sm text-zinc-300">
              Lot ara
              <input value={lotSearch} onChange={(event) => setLotSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchLots(); } }} placeholder="Lot no, hammadde adı veya tedarikçi" className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white" />
            </label>
            <button type="button" onClick={() => void searchLots()} disabled={busy} className="rounded-lg border border-zinc-600 px-4 py-2.5 text-sm font-medium hover:bg-zinc-800 disabled:opacity-50">Lotları getir</button>
            <label className="block text-sm text-zinc-300 sm:w-56">
              Faturadaki ek maliyet
              <input type="number" min="0" step="0.01" value={additionalCosts} onChange={(event) => setAdditionalCosts(event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white" />
            </label>
          </div>

          <div className="space-y-3">
            {lines.map((line, index) => {
              const chosen = materials.find((material) => material.id === line.rawMaterialId);
              return (
                <div key={line.key} className="grid gap-3 rounded-xl border border-zinc-800 p-4 md:grid-cols-[minmax(220px,2fr)_1fr_1fr_1fr_auto] md:items-end">
                  <label className="block text-sm text-zinc-300">
                    Hammadde lotu · satır {index + 1}
                    <select required value={line.rawMaterialId} onChange={(event) => onMaterialSelected(line.key, event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white">
                      <option value="">Lot seçin</option>
                      {matchingMaterials.map((material) => (
                        <option key={material.id} value={material.id} disabled={selectedMaterialIds.has(material.id) && material.id !== line.rawMaterialId}>
                          {material.lotNo} · {material.name} · {material.supplier} ({material.remaining} {material.unit})
                        </option>
                      ))}
                    </select>
                    {chosen && <span className="mt-1 block text-xs text-zinc-500">Birim: {chosen.unit} · mevcut stok: {chosen.remaining}</span>}
                  </label>
                  <label className="block text-sm text-zinc-300">Miktar<input required type="number" min="0.000001" step="0.000001" value={line.quantity} onChange={(event) => editLine(line.key, "quantity", event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white" /></label>
                  <label className="block text-sm text-zinc-300">Birim fiyat<input required type="number" min="0" step="0.0001" value={line.unitPrice} onChange={(event) => editLine(line.key, "unitPrice", event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white" /></label>
                  <label className="block text-sm text-zinc-300">KDV %<input required type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={(event) => editLine(line.key, "taxRate", event.target.value)} className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 text-white" /></label>
                  <button type="button" disabled={lines.length === 1} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="rounded-lg px-3 py-2 text-sm text-red-300 hover:bg-red-950/40 disabled:opacity-40">Satırı sil</button>
                </div>
              );
            })}
          </div>
          <div className="flex flex-col justify-between gap-4 border-t border-zinc-800 pt-5 sm:flex-row sm:items-end">
            <div className="space-y-2">
              <button type="button" onClick={() => setLines((current) => [...current, EMPTY_LINE()])} className="rounded-lg border border-zinc-600 px-4 py-2.5 text-sm font-medium hover:bg-zinc-800">+ Fatura satırı ekle</button>
              <label className="block text-sm text-zinc-300">
                Fatura belgesi (PDF, PNG veya JPEG; en fazla 10 MB)
                <input ref={documentRef} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(event) => setInvoiceDocument(event.target.files?.[0] ?? null)} className="mt-2 block max-w-full text-sm text-zinc-400 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-2 file:text-zinc-100" />
              </label>
            </div>
            <button disabled={busy} type="submit" className="rounded-lg bg-blue-600 px-5 py-3 font-semibold text-white hover:bg-blue-500 disabled:opacity-50">Taslağı kaydet</button>
          </div>
        </form>
      </section>}

      <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-semibold">Fatura kayıtları</h2>
            <p className="mt-1 text-sm text-zinc-400">Kesinleşen fatura satırları stok defterine bağlanır ve düzenlenemez.</p>
          </div>
          <button type="button" onClick={() => void reload(page)} disabled={loading || busy} className="rounded-lg border border-zinc-600 px-3 py-2 text-sm hover:bg-zinc-800 disabled:opacity-50">Yenile</button>
        </div>

        {loading ? <p className="py-10 text-center text-zinc-400">Faturalar yükleniyor…</p> : invoices.length === 0 ? <p className="py-10 text-center text-zinc-400">Bu fabrikada kayıtlı fatura yok.</p> : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead><tr className="border-b border-zinc-800 text-zinc-400"><th className="p-3 font-medium">Tarih / fatura</th><th className="p-3 font-medium">Tedarikçi</th><th className="p-3 font-medium">Tutar</th><th className="p-3 font-medium">Durum</th><th className="p-3 font-medium">Belge ve işlem</th></tr></thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="border-b border-zinc-900 align-top last:border-0">
                    <td className="p-3"><div>{new Date(invoice.invoiceDate).toLocaleDateString("tr-TR", { timeZone: "UTC" })}</div><div className="mt-1 font-medium text-white">{invoice.invoiceNo}</div><div className="mt-1 text-xs text-zinc-500">{invoice._count?.lines ?? "—"} satır</div></td>
                    <td className="p-3 text-zinc-300">{invoice.supplier}</td>
                    <td className="p-3"><div className="font-medium">{money(invoice.grandTotal, invoice.currency)}</div><div className="mt-1 text-xs text-zinc-500">KDV: {money(invoice.taxTotal, invoice.currency)} · Ek maliyet: {money(invoice.additionalCosts, invoice.currency)}</div></td>
                    <td className="p-3"><span className={invoice.status === "POSTED" ? "rounded-full bg-emerald-950 px-2.5 py-1 text-xs text-emerald-300" : invoice.status === "CANCELLED" ? "rounded-full bg-zinc-800 px-2.5 py-1 text-xs text-zinc-400" : "rounded-full bg-amber-950 px-2.5 py-1 text-xs text-amber-200"}>{invoice.status === "POSTED" ? "Stoğa işlendi" : invoice.status === "CANCELLED" ? "İptal" : "Taslak"}</span></td>
                    <td className="space-y-2 p-3">
                      {invoice.documentName ? <button type="button" onClick={() => void downloadPurchaseInvoiceFile(invoice.id, invoice.documentName!).catch((downloadError) => setError(friendlyError(downloadError)))} className="block text-blue-300 underline">{invoice.documentName} · indir</button> : <span className="block text-xs text-zinc-500">Belge eklenmedi</span>}
                      {canManage && invoice.status === "DRAFT" && (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <input aria-label={`${invoice.invoiceNo} fatura belgesi`} type="file" accept="application/pdf,image/png,image/jpeg" onChange={(event) => setDraftFiles((current) => ({ ...current, [invoice.id]: event.target.files?.[0] ?? null }))} className="max-w-64 text-xs text-zinc-400 file:rounded-md file:border-0 file:bg-zinc-800 file:px-2 file:py-1.5 file:text-zinc-100" />
                            {draftFiles[invoice.id] && <button type="button" disabled={busy} onClick={() => void uploadDraftFile(invoice)} className="rounded-md border border-zinc-600 px-2.5 py-1.5 text-xs hover:bg-zinc-800 disabled:opacity-50">Dosyayı yükle</button>}
                          </div>
                          {invoice.documentName && <div className="flex gap-3"><button type="button" disabled={busy} onClick={() => void postDraft(invoice)} className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold hover:bg-emerald-600 disabled:opacity-50">Stoğa işle</button><button type="button" disabled={busy} onClick={() => void cancelDraft(invoice)} className="rounded-md border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-50">Taslağı iptal et</button></div>}
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && <div className="mt-5 flex items-center justify-between"><button type="button" disabled={page <= 1 || loading} onClick={() => void reload(page - 1)} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm disabled:opacity-40">Önceki</button><span className="text-sm text-zinc-400">Sayfa {page} / {totalPages}</span><button type="button" disabled={page >= totalPages || loading} onClick={() => void reload(page + 1)} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm disabled:opacity-40">Sonraki</button></div>}
      </section>
    </main>
  );
}
