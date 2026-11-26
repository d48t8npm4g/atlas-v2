"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { useAuthSession } from "@/lib/AuthSessionContext";

interface OutputMetric {
  unit: string;
  planned: number;
  actual: number;
  batchCount: number;
  targetAttainmentPercent: number | null;
}

interface LineMetrics {
  completedBatchCount: number;
  outputByUnit: OutputMetric[];
  quality: {
    releasedLots: number;
    rejectedLots: number;
    assessedLotCount: number;
    releaseRatePercent: number | null;
  };
  onTime: {
    eligibleBatchCount: number;
    onTimeBatchCount: number;
    ratePercent: number | null;
  };
  recordFieldCompleteness: {
    assessedBatchCount: number;
    fieldsPerBatch: number;
    ratePercent: number | null;
  };
  safety: {
    reportedIncidentCount: number;
    bySeverity: Record<string, number>;
    zeroReportsMeansNotAssessed: true;
    exposureHours: null;
  };
}

interface LinePerformance {
  id: string;
  code: string;
  name: string;
  isActive: boolean;
  targetDurationMinutes: number | null;
  metrics: LineMetrics;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableNumber(value: unknown): value is number | null {
  return (
    value === null || (typeof value === "number" && Number.isFinite(value))
  );
}

function isLinePerformanceList(value: unknown): value is LinePerformance[] {
  return (
    Array.isArray(value) &&
    value.every((line) => {
      if (!isRecord(line) || !isRecord(line.metrics)) return false;
      const metrics = line.metrics;
      return (
        typeof line.id === "string" &&
        typeof line.code === "string" &&
        typeof line.name === "string" &&
        typeof line.isActive === "boolean" &&
        isNullableNumber(line.targetDurationMinutes) &&
        Number.isSafeInteger(metrics.completedBatchCount) &&
        Array.isArray(metrics.outputByUnit) &&
        metrics.outputByUnit.every(
          (output) =>
            isRecord(output) &&
            typeof output.unit === "string" &&
            typeof output.planned === "number" &&
            typeof output.actual === "number" &&
            Number.isSafeInteger(output.batchCount) &&
            isNullableNumber(output.targetAttainmentPercent),
        ) &&
        isRecord(metrics.quality) &&
        isNullableNumber(metrics.quality.releaseRatePercent) &&
        isRecord(metrics.onTime) &&
        isNullableNumber(metrics.onTime.ratePercent) &&
        isRecord(metrics.recordFieldCompleteness) &&
        isNullableNumber(metrics.recordFieldCompleteness.ratePercent) &&
        isRecord(metrics.safety) &&
        Number.isSafeInteger(metrics.safety.reportedIncidentCount) &&
        metrics.safety.zeroReportsMeansNotAssessed === true &&
        metrics.safety.exposureHours === null
      );
    })
  );
}

function percent(value: number | null) {
  return value === null
    ? "Veri yetersiz"
    : `%${value.toLocaleString("tr-TR", { maximumFractionDigits: 1 })}`;
}

export default function ProductionLinesPage() {
  const { user, loading: sessionLoading } = useAuthSession();
  const canCreate =
    user?.role === "ADMIN" || user?.role === "RESPONSIBLE_MANAGER";
  const [lines, setLines] = useState<LinePerformance[]>([]);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [targetDuration, setTargetDuration] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const response = await apiFetch(
        `${API_BASE_URL}/production-lines/performance${params.size ? `?${params}` : ""}`,
        { cache: "no-store" },
      );
      setLines(
        await readApiResponse(
          response,
          "Hat performansını yükle",
          isLinePerformanceList,
        ),
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Hat performansı yüklenemedi.",
      );
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function createLine(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canCreate || saving) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await apiFetch(`${API_BASE_URL}/production-lines`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code,
          name,
          targetDurationMinutes: targetDuration ? Number(targetDuration) : null,
        }),
      });
      await readApiResponse(response, "Üretim hattı oluştur", isRecord);
      setCode("");
      setName("");
      setTargetDuration("");
      setNotice("Hat kaydedildi.");
      await load();
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : "Hat kaydedilemedi.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (sessionLoading) return null;

  return (
    <main className="mx-auto max-w-[1500px] text-white">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold">Üretim hatları</h1>
          <p className="mt-2 max-w-3xl text-sm text-zinc-400">
            Üretim hedefi, serbest bırakılan lot, süre hedefi, kayıt doluluğu ve
            bildirilen güvenlik olayları.
          </p>
        </div>
        <div className="flex gap-3">
          <label className="text-xs text-zinc-400">
            Başlangıç
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="mt-1 block rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white"
            />
          </label>
          <label className="text-xs text-zinc-400">
            Bitiş
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="mt-1 block rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white"
            />
          </label>
        </div>
      </header>

      {canCreate && (
        <form
          onSubmit={createLine}
          className="mb-6 grid gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 md:grid-cols-[1fr_2fr_1fr_auto] md:items-end"
        >
          <label className="text-sm text-zinc-300">
            Hat kodu
            <input
              required
              maxLength={40}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="DOLUM-1"
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            />
          </label>
          <label className="text-sm text-zinc-300">
            Hat adı
            <input
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Dolum hattı 1"
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            />
          </label>
          <label className="text-sm text-zinc-300">
            Parti süre hedefi (dk)
            <input
              type="number"
              min={1}
              max={100000}
              value={targetDuration}
              onChange={(event) => setTargetDuration(event.target.value)}
              placeholder="Opsiyonel"
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            />
          </label>
          <button
            disabled={saving}
            className="rounded-lg bg-blue-600 px-5 py-2.5 font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Kaydediliyor…" : "Hat ekle"}
          </button>
        </form>
      )}

      {notice && (
        <p
          role="status"
          className="mb-4 rounded-lg border border-emerald-800 bg-emerald-950/50 p-3 text-sm text-emerald-200"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-red-800 bg-red-950/50 p-3 text-sm text-red-200"
        >
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-zinc-400">Hat verileri yükleniyor…</p>
      ) : lines.length === 0 ? (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-8 text-center text-zinc-400">
          Bu kapsamda hat yok. Yönetici veya mesul müdür bir hat tanımlayabilir.
        </section>
      ) : (
        <div className="space-y-4">
          {lines.map((line) => (
            <section
              key={line.id}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 md:p-6"
            >
              <div className="mb-5 flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-xl font-semibold">{line.name}</h2>
                  <p className="mt-1 text-xs text-zinc-500">
                    {line.code} · {line.metrics.completedBatchCount} tamamlanan
                    parti
                  </p>
                </div>
                <span className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300">
                  Süre hedefi:{" "}
                  {line.targetDurationMinutes
                    ? `${line.targetDurationMinutes} dk / parti`
                    : "Tanımlanmadı"}
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <article className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <h3 className="text-sm font-medium">
                    Planlanan / gerçekleşen
                  </h3>
                  {line.metrics.outputByUnit.length ? (
                    line.metrics.outputByUnit.map((output) => (
                      <p
                        key={output.unit}
                        className="mt-2 text-sm text-zinc-300"
                      >
                        {output.actual.toLocaleString("tr-TR")} /{" "}
                        {output.planned.toLocaleString("tr-TR")} {output.unit}{" "}
                        <span className="text-zinc-500">
                          ({percent(output.targetAttainmentPercent)})
                        </span>
                      </p>
                    ))
                  ) : (
                    <p className="mt-2 text-sm text-zinc-500">
                      Kıyaslanabilir miktar kaydı yok
                    </p>
                  )}
                </article>
                <article className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <h3 className="text-sm font-medium">
                    Kalite serbest bırakma
                  </h3>
                  <p className="mt-2 text-2xl font-semibold">
                    {percent(line.metrics.quality.releaseRatePercent)}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {line.metrics.quality.releasedLots} onaylı ·{" "}
                    {line.metrics.quality.rejectedLots} reddedilmiş lot
                  </p>
                </article>
                <article className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <h3 className="text-sm font-medium">Süre hedefinde bitiş</h3>
                  <p className="mt-2 text-2xl font-semibold">
                    {percent(line.metrics.onTime.ratePercent)}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {line.metrics.onTime.onTimeBatchCount} /{" "}
                    {line.metrics.onTime.eligibleBatchCount} hedefi tanımlı
                    parti
                  </p>
                </article>
                <article className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <h3 className="text-sm font-medium">Kayıt alanı doluluğu</h3>
                  <p className="mt-2 text-2xl font-semibold">
                    {percent(line.metrics.recordFieldCompleteness.ratePercent)}
                  </p>
                  <p className="text-xs text-zinc-500">
                    Plan, gerçekleşen, kaynak, birim ve başlama/bitiş alanları
                  </p>
                </article>
              </div>
              <p className="mt-4 rounded-lg border border-amber-900/60 bg-amber-950/20 px-4 py-3 text-xs leading-5 text-amber-100/80">
                İş güvenliği: {line.metrics.safety.reportedIncidentCount}{" "}
                bildirilen olay. Olay bildirimi olmaması güvenli çalışma kanıtı
                değildir; çalışan saatleri ve bağımsız güvenlik incelemesi henüz
                ölçülmüyor. Kalite oranı yalnızca kararı verilmiş lotları
                kapsar.
              </p>
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
