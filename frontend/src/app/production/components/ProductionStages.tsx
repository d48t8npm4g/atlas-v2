"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { useCurrentUser } from "@/lib/useCurrentUser";

type StageStatus = "PLANNED" | "IN_PROGRESS" | "PAUSED" | "COMPLETED";
type StageEventType = "START" | "PAUSE" | "RESUME" | "COMPLETE";

interface StageEvent {
  id: string;
  ledgerSequence: string;
  eventType: StageEventType;
  downtimeReason: string | null;
  note: string | null;
  occurredAt: string;
}

interface StageTiming {
  elapsedSeconds: number;
  activeSeconds: number;
  downtimeSeconds: number;
  targetVarianceMinutes: number | null;
  downtimeByReason: Record<string, number>;
}

interface ProductionStage {
  id: string;
  stageCode: string;
  stageName: string;
  targetMinutes: number | null;
  status: StageStatus;
  startedAt: string | null;
  completedAt: string | null;
  events: StageEvent[];
  timing: StageTiming;
}

interface StagePerformance {
  stageCode: string;
  stageName: string;
  completedCount: number;
  averageActiveMinutes: number | null;
  averageTargetMinutes: number | null;
  averageDowntimeMinutes: number | null;
}

const DOWNTIME_REASONS = [
  ["BREAKDOWN", "Makine arızası"],
  ["MATERIAL_SHORTAGE", "Malzeme bekleme"],
  ["QUALITY_HOLD", "Kalite beklemesi"],
  ["CHANGEOVER", "Ürün/hat değişimi"],
  ["STAFFING", "Personel eksikliği"],
  ["UTILITIES", "Enerji veya altyapı kesintisi"],
  ["OTHER", "Diğer"],
] as const;

const STAGE_STATUSES: StageStatus[] = [
  "PLANNED",
  "IN_PROGRESS",
  "PAUSED",
  "COMPLETED",
];
const EVENT_TYPES: StageEventType[] = ["START", "PAUSE", "RESUME", "COMPLETE"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    value.includes("T")
  );
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isStageEvent(value: unknown): value is StageEvent {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.ledgerSequence === "string" &&
    /^\d+$/.test(value.ledgerSequence) &&
    EVENT_TYPES.includes(value.eventType as StageEventType) &&
    (value.downtimeReason === null || typeof value.downtimeReason === "string") &&
    (value.note === null || typeof value.note === "string") &&
    isDate(value.occurredAt)
  );
}

function isStage(value: unknown): value is ProductionStage {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.stageCode !== "string" ||
    typeof value.stageName !== "string" ||
    !STAGE_STATUSES.includes(value.status as StageStatus) ||
    !(value.targetMinutes === null || (Number.isSafeInteger(value.targetMinutes) && Number(value.targetMinutes) > 0)) ||
    !(value.startedAt === null || isDate(value.startedAt)) ||
    !(value.completedAt === null || isDate(value.completedAt)) ||
    !Array.isArray(value.events) ||
    !value.events.every(isStageEvent) ||
    !isRecord(value.timing)
  ) {
    return false;
  }
  const timing = value.timing;
  return (
    isNonNegativeNumber(timing.elapsedSeconds) &&
    isNonNegativeNumber(timing.activeSeconds) &&
    isNonNegativeNumber(timing.downtimeSeconds) &&
    (timing.targetVarianceMinutes === null ||
      (typeof timing.targetVarianceMinutes === "number" &&
        Number.isFinite(timing.targetVarianceMinutes))) &&
    isRecord(timing.downtimeByReason) &&
    Object.values(timing.downtimeByReason).every(isNonNegativeNumber)
  );
}

function isStageList(value: unknown): value is { data: ProductionStage[] } {
  return isRecord(value) && Array.isArray(value.data) && value.data.every(isStage);
}

function isPerformanceList(value: unknown): value is StagePerformance[] {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        isRecord(row) &&
        typeof row.stageCode === "string" &&
        typeof row.stageName === "string" &&
        Number.isSafeInteger(row.completedCount) &&
        Number(row.completedCount) > 0 &&
        (row.averageActiveMinutes === null ||
          (typeof row.averageActiveMinutes === "number" &&
            Number.isFinite(row.averageActiveMinutes))) &&
        (row.averageTargetMinutes === null ||
          (typeof row.averageTargetMinutes === "number" &&
            Number.isFinite(row.averageTargetMinutes))) &&
        (row.averageDowntimeMinutes === null ||
          (typeof row.averageDowntimeMinutes === "number" &&
            Number.isFinite(row.averageDowntimeMinutes))),
    )
  );
}

