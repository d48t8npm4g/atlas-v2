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
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [meta, setMeta] = useState<AuditLogResponse["meta"] | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState("");

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  const loadEntries = useCallback(async () => {
    try {
      setIsLoading(true);
      setError("");
      const params = new URLSearchParams({ page: String(page), limit: String(PAGE_LIMIT) });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);
      const response = await apiFetch(
        `${API_BASE_URL}/auth/audit-logs?${params.toString()}`,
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
  }, [page, debouncedSearch, fromDate, toDate]);

  const exportAllMatchingEntries = async () => {
    setIsExporting(true);
    setExportError("");
    try {
      const fetchPage = async (requestedPage: number) => {
        const params = new URLSearchParams({ page: String(requestedPage), limit: "100" });
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (fromDate) params.set("fromDate", fromDate);
        if (toDate) params.set("toDate", toDate);
        const response = await apiFetch(`${API_BASE_URL}/auth/audit-logs?${params.toString()}`, {
          cache: "no-store",
        });
        if (!response.ok) throw new Error(`Audit export failed. HTTP ${response.status}.`);
        const result = (await response.json()) as AuditLogResponse;
        if (!Array.isArray(result.data) || !result.meta) {
          throw new Error("The audit export returned an invalid response.");
        }
        return result;
      };

      const firstPage = await fetchPage(1);
      const allEntries = [...firstPage.data];
      for (let requestedPage = 2; requestedPage <= firstPage.meta.totalPages; requestedPage += 1) {
        const result = await fetchPage(requestedPage);
        allEntries.push(...result.data);
      }

      const csvCell = (value: unknown) => {
        let text = value == null ? "" : String(value);
        if (typeof value !== "number" && /^\s*[=+@\-]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
      };
      const rows: unknown[][] = [
        ["Timestamp", "User", "Email", "Role", "Action", "Record type", "Record ID", "Before", "After"],
        ...allEntries.map((entry) => [
          new Date(entry.createdAt).toISOString(),
          entry.actor?.name ?? "Former user",
          entry.actor?.email ?? "",
          entry.actor?.role ?? "",
          entry.action,
          entry.entityType,
          entry.entityId,
          JSON.stringify(entry.before),
          JSON.stringify(entry.after),
        ]),
      ];
      const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
      const objectUrl = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = `atlas-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (exportFailure) {
      setExportError(exportFailure instanceof Error ? exportFailure.message : "Audit export failed.");
    } finally {
      setIsExporting(false);
    }
  };

  const clearFilters = () => {
    setPage(1);
    setSearch("");
    setFromDate("");
    setToDate("");
  };

  useEffect(() => {
    // Results update this page only after the asynchronous API request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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
          <div className="flex gap-2">
            <button onClick={() => { setIsLoading(true); setError(""); void loadEntries(); }} disabled={isLoading} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900 disabled:opacity-50">
              Refresh
            </button>
            <button
              type="button"
              onClick={exportAllMatchingEntries}
              disabled={isExporting || isLoading || !meta?.total || search.trim() !== debouncedSearch}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExporting ? "Exporting…" : `Export ${meta?.total ?? 0} records`}
            </button>
          </div>
        </header>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <label htmlFor="audit-search" className="mb-2 block text-sm font-medium text-zinc-300">
            Search audit history
          </label>
          <input
            id="audit-search"
            type="search"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Action, user, record type, or record ID"
            autoComplete="off"
            className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-4 py-3 text-sm text-white outline-none transition placeholder:text-zinc-500 focus:border-blue-500 sm:max-w-xl"
          />
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-zinc-400">
              From date
              <input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(event) => { setPage(1); setFromDate(event.target.value); }}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-400">
              To date
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => { setPage(1); setToDate(event.target.value); }}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
              />
            </label>
            <button
              type="button"
              onClick={clearFilters}
              disabled={!search && !fromDate && !toDate}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear filters
            </button>
          </div>
          {meta && <p className="mt-2 text-xs text-zinc-500">{meta.total} matching audit records</p>}
          {exportError && <p role="alert" className="mt-2 text-sm text-red-400">{exportError}</p>}
        </section>

        {error && <p role="alert" className="rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-300">{error}</p>}
        {isLoading ? (
          <p className="py-12 text-center text-zinc-400">Loading audit history…</p>
        ) : entries.length === 0 ? (
          <p className="rounded-xl border border-zinc-800 p-8 text-center text-zinc-400">{debouncedSearch || fromDate || toDate ? "No audit records match the selected filters." : "No changes have been recorded yet."}</p>
        ) : (
          <>
          <div className="hidden overflow-x-auto rounded-xl border border-zinc-800 md:block">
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
          <div className="space-y-3 md:hidden">
            {entries.map((entry) => (
              <article key={entry.id} className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="font-medium text-zinc-100">{entry.action}</p>
                  <time className="shrink-0 text-right text-xs text-zinc-500">
                    {new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.createdAt))}
                  </time>
                </div>
                <dl className="mt-4 grid gap-3 border-t border-zinc-800 pt-3 text-sm">
                  <div>
                    <dt className="text-xs text-zinc-500">User</dt>
                    <dd className="mt-1 text-zinc-200">{entry.actor?.name || entry.actor?.email || "Former user"}</dd>
                    {entry.actor?.role && <dd className="mt-0.5 text-xs text-zinc-500">{entry.actor.role}</dd>}
                  </div>
                  <div>
                    <dt className="text-xs text-zinc-500">Record</dt>
                    <dd className="mt-1 break-all text-zinc-200">{entry.entityType}</dd>
                    <dd className="mt-0.5 break-all text-xs text-zinc-500">{entry.entityId ?? "—"}</dd>
                  </div>
                </dl>
                <details className="mt-4 border-t border-zinc-800 pt-3">
                  <summary className="cursor-pointer text-sm text-blue-300 outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                    View before / after
                  </summary>
                  <div className="mt-3 space-y-3">
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/40 p-3 text-xs text-zinc-300"><strong>Before</strong>{"\n"}{JSON.stringify(entry.before, null, 2) ?? "—"}</pre>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/40 p-3 text-xs text-zinc-300"><strong>After</strong>{"\n"}{JSON.stringify(entry.after, null, 2) ?? "—"}</pre>
                  </div>
                </details>
              </article>
            ))}
          </div>
          </>
        )}

        {!isLoading && meta && meta.totalPages > 1 && (
          <nav aria-label="Audit log pages" className="flex items-center justify-between rounded-xl border border-zinc-800 px-5 py-4">
            <p aria-live="polite" aria-atomic="true" className="text-sm text-zinc-400">
              Page <span className="font-medium text-white">{meta.page}</span> of{" "}
              <span className="font-medium text-white">{meta.totalPages}</span>
              <span className="ml-2 text-zinc-500">({meta.total} records)</span>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!meta.hasPreviousPage || isLoading}
                onClick={() => { setIsLoading(true); setError(""); setPage((current) => Math.max(current - 1, 1)); }}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!meta.hasNextPage || isLoading}
                onClick={() => { setIsLoading(true); setError(""); setPage((current) => current + 1); }}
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
