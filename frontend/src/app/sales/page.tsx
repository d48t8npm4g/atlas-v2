"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from "react";
import { useAuthSession } from "@/lib/AuthSessionContext";
import {
  cancelSalesInvoice,
  createSalesInvoice,
  createSalesReturn,
  getSalesInvoice,
  listAvailableFinishedLots,
  listSalesInvoices,
  postSalesInvoice,
  type AvailableFinishedProductLot,
  type SalesInvoice,
  type SalesInvoiceInput,
  type SalesInvoiceLineInput,
} from "./salesService";

type DraftLine = {
  key: string;
  lotId: string;
  quantity: string;
  unitPrice: string;
  taxRate: string;
};

const INITIAL_LINE: DraftLine = {
  key: "initial-line",
  lotId: "",
  quantity: "",
  unitPrice: "",
  taxRate: "20",
};

function todayInIstanbul() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const get = (name: string) =>
    parts.find((part) => part.type === name)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function money(value: string | number, currency: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(amount);
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : "İşlem tamamlanamadı.";
}

function postKey(invoiceId: string) {
  const storageKey = `atlas.sales.post.v1:${invoiceId}`;
  try {
    const existing = window.localStorage.getItem(storageKey);
    if (existing) return existing;
    const key = window.crypto.randomUUID();
    window.localStorage.setItem(storageKey, key);
    return key;
  } catch {
    return window.crypto.randomUUID();
  }
}

function returnKey(invoiceId: string, fingerprint: string) {
  const storageKey = `atlas.sales.return.v1:${invoiceId}`;
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (saved) {
      const parsed: unknown = JSON.parse(saved);
      if (
        typeof parsed === "object" &&
        parsed !== null &&
        "fingerprint" in parsed &&
        "key" in parsed &&
        parsed.fingerprint === fingerprint &&
        typeof parsed.key === "string"
      ) {
        return parsed.key;
      }
    }
    const key = window.crypto.randomUUID();
    window.localStorage.setItem(storageKey, JSON.stringify({ fingerprint, key }));
    return key;
  } catch {
    return window.crypto.randomUUID();
  }
}