function formatDuration(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours > 0 ? `${hours} sa ${minutes} dk` : `${minutes} dk`;
}

function formatMinutes(minutes: number | null): string {
  return minutes === null ? "Hedef yok" : `${minutes.toLocaleString("tr-TR", { maximumFractionDigits: 1 })} dk`;
}

function statusLabel(status: StageStatus): string {
  return {
    PLANNED: "Planlandı",
    IN_PROGRESS: "Devam ediyor",
    PAUSED: "Duraklatıldı",
    COMPLETED: "Tamamlandı",
  }[status];
}

function eventLabel(eventType: StageEventType): string {
  return {
    START: "Başlatıldı",
    PAUSE: "Duruş kaydedildi",
    RESUME: "Devam ettirildi",
    COMPLETE: "Aşama tamamlandı",
  }[eventType];
}

function reasonLabel(reason: string): string {
  return DOWNTIME_REASONS.find(([code]) => code === reason)?.[1] ?? reason;
}

function varianceLabel(variance: number | null): string {
  if (variance === null) return "Hedef belirtilmedi";
  if (variance === 0) return "Hedefte";
  const amount = Math.abs(variance).toLocaleString("tr-TR", {
    maximumFractionDigits: 1,
  });
  return variance > 0 ? `${amount} dk hedef aşıldı` : `${amount} dk erken`;
}

