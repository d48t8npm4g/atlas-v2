"use client";

import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL, apiFetch } from "@/lib/api";

type AuditEntry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
  actor: { id: string; email: string; name: string | null; role: string } | null;
};

type AuditLogResponse = {
  data: AuditEntry[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
};

const PAGE_LIMIT = 25;

export default function AuditLogPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState<AuditLogResponse["meta"] | null>(null);

  const loadEntries = useCallback(async () => {
    setIsLoading(true);
    setError("");
    try {
      const response = await apiFetch(
        `${API_BASE_URL}/auth/audit-logs?page=${page}&limit=${PAGE_LIMIT}`,
        {
        cache: "no-store",
        },
      );
      if (!response.ok) {
        throw new Error("Audit history could not be loaded. Sign in as an admin and try again.");
      }
      const result = (await response.json()) as AuditLogResponse;
      setEntries(result.data);
      setMeta(result.meta);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Audit history could not be loaded.");
    } finally {
      setIsLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-10 text-zinc-100 md:px-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-blue-400">Settings</p>
            <h1 className="mt-2 text-3xl font-bold">Audit Log</h1>
            <p className="mt-2 text-sm text-zinc-400">Recent changes made by signed-in users. Passwords and tokens are excluded.</p>
          </div>
          <button onClick={() => void loadEntries()} disabled={isLoading} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900 disabled:opacity-50">
            Refresh
          </button>
        </header>

        {error && <p role="alert" className="rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-300">{error}</p>}
        {isLoading ? (
          <p className="py-12 text-center text-zinc-400">Loading audit history…</p>
        ) : entries.length === 0 ? (
          <p className="rounded-xl border border-zinc-800 p-8 text-center text-zinc-400">No changes have been recorded yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-zinc-800">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-zinc-900 text-xs uppercase tracking-wider text-zinc-400">
                <tr><th className="px-4 py-3">When</th><th className="px-4 py-3">User</th><th className="px-4 py-3">Action</th><th className="px-4 py-3">Record</th><th className="px-4 py-3">Details</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {entries.map((entry) => (
                  <tr key={entry.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-4 text-zinc-300">{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.createdAt))}</td>
                    <td className="px-4 py-4"><div>{entry.actor?.name || entry.actor?.email || "Former user"}</div><div className="mt-1 text-xs text-zinc-500">{entry.actor?.role ?? ""}</div></td>
                    <td className="px-4 py-4 font-medium text-zinc-200">{entry.action}</td>
                    <td className="px-4 py-4 text-zinc-300"><div>{entry.entityType}</div><div className="mt-1 max-w-48 truncate text-xs text-zinc-500">{entry.entityId ?? "—"}</div></td>
                    <td className="px-4 py-4">
                      <details>
                        <summary className="cursor-pointer text-blue-300">View before / after</summary>
                        <div className="mt-3 grid gap-3 xl:grid-cols-2">
                          <pre className="max-h-64 overflow-auto rounded-lg bg-black/40 p-3 text-xs text-zinc-300"><strong>Before</strong>{"\n"}{JSON.stringify(entry.before, null, 2) ?? "—"}</pre>
                          <pre className="max-h-64 overflow-auto rounded-lg bg-black/40 p-3 text-xs text-zinc-300"><strong>After</strong>{"\n"}{JSON.stringify(entry.after, null, 2) ?? "—"}</pre>
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && meta && meta.totalPages > 1 && (
          <nav aria-label="Audit log pages" className="flex items-center justify-between rounded-xl border border-zinc-800 px-5 py-4">
            <p className="text-sm text-zinc-400">
              Page <span className="font-medium text-white">{meta.page}</span> of{" "}
              <span className="font-medium text-white">{meta.totalPages}</span>
              <span className="ml-2 text-zinc-500">({meta.total} records)</span>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!meta.hasPreviousPage || isLoading}
                onClick={() => setPage((current) => Math.max(current - 1, 1))}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!meta.hasNextPage || isLoading}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </nav>
        )}
      </div>
    </main>
  );
}