export default function SalesPage() {
  const { user, loading: sessionLoading } = useAuthSession();
  const canManage = user?.role === "ADMIN" || user?.role === "WAREHOUSE";
  const canView =
    canManage || user?.role === "RESPONSIBLE_MANAGER";
  const [invoices, setInvoices] = useState<SalesInvoice[]>([]);
  const [lots, setLots] = useState<AvailableFinishedProductLot[]>([]);
  const [selectedInvoice, setSelectedInvoice] = useState<SalesInvoice | null>(null);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerTaxId, setCustomerTaxId] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayInIstanbul);
  const [lines, setLines] = useState<DraftLine[]>([INITIAL_LINE]);
  const [returnNote, setReturnNote] = useState("");
  const [returnQuantities, setReturnQuantities] = useState<Record<string, string>>({});
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const reload = useCallback(async (openId?: string) => {
    setLoading(true);
    try {
      const [invoicePage, availableLots] = await Promise.all([
        listSalesInvoices(1),
        listAvailableFinishedLots(),
      ]);
      setInvoices(invoicePage.data);
      setLots(availableLots);
      if (openId) {
        setSelectedInvoice(await getSalesInvoice(openId));
      }
      setError("");
    } catch (loadError) {
      setError(friendlyError(loadError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Load role-scoped sales data after session resolution.
    if (canView) void reload();
  }, [canView, reload]);

  const totalPreview = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const quantity = Number(line.quantity);
        const price = Number(line.unitPrice);
        const tax = Number(line.taxRate);
        if (
          !Number.isFinite(quantity) ||
          !Number.isFinite(price) ||
          !Number.isFinite(tax) ||
          quantity <= 0 ||
          price < 0 ||
          tax < 0 ||
          tax > 100
        ) {
          return sum;
        }
        const net = Math.round(quantity * price * 100) / 100;
        return sum + net + Math.round(net * (tax / 100) * 100) / 100;
      }, 0),
    [lines],
  );

  const updateLine = (key: string, field: keyof DraftLine, value: string) => {
    setLines((current) =>
      current.map((line) => (line.key === key ? { ...line, [field]: value } : line)),
    );
  };

  const saveDraft = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const input: SalesInvoiceInput = {
        invoiceNo: invoiceNo.trim(),
        customerName: customerName.trim(),
        customerTaxId: customerTaxId.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        invoiceDate: new Date(`${invoiceDate}T12:00:00.000Z`).toISOString(),
        currency: "TRY",
        lines: lines.map((line): SalesInvoiceLineInput => {
          const lot = lots.find((item) => item.id === line.lotId);
          if (!lot) throw new Error("Her satır için satılabilir bir lot seç.");
          return {
            finishedProductLotId: lot.id,
            quantity: Number(line.quantity),
            unit: lot.unit,
            unitPrice: Number(line.unitPrice),
            taxRate: Number(line.taxRate),
          };
        }),
      };
      const created = await createSalesInvoice(input);
      setSelectedInvoice(created);
      setInvoiceNo("");
      setCustomerName("");
      setCustomerTaxId("");
      setCustomerEmail("");
      setLines([{ ...INITIAL_LINE, key: window.crypto.randomUUID() }]);
      setNotice("Satış taslağı kaydedildi. Stok, kesinleştirmeden önce düşülmez.");
      await reload(created.id);
    } catch (saveError) {
      setError(friendlyError(saveError));
    } finally {
      setBusy(false);
    }
  };

  const postInvoice = async (invoice: SalesInvoice) => {
    if (
      !window.confirm(
        `“${invoice.invoiceNo}” satışını kesinleştirip seçilen lotlardan stok düşülsün mü?`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await postSalesInvoice(invoice.id, postKey(invoice.id));
      window.localStorage.removeItem(`atlas.sales.post.v1:${invoice.id}`);
      setSelectedInvoice(result);
      setNotice("Satış kesinleştirildi; stok hareketleri kaydedildi.");
      await reload(invoice.id);
    } catch (postError) {
      setError(friendlyError(postError));
    } finally {
      setBusy(false);
    }
  };

  const cancelInvoice = async (invoice: SalesInvoice) => {
    if (!window.confirm(`“${invoice.invoiceNo}” taslağı iptal edilsin mi?`)) return;
    setBusy(true);
    setError("");
    try {
      await cancelSalesInvoice(invoice.id);
      setNotice("Satış taslağı iptal edildi; stok hareketi oluşmadı.");
      await reload(invoice.id);
    } catch (cancelError) {
      setError(friendlyError(cancelError));
    } finally {
      setBusy(false);
    }
  };

  const submitReturn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedInvoice?.lines) return;
    const returnLines = selectedInvoice.lines
      .map((line) => ({
        salesInvoiceLineId: line.id,
        quantity: Number(returnQuantities[line.id] ?? "0"),
      }))
      .filter((line) => Number.isFinite(line.quantity) && line.quantity > 0);
    if (returnLines.length === 0) {
      setError("İade için en az bir satıra pozitif miktar gir.");
      return;
    }
    const payloadFingerprint = JSON.stringify({
      note: returnNote.trim(),
      lines: returnLines,
    });
    setBusy(true);
    setError("");
    try {
      await createSalesReturn(selectedInvoice.id, {
        idempotencyKey: returnKey(selectedInvoice.id, payloadFingerprint),
        note: returnNote.trim(),
        lines: returnLines,
      });
      window.localStorage.removeItem(`atlas.sales.return.v1:${selectedInvoice.id}`);
      setReturnQuantities({});
      setReturnNote("");
      setShowReturnForm(false);
      setNotice("İade kaydedildi; miktar aynı bitmiş ürün lotuna geri işlendi.");
      await reload(selectedInvoice.id);
    } catch (returnError) {
      setError(friendlyError(returnError));
    } finally {
      setBusy(false);
    }
  };

  if (sessionLoading || (!canView && user === null)) {
    return <p className="p-6 text-sm text-zinc-400">Oturum yükleniyor…</p>;
  }
  if (!canView) {
    return (
      <section className="p-6" role="alert">
        Bu ekran için yetkin yok. Satış kayıtlarını depo veya yönetici rolü açabilir.
      </section>
    );
  }

  return (
    <main className="space-y-6 p-4 text-zinc-100 md:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-blue-400">
          Ticari işlemler
        </p>
        <h1 className="mt-2 text-3xl font-bold">Satış ve faturalar</h1>
        <p className="mt-2 max-w-3xl text-sm text-zinc-400">
          Bu ekran iç satış kaydı tutar. Kesinleştirme seçilen bitmiş ürün lotundan stok düşer; iade aynı lota bağlantılı hareket ekler. Resmî e-Fatura gönderimi bu akışta yoktur.
        </p>
      </header>

      {error && <p role="alert" className="rounded-xl border border-red-900 bg-red-950/50 p-3 text-sm text-red-200">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-900 bg-emerald-950/40 p-3 text-sm text-emerald-200">{notice}</p>}

      {canManage && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
          <h2 className="text-xl font-semibold">Satış taslağı oluştur</h2>
          <form className="mt-4 space-y-5" onSubmit={saveDraft}>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <label className="space-y-1 text-sm">Fatura numarası
                <input required maxLength={100} value={invoiceNo} onChange={(event) => setInvoiceNo(event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
              </label>
              <label className="space-y-1 text-sm">Müşteri adı
                <input required maxLength={200} value={customerName} onChange={(event) => setCustomerName(event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
              </label>
              <label className="space-y-1 text-sm">Vergi / kimlik numarası
                <input maxLength={40} value={customerTaxId} onChange={(event) => setCustomerTaxId(event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
              </label>
              <label className="space-y-1 text-sm">Müşteri e-postası
                <input type="email" maxLength={320} value={customerEmail} onChange={(event) => setCustomerEmail(event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
              </label>
              <label className="space-y-1 text-sm">Fatura tarihi
                <input required type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
              </label>
            </div>

            <div className="space-y-3">
              <h3 className="font-medium">Bitmiş ürün lotları</h3>
              {lines.map((line, index) => {
                const lot = lots.find((item) => item.id === line.lotId);
                return (
                  <div key={line.key} className="grid gap-3 rounded-xl border border-zinc-800 p-3 md:grid-cols-[minmax(220px,2fr)_1fr_1fr_1fr_auto]">
                    <label className="space-y-1 text-sm">Lot {index + 1}
                      <select required value={line.lotId} onChange={(event) => updateLine(line.key, "lotId", event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3">
                        <option value="">Kalite onaylı lot seç</option>
                        {lots.map((option) => <option key={option.id} value={option.id}>{option.lotNo} · {option.productName} · {option.availableQuantity.toLocaleString("tr-TR")} {option.unit}</option>)}
                      </select>
                    </label>
                    <label className="space-y-1 text-sm">Miktar ({lot?.unit ?? "birim"})
                      <input required type="number" min="0.000001" max={lot?.availableQuantity} step="0.000001" value={line.quantity} onChange={(event) => updateLine(line.key, "quantity", event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
                    </label>
                    <label className="space-y-1 text-sm">Birim fiyat (₺)
                      <input required type="number" min="0" step="0.0001" value={line.unitPrice} onChange={(event) => updateLine(line.key, "unitPrice", event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
                    </label>
                    <label className="space-y-1 text-sm">KDV (%)
                      <input required type="number" min="0" max="100" step="0.001" value={line.taxRate} onChange={(event) => updateLine(line.key, "taxRate", event.target.value)} className="min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
                    </label>
                    <button type="button" disabled={lines.length <= 1} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="min-h-11 self-end rounded-lg border border-zinc-700 px-3 text-sm disabled:opacity-40">Satırı kaldır</button>
                  </div>
                );
              })}
              <button type="button" disabled={lines.length >= 100} onClick={() => setLines((current) => [...current, { ...INITIAL_LINE, key: window.crypto.randomUUID() }])} className="min-h-11 rounded-lg border border-zinc-700 px-4 text-sm">+ Satır ekle</button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800 pt-4">
              <p className="text-sm text-zinc-300">Yaklaşık toplam (KDV dâhil): <strong>{money(totalPreview, "TRY")}</strong></p>
              <button disabled={busy || !canManage || lots.length === 0} className="min-h-11 rounded-lg bg-blue-600 px-5 font-semibold text-white disabled:opacity-50">Taslağı kaydet</button>
            </div>
            {lots.length === 0 && <p className="text-sm text-amber-200">Satılabilir stok görünmüyor. Önce lot kalite onayı verilmiş olmalı.</p>}
          </form>
        </section>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(320px,0.9fr)_minmax(500px,1.1fr)]">
        <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">Satış kayıtları</h2>
            <button type="button" onClick={() => void reload()} disabled={loading || busy} className="min-h-10 rounded-lg border border-zinc-700 px-3 text-sm">Yenile</button>
          </div>
          {loading ? <p className="mt-4 text-sm text-zinc-400">Yükleniyor…</p> : invoices.length === 0 ? <p className="mt-4 text-sm text-zinc-400">Henüz satış kaydı yok.</p> : (
            <ul className="mt-4 space-y-2">
              {invoices.map((invoice) => (
                <li key={invoice.id}>
                  <button type="button" onClick={() => void reload(invoice.id)} className={`w-full rounded-xl border p-3 text-left ${selectedInvoice?.id === invoice.id ? "border-blue-500 bg-blue-950/30" : "border-zinc-800 hover:bg-zinc-900"}`}>
                    <span className="flex flex-wrap items-center justify-between gap-2">
                      <strong>{invoice.invoiceNo} · {invoice.customerName}</strong>
                      <span className="text-xs text-zinc-400">{invoice.status === "DRAFT" ? "Taslak" : invoice.status === "POSTED" ? "Kesinleşti" : "İptal"}</span>
                    </span>
                    <span className="mt-1 flex justify-between text-sm text-zinc-400">
                      <span>{new Date(invoice.invoiceDate).toLocaleDateString("tr-TR")}</span>
                      <span>{money(invoice.grandTotal, invoice.currency)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-5">
          {!selectedInvoice ? <p className="text-sm text-zinc-400">Detayları görmek için bir satış kaydı seç.</p> : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs uppercase tracking-wider text-zinc-500">{selectedInvoice.status === "DRAFT" ? "Taslak" : selectedInvoice.status === "POSTED" ? "Kesinleşmiş satış" : "İptal edilmiş taslak"}</p>
                  <h2 className="mt-1 text-xl font-semibold">{selectedInvoice.invoiceNo} · {selectedInvoice.customerName}</h2>
                  <p className="mt-1 text-sm text-zinc-400">{selectedInvoice.customerTaxId || "Kimlik/vergi no yok"} · {selectedInvoice.customerEmail || "E-posta yok"}</p>
                </div>
                <strong className="text-lg">{money(selectedInvoice.grandTotal, selectedInvoice.currency)}</strong>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[540px] text-left text-sm">
                  <thead className="text-xs uppercase text-zinc-500"><tr><th className="py-2">Lot / ürün</th><th>Miktar</th><th>Birim fiyat</th><th>Satır toplamı</th></tr></thead>
                  <tbody className="divide-y divide-zinc-800">
                    {(selectedInvoice.lines ?? []).map((line) => {
                      const previouslyReturned = (line.returnLines ?? []).reduce((sum, item) => sum + item.quantity, 0);
                      return <tr key={line.id}>
                        <td className="py-3">{line.finishedProductLot.lotNo} · {line.finishedProductLot.productName}</td>
                        <td>{line.quantity.toLocaleString("tr-TR")} {line.unit}{previouslyReturned > 0 && <span className="block text-xs text-amber-200">İade: {previouslyReturned.toLocaleString("tr-TR")}</span>}</td>
                        <td>{money(line.unitPrice, selectedInvoice.currency)}</td>
                        <td>{money(Number(line.netAmount) + Number(line.taxAmount), selectedInvoice.currency)}</td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              {selectedInvoice.status === "DRAFT" && canManage && (
                <div className="mt-4 flex flex-wrap gap-2 border-t border-zinc-800 pt-4">
                  <button type="button" onClick={() => void postInvoice(selectedInvoice)} disabled={busy} className="min-h-11 rounded-lg bg-emerald-500 px-4 font-semibold text-black disabled:opacity-50">Satışı kesinleştir ve stoktan düş</button>
                  <button type="button" onClick={() => void cancelInvoice(selectedInvoice)} disabled={busy} className="min-h-11 rounded-lg border border-red-800 px-4 text-red-200 disabled:opacity-50">Taslağı iptal et</button>
                </div>
              )}
              {selectedInvoice.status === "POSTED" && canManage && (
                <div className="mt-4 border-t border-zinc-800 pt-4">
                  <button type="button" onClick={() => setShowReturnForm((value) => !value)} className="min-h-11 rounded-lg border border-amber-700 px-4 text-amber-100">İade kaydı aç</button>
                  {showReturnForm && (
                    <form onSubmit={submitReturn} className="mt-4 space-y-3 rounded-xl border border-zinc-800 p-4">
                      <label className="block space-y-1 text-sm">İade gerekçesi
                        <textarea required minLength={1} maxLength={500} value={returnNote} onChange={(event) => setReturnNote(event.target.value)} rows={2} className="w-full rounded-lg border border-zinc-700 bg-zinc-900 p-3" />
                      </label>
                      {(selectedInvoice.lines ?? []).map((line) => {
                        const returned = (line.returnLines ?? []).reduce((sum, item) => sum + item.quantity, 0);
                        const remaining = Math.max(0, line.quantity - returned);
                        return <label key={line.id} className="grid items-center gap-2 text-sm md:grid-cols-[1fr_180px]">
                          <span>{line.finishedProductLot.lotNo} · kalan iade {remaining.toLocaleString("tr-TR")} {line.unit}</span>
                          <input aria-label={`${line.finishedProductLot.lotNo} iade miktarı`} type="number" min="0" max={remaining} step="0.000001" value={returnQuantities[line.id] ?? ""} onChange={(event) => setReturnQuantities((current) => ({ ...current, [line.id]: event.target.value }))} className="min-h-11 rounded-lg border border-zinc-700 bg-zinc-900 px-3" />
                        </label>;
                      })}
                      <div className="flex gap-2">
                        <button disabled={busy} className="min-h-11 rounded-lg bg-amber-400 px-4 font-semibold text-black disabled:opacity-50">İadeyi kaydet ve lot stoğuna ekle</button>
                        <button type="button" onClick={() => setShowReturnForm(false)} className="min-h-11 rounded-lg border border-zinc-700 px-4">Vazgeç</button>
                      </div>
                    </form>
                  )}
                </div>
              )}
              {(selectedInvoice.returns?.length ?? 0) > 0 && (
                <div className="mt-4 border-t border-zinc-800 pt-4">
                  <h3 className="font-medium">İade geçmişi</h3>
                  <ul className="mt-2 space-y-2 text-sm text-zinc-300">
                    {selectedInvoice.returns?.map((item) => <li key={item.id} className="flex flex-wrap justify-between gap-2"><span>{new Date(item.createdAt).toLocaleString("tr-TR")} · {item.note}</span><span>{money(item.grandTotal, selectedInvoice.currency)}</span></li>)}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}