export function ProductionStages({
  batchId,
  batchStatus,
}: {
  batchId: string;
  batchStatus: string;
}) {
  const { canManageProduction } = useCurrentUser();
  const mutationLock = useRef(false);
  const [stages, setStages] = useState<ProductionStage[]>([]);
  const [performance, setPerformance] = useState<StagePerformance[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [stageCode, setStageCode] = useState("");
  const [stageName, setStageName] = useState("");
  const [targetMinutes, setTargetMinutes] = useState("");
  const [pauseReason, setPauseReason] = useState<Record<string, string>>({});
  const [pauseNote, setPauseNote] = useState<Record<string, string>>({});
  const [eventNote, setEventNote] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const encodedId = encodeURIComponent(batchId);
      const [stagesResponse, performanceResponse] = await Promise.all([
        apiFetch(`${API_BASE_URL}/production-batches/${encodedId}/stages`),
        apiFetch(`${API_BASE_URL}/production-batches/stage-performance`),
      ]);
      const [stagePayload, performancePayload] = await Promise.all([
        readApiResponse(stagesResponse, "Üretim aşamalarını yükle", isStageList),
        readApiResponse(
          performanceResponse,
          "Üretim aşaması ortalamalarını yükle",
          isPerformanceList,
        ),
      ]);
      setStages(stagePayload.data);
      setPerformance(performancePayload);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Üretim aşamaları yüklenemedi.",
      );
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, refreshKey]);

  async function saveStage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canManageProduction || mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/stages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            stageCode,
            stageName,
            targetMinutes: targetMinutes ? Number(targetMinutes) : null,
          }),
        },
      );
      await readApiResponse(response, "Üretim aşamasını kaydet", isRecord);
      setStageCode("");
      setStageName("");
      setTargetMinutes("");
      await load();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Üretim aşaması kaydedilemedi.",
      );
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  }

  async function transition(
    stage: ProductionStage,
    action: "start" | "pause" | "resume" | "complete",
  ) {
    if (!canManageProduction || mutationLock.current) return;
    mutationLock.current = true;
    setSaving(true);
    setError(null);
    try {
      const body =
        action === "pause"
          ? {
              downtimeReason: pauseReason[stage.id] || "OTHER",
              note: pauseNote[stage.id]?.trim() || undefined,
            }
          : { note: eventNote[stage.id]?.trim() || undefined };
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/stages/${encodeURIComponent(stage.id)}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      await readApiResponse(response, "Üretim aşaması işlemi", isRecord);
      setPauseNote((current) => ({ ...current, [stage.id]: "" }));
      setEventNote((current) => ({ ...current, [stage.id]: "" }));
      await load();
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "Üretim aşaması güncellenemedi.",
      );
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  }

  async function removePlannedStage(stage: ProductionStage) {
    if (!canManageProduction || mutationLock.current) return;
    if (
      !window.confirm(
        `“${stage.stageName}” aşaması henüz başlamadı. Planı kaldırmak istiyor musunuz?`,
      )
    ) {
      return;
    }
    mutationLock.current = true;
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/stages/${encodeURIComponent(stage.id)}`,
        { method: "DELETE" },
      );
      await readApiResponse(response, "Planlanmış aşamayı kaldır", isRecord);
      await load();
    } catch (removeError) {
      setError(
        removeError instanceof Error
          ? removeError.message
          : "Aşama planı kaldırılamadı.",
      );
    } finally {
      mutationLock.current = false;
      setSaving(false);
    }
  }

  const performanceByCode = new Map(performance.map((row) => [row.stageCode, row]));

  return (
    <section
      aria-labelledby="production-stages-heading"
      className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 md:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="production-stages-heading" className="text-xl font-semibold text-white">
            Üretim aşamaları ve süreleri
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Aktif süreyi duruşlardan ayırın; hedef ve geçmiş ortalamayla karşılaştırın.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setRefreshKey((value) => value + 1)}
          disabled={loading || saving}
          className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 hover:border-zinc-500 disabled:opacity-50"
        >
          Yenile
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-4 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          {error}
        </p>
      )}

      {canManageProduction && batchStatus === "IN_PROGRESS" && (
        <form onSubmit={saveStage} className="mt-5 grid gap-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 md:grid-cols-[1fr_1.5fr_10rem_auto]">
          <label className="text-xs text-zinc-400">
            Aşama kodu
            <input
              required
              maxLength={40}
              value={stageCode}
              onChange={(event) => setStageCode(event.target.value)}
              placeholder="KARISIM"
              className="mt-1 block min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
            />
          </label>
          <label className="text-xs text-zinc-400">
            Aşama adı
            <input
              required
              maxLength={120}
              value={stageName}
              onChange={(event) => setStageName(event.target.value)}
              placeholder="Karıştırma"
              className="mt-1 block min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
            />
          </label>
          <label className="text-xs text-zinc-400">
            Hedef süre (dk)
            <input
              type="number"
              min={1}
              max={100000}
              step={1}
              value={targetMinutes}
              onChange={(event) => setTargetMinutes(event.target.value)}
              placeholder="İsteğe bağlı"
              className="mt-1 block min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
            />
          </label>
          <button
            type="submit"
            disabled={saving || !stageCode.trim() || !stageName.trim()}
            className="min-h-11 self-end rounded-lg bg-blue-500 px-4 text-sm font-semibold text-white hover:bg-blue-400 disabled:opacity-50"
          >
            Aşama ekle
          </button>
        </form>
      )}

      {loading ? (
        <p className="mt-5 text-sm text-zinc-400" role="status">Aşamalar yükleniyor…</p>
      ) : stages.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-zinc-700 p-5 text-sm text-zinc-400">
          Bu parti için henüz üretim aşaması kaydedilmemiş.
        </p>
      ) : (
        <div className="mt-5 space-y-4">
          {stages.map((stage) => {
            const average = performanceByCode.get(stage.stageCode);
            return (
              <article key={stage.id} className="rounded-xl border border-zinc-800 bg-zinc-950/50 p-4 md:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium tracking-wide text-zinc-500">{stage.stageCode}</p>
                    <h3 className="mt-1 text-lg font-semibold text-white">{stage.stageName}</h3>
                  </div>
                  <span className="rounded-full border border-zinc-700 px-3 py-1 text-xs text-zinc-300">
                    {statusLabel(stage.status)}
                  </span>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-5">
                  <div><dt className="text-xs text-zinc-500">Geçen süre</dt><dd className="mt-1 text-sm font-medium text-white">{formatDuration(stage.timing.elapsedSeconds)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Aktif çalışma</dt><dd className="mt-1 text-sm font-medium text-emerald-300">{formatDuration(stage.timing.activeSeconds)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Duruş</dt><dd className="mt-1 text-sm font-medium text-amber-300">{formatDuration(stage.timing.downtimeSeconds)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Hedef / fark</dt><dd className="mt-1 text-sm font-medium text-white">{formatMinutes(stage.targetMinutes)} · {varianceLabel(stage.timing.targetVarianceMinutes)}</dd></div>
                  <div><dt className="text-xs text-zinc-500">Önceki parti ort.</dt><dd className="mt-1 text-sm font-medium text-white">{average ? formatMinutes(average.averageActiveMinutes) : "Henüz veri yok"}</dd>{average && <dt className="mt-1 text-xs text-zinc-500">{average.completedCount} tamamlanmış parti</dt>}</div>
                </dl>

                {average && (
                  <p className="mt-2 text-xs text-zinc-500">
                    Geçmiş ortalama: hedef {formatMinutes(average.averageTargetMinutes)} · duruş {formatMinutes(average.averageDowntimeMinutes)}
                  </p>
                )}

                {Object.keys(stage.timing.downtimeByReason).length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2" aria-label="Duruş süreleri nedenlere göre">
                    {Object.entries(stage.timing.downtimeByReason).map(([reason, seconds]) => (
                      <span key={reason} className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-2.5 py-1 text-xs text-amber-200">
                        {reasonLabel(reason)}: {formatDuration(seconds)}
                      </span>
                    ))}
                  </div>
                )}

                {canManageProduction && batchStatus === "IN_PROGRESS" && stage.status !== "COMPLETED" && (
                  <div className="mt-4 flex flex-col gap-2 border-t border-zinc-800 pt-4 sm:flex-row sm:flex-wrap sm:items-end">
                    {stage.status === "IN_PROGRESS" && (
                      <>
                        <label className="text-xs text-zinc-400">
                          Duruş nedeni
                          <select
                            value={pauseReason[stage.id] ?? ""}
                            onChange={(event) => setPauseReason((current) => ({ ...current, [stage.id]: event.target.value }))}
                            className="mt-1 block min-h-11 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                          >
                            <option value="">Neden seçin</option>
                            {DOWNTIME_REASONS.map(([code, label]) => <option key={code} value={code}>{label}</option>)}
                          </select>
                        </label>
                        <label className="min-w-48 flex-1 text-xs text-zinc-400">
                          Duruş notu (isteğe bağlı)
                          <input
                            maxLength={500}
                            value={pauseNote[stage.id] ?? ""}
                            onChange={(event) => setPauseNote((current) => ({ ...current, [stage.id]: event.target.value }))}
                            className="mt-1 block min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                          />
                        </label>
                      </>
                    )}
                    {(stage.status === "PLANNED" || stage.status === "PAUSED") && (
                      <label className="min-w-48 flex-1 text-xs text-zinc-400">
                        İşlem notu (isteğe bağlı)
                        <input
                          maxLength={500}
                          value={eventNote[stage.id] ?? ""}
                          onChange={(event) => setEventNote((current) => ({ ...current, [stage.id]: event.target.value }))}
                          className="mt-1 block min-h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-sm text-white"
                        />
                      </label>
                    )}
                    {stage.status === "PLANNED" && <>
                      <button type="button" onClick={() => void transition(stage, "start")} disabled={saving} className="min-h-11 rounded-lg bg-blue-500 px-4 text-sm font-semibold text-white disabled:opacity-50">Başlat</button>
                      <button type="button" onClick={() => void removePlannedStage(stage)} disabled={saving} className="min-h-11 rounded-lg border border-red-500/30 px-4 text-sm font-medium text-red-300 disabled:opacity-50">Planı kaldır</button>
                    </>}
                    {stage.status === "IN_PROGRESS" && <>
                      <button type="button" onClick={() => void transition(stage, "pause")} disabled={saving || !pauseReason[stage.id]} className="min-h-11 rounded-lg border border-amber-500/40 px-4 text-sm font-semibold text-amber-200 disabled:opacity-50">Duruşu kaydet</button>
                      <button type="button" onClick={() => void transition(stage, "complete")} disabled={saving} className="min-h-11 rounded-lg bg-emerald-500 px-4 text-sm font-semibold text-black disabled:opacity-50">Aşamayı bitir</button>
                    </>}
                    {stage.status === "PAUSED" && <button type="button" onClick={() => void transition(stage, "resume")} disabled={saving} className="min-h-11 rounded-lg bg-blue-500 px-4 text-sm font-semibold text-white disabled:opacity-50">Devam ettir</button>}
                  </div>
                )}

                {stage.events.length > 0 && (
                  <details className="mt-4 border-t border-zinc-800 pt-3">
                    <summary className="cursor-pointer text-sm text-zinc-300">Aşama hareket geçmişi ({stage.events.length})</summary>
                    <ol className="mt-3 space-y-2">
                      {stage.events.map((event) => (
                        <li key={event.ledgerSequence} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-zinc-400">
                          <time dateTime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString("tr-TR")}</time>
                          <span className="text-zinc-200">{eventLabel(event.eventType)}</span>
                          {event.downtimeReason && <span className="text-amber-200">{reasonLabel(event.downtimeReason)}</span>}
                          {event.note && <span>{event.note}</span>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
