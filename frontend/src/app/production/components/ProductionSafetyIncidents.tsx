"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { useAuthSession } from "@/lib/AuthSessionContext";

type IncidentType = "NEAR_MISS" | "INJURY" | "EQUIPMENT" | "PROCESS" | "OTHER";
type Severity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

interface SafetyIncident {
  id: string;
  incidentType: IncidentType;
  severity: Severity;
  note: string;
  occurredAt: string;
  createdAt: string;
  actor: { id: string; name: string | null };
}

const INCIDENT_TYPES: Array<[IncidentType, string]> = [
  ["NEAR_MISS", "Ramak kala"],
  ["INJURY", "Yaralanma"],
  ["EQUIPMENT", "Ekipman"],
  ["PROCESS", "Süreç"],
  ["OTHER", "Diğer"],
];
const SEVERITIES: Array<[Severity, string]> = [
  ["LOW", "Düşük"],
  ["MEDIUM", "Orta"],
  ["HIGH", "Yüksek"],
  ["CRITICAL", "Kritik"],
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isIncidentList(value: unknown): value is SafetyIncident[] {
  return (
    Array.isArray(value) &&
    value.every(
      (incident) =>
        isRecord(incident) &&
        typeof incident.id === "string" &&
        INCIDENT_TYPES.some(([code]) => code === incident.incidentType) &&
        SEVERITIES.some(([code]) => code === incident.severity) &&
        typeof incident.note === "string" &&
        typeof incident.occurredAt === "string" &&
        Number.isFinite(Date.parse(incident.occurredAt)) &&
        typeof incident.createdAt === "string" &&
        Number.isFinite(Date.parse(incident.createdAt)) &&
        isRecord(incident.actor) &&
        typeof incident.actor.id === "string" &&
        (typeof incident.actor.name === "string" ||
          incident.actor.name === null),
    )
  );
}

function label(items: Array<[string, string]>, code: string) {
  return items.find(([value]) => value === code)?.[1] ?? code;
}

export function ProductionSafetyIncidents({
  batchId,
  batchStatus,
}: {
  batchId: string;
  batchStatus: string;
}) {
  const { user } = useAuthSession();
  const canLog = [
    "ADMIN",
    "RESPONSIBLE_MANAGER",
    "PRODUCTION",
    "OPERATOR",
  ].includes(user?.role ?? "");
  const [incidents, setIncidents] = useState<SafetyIncident[]>([]);
  const [incidentType, setIncidentType] = useState<IncidentType>("NEAR_MISS");
  const [severity, setSeverity] = useState<Severity>("LOW");
  const [note, setNote] = useState("");
  const [occurredAt, setOccurredAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/safety-incidents`,
        { cache: "no-store" },
      );
      setIncidents(
        await readApiResponse(
          response,
          "Güvenlik olaylarını yükle",
          isIncidentList,
        ),
      );
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Güvenlik kayıtları yüklenemedi.",
      );
    } finally {
      setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function addIncident(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canLog || saving || !note.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/production-batches/${encodeURIComponent(batchId)}/safety-incidents`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            incidentType,
            severity,
            note: note.trim(),
            ...(occurredAt
              ? { occurredAt: new Date(occurredAt).toISOString() }
              : {}),
          }),
        },
      );
      await readApiResponse(response, "Güvenlik olayı kaydet", isRecord);
      setNote("");
      setOccurredAt("");
      await load();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Güvenlik olayı kaydedilemedi.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 md:p-6">
      <h2 className="text-lg font-semibold text-white">
        İş güvenliği olay defteri
      </h2>
      <p className="mt-1 text-sm text-zinc-400">
        Kayıtlar değiştirilemez; düzeltme gerekiyorsa yeni açıklayıcı kayıt
        oluşturulur.
      </p>
      {canLog && batchStatus !== "CANCELLED" && (
        <form onSubmit={addIncident} className="mt-5 grid gap-3 md:grid-cols-2">
          <label className="text-sm text-zinc-300">
            Olay türü
            <select
              value={incidentType}
              onChange={(event) =>
                setIncidentType(event.target.value as IncidentType)
              }
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            >
              {INCIDENT_TYPES.map(([code, title]) => (
                <option key={code} value={code}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-zinc-300">
            Şiddet
            <select
              value={severity}
              onChange={(event) => setSeverity(event.target.value as Severity)}
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            >
              {SEVERITIES.map(([code, title]) => (
                <option key={code} value={code}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-zinc-300">
            Olay zamanı (isteğe bağlı)
            <input
              type="datetime-local"
              value={occurredAt}
              onChange={(event) => setOccurredAt(event.target.value)}
              className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            />
          </label>
          <label className="text-sm text-zinc-300 md:row-span-2">
            Olay açıklaması
            <textarea
              required
              maxLength={1000}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="mt-2 min-h-28 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-white"
            />
          </label>
          <button
            disabled={saving || !note.trim()}
            className="rounded-lg bg-amber-500 px-4 py-2.5 font-semibold text-black disabled:opacity-50"
          >
            {saving ? "Kaydediliyor…" : "Olayı kaydet"}
          </button>
        </form>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-900 bg-red-950/40 p-3 text-sm text-red-200"
        >
          {error}
        </p>
      )}
      <div className="mt-5 space-y-3">
        {loading ? (
          <p className="text-sm text-zinc-500">Kayıtlar yükleniyor…</p>
        ) : incidents.length === 0 ? (
          <p className="text-sm text-zinc-500">
            Bu parti için olay kaydı yok. Bu durum, iş güvenliği değerlendirmesi
            yerine geçmez.
          </p>
        ) : (
          incidents.map((incident) => (
            <article
              key={incident.id}
              className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
            >
              <div className="flex flex-wrap justify-between gap-2 text-sm">
                <strong>
                  {label(INCIDENT_TYPES, incident.incidentType)} ·{" "}
                  {label(SEVERITIES, incident.severity)}
                </strong>
                <time dateTime={incident.occurredAt} className="text-zinc-500">
                  {new Date(incident.occurredAt).toLocaleString("tr-TR")}
                </time>
              </div>
              <p className="mt-2 whitespace-pre-wrap text-sm text-zinc-300">
                {incident.note}
              </p>
              <p className="mt-2 text-xs text-zinc-500">
                Kaydeden: {incident.actor.name || "Kullanıcı"} · kayıt zamanı{" "}
                {new Date(incident.createdAt).toLocaleString("tr-TR")}
              </p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
