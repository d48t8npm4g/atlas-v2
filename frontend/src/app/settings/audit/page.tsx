"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { collectAllPages, isPaginatedData } from "@/lib/pagination";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { getSingleQueryValue } from "@/lib/urlSearchParams";

type AuditEntry = {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorIdSnapshot: string | null;
  actorEmailSnapshot: string | null;
  actorNameSnapshot: string | null;
  actorRoleSnapshot: string | null;
  before: unknown;
  after: unknown;
  createdAt: string;
  actor: {
    id: string;
    email: string;
    name: string | null;
    role: string;
  } | null;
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

function auditActionLabel(action: string): string {
  if (action === "AUTH_LOGIN_SUCCESS") return "Giriş başarılı";
  if (action === "AUTH_LOGIN_FAILURE") return "Giriş başarısız";
  if (action === "POST /auth/logout") return "Çıkış yapıldı";
  return action;
}

function formatAuditTimestamp(timestamp: string): string {
  return new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(timestamp));
}

function parseAuditPage(value: string | null): number {
  if (!value || !/^\d+$/.test(value)) return 1;
  const page = Number(value);
  return Number.isSafeInteger(page) && page >= 1 && page <= 1_000_000
    ? page
    : 1;
}

function parseAuditDate(value: string | null): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return "";
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
    ? value
    : "";
}

function isAuditLogResponse(value: unknown): value is AuditLogResponse {
  if (!isPaginatedData(value)) return false;
  const ids = new Set<string>();
  return value.data.every((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      return false;
    const row = entry as Record<string, unknown>;
    if (
      typeof row.id !== "string" ||
      !row.id ||
      typeof row.action !== "string" ||
      typeof row.entityType !== "string" ||
      !(row.entityId === null || typeof row.entityId === "string") ||
      !(
        row.actorIdSnapshot === null || typeof row.actorIdSnapshot === "string"
      ) ||
      !(
        row.actorEmailSnapshot === null ||
        typeof row.actorEmailSnapshot === "string"
      ) ||
      !(
        row.actorNameSnapshot === null ||
        typeof row.actorNameSnapshot === "string"
      ) ||
      !(
        row.actorRoleSnapshot === null ||
        typeof row.actorRoleSnapshot === "string"
      ) ||
      typeof row.createdAt !== "string" ||
      !Number.isFinite(Date.parse(row.createdAt))
    )
      return false;
    if (ids.has(row.id)) return false;
    ids.add(row.id);
    if (row.actor === null) return true;
    if (!row.actor || typeof row.actor !== "object" || Array.isArray(row.actor))
      return false;
    const actor = row.actor as Record<string, unknown>;
    return (
      typeof actor.id === "string" &&
      typeof actor.email === "string" &&
      (actor.name === null || typeof actor.name === "string") &&
      typeof actor.role === "string"
    );
  });
}

function AuditLogContent() {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const searchParamsKey = searchParams.toString();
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
  const [exportProgress, setExportProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [exportError, setExportError] = useState("");
  const requestVersion = useRef(0);
  const requestControllerRef = useRef<AbortController | null>(null);
  const exportControllerRef = useRef<AbortController | null>(null);
  const [appliedSearchParamsKey, setAppliedSearchParamsKey] = useState<
    string | null
  >(null);
  const filtersReady = appliedSearchParamsKey === searchParamsKey;

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const query = new URLSearchParams(searchParamsKey);
      const requestedSearch = getSingleQueryValue(query, "search") ?? "";
      const requestedFromDate = parseAuditDate(
        getSingleQueryValue(query, "fromDate"),
      );
      const requestedToDate = parseAuditDate(
        getSingleQueryValue(query, "toDate"),
      );
      const hasValidDateRange =
        !requestedFromDate ||
        !requestedToDate ||
        requestedFromDate <= requestedToDate;
      const restoredSearch =
        requestedSearch.length <= 100 ? requestedSearch : "";

      setSearch(restoredSearch);
      setDebouncedSearch(restoredSearch.trim());
      setFromDate(hasValidDateRange ? requestedFromDate : "");
      setToDate(hasValidDateRange ? requestedToDate : "");
      setPage(parseAuditPage(getSingleQueryValue(query, "page")));
      setAppliedSearchParamsKey(searchParamsKey);
    }, 0);

    return () => window.clearTimeout(timeout);
  }, [searchParamsKey]);

  useEffect(() => {
    if (!filtersReady) return;
    const query = new URLSearchParams(searchParamsKey);
    const setOptionalParameter = (key: string, value: string) => {
      if (value) query.set(key, value);
      else query.delete(key);
    };

    setOptionalParameter("search", debouncedSearch);
    setOptionalParameter("fromDate", fromDate);
    setOptionalParameter("toDate", toDate);
    setOptionalParameter("page", page > 1 ? String(page) : "");

    const nextSearchParamsKey = query.toString();
    if (nextSearchParamsKey !== searchParamsKey) {
      const nextUrl = `${pathname}${nextSearchParamsKey ? `?${nextSearchParamsKey}` : ""}${window.location.hash}`;
      router.replace(nextUrl, { scroll: false });
    }
  }, [
    debouncedSearch,
    filtersReady,
    fromDate,
    page,
    pathname,
    router,
    searchParamsKey,
    toDate,
  ]);

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
    }, 300);
    return () => window.clearTimeout(timeoutId);
  }, [search]);

  const loadEntries = useCallback(async () => {
    requestControllerRef.current?.abort();
    const controller = new AbortController();
    requestControllerRef.current = controller;
    const requestId = ++requestVersion.current;
    try {
      setIsLoading(true);
      setError("");
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_LIMIT),
      });
      if (debouncedSearch) params.set("search", debouncedSearch);
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);
      const response = await apiFetch(
        `${API_BASE_URL}/auth/audit-logs?${params.toString()}`,
        {
          cache: "no-store",
          signal: controller.signal,
        },
      );
      const result = await readApiResponse(
        response,
        "Load audit history",
        isAuditLogResponse,
      );
      if (requestId !== requestVersion.current || controller.signal.aborted)
        return;
      setEntries(result.data);
      setMeta(result.meta);
      if (result.meta.page !== page) setPage(result.meta.page);
    } catch (loadError) {
      if (requestId !== requestVersion.current || controller.signal.aborted)
        return;
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Audit history could not be loaded.",
      );
    } finally {
      if (requestId === requestVersion.current) {
        requestControllerRef.current = null;
        setIsLoading(false);
      }
    }
  }, [page, debouncedSearch, fromDate, toDate]);

  const exportAllMatchingEntries = async () => {
    const controller = new AbortController();
    exportControllerRef.current?.abort();
    exportControllerRef.current = controller;
    setIsExporting(true);
    setExportProgress({ completed: 0, total: 0 });
    setExportError("");
    try {
      const fetchPage = async (
        requestedPage: number,
        signal: AbortSignal = controller.signal,
      ) => {
        const params = new URLSearchParams({
          page: String(requestedPage),
          limit: "100",
        });
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (fromDate) params.set("fromDate", fromDate);
        if (toDate) params.set("toDate", toDate);
        const response = await apiFetch(
          `${API_BASE_URL}/auth/audit-logs?${params.toString()}`,
          {
            cache: "no-store",
            signal,
          },
        );
        return readApiResponse(response, "Audit export", isAuditLogResponse);
      };

      const firstPage = await fetchPage(1);
      const allEntries = await collectAllPages(
        firstPage,
        fetchPage,
        (progress) => setExportProgress(progress),
        controller.signal,
      );
      controller.signal.throwIfAborted();

      const rows: unknown[][] = [
        [
          "Timestamp",
          "User",
          "Email",
          "Role",
          "Action",
          "Record type",
          "Record ID",
          "Before",
          "After",
        ],
        ...allEntries.map((entry) => [
          new Date(entry.createdAt).toISOString(),
          entry.actorNameSnapshot ?? entry.actor?.name ?? "Former user",
          entry.actorEmailSnapshot ?? entry.actor?.email ?? "",
          entry.actorRoleSnapshot ?? entry.actor?.role ?? "",
          auditActionLabel(entry.action),
          entry.entityType,
          entry.entityId,
          JSON.stringify(entry.before),
          JSON.stringify(entry.after),
        ]),
      ];
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadCsvFile(
        `atlas-audit-log-${new Date().toISOString().slice(0, 10)}.csv`,
        csv,
      );
    } catch (exportFailure) {
      if (controller.signal.aborted) return;
      setExportError(
        exportFailure instanceof Error
          ? exportFailure.message
          : "Audit export failed.",
      );
    } finally {
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null;
        setIsExporting(false);
        setExportProgress(null);
      }
    }
  };

  useEffect(
    () => () => {
      exportControllerRef.current?.abort();
    },
    [debouncedSearch, fromDate, search, toDate],
  );

  const clearFilters = () => {
    setPage(1);
    setSearch("");
    setFromDate("");
    setToDate("");
  };

  useEffect(() => {
    if (!filtersReady) return;
    // Results update this page only after the asynchronous API request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadEntries();
    return () => {
      requestVersion.current += 1;
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
    };
  }, [filtersReady, loadEntries]);

  useEffect(
    () => () => {
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      exportControllerRef.current?.abort();
      exportControllerRef.current = null;
    },
    [],
  );

  return (
    <main className="min-h-screen bg-zinc-950 px-6 py-10 text-zinc-100 md:px-10">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-medium uppercase tracking-[0.2em] text-blue-400">
              Settings
            </p>
            <h1 className="mt-2 text-3xl font-bold">Audit Log</h1>
            <p className="mt-2 text-sm text-zinc-400">
              Recent changes made by signed-in users. Passwords and tokens are
              excluded.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setIsLoading(true);
                setError("");
                void loadEntries();
              }}
              disabled={isLoading}
              aria-busy={isLoading}
              className="rounded-lg border border-zinc-700 px-4 py-2 text-sm hover:bg-zinc-900 disabled:opacity-50"
            >
              {isLoading ? "Refreshing…" : "Refresh"}
            </button>
            <button
              type="button"
              onClick={exportAllMatchingEntries}
              disabled={
                isExporting ||
                isLoading ||
                !meta?.total ||
                search.trim() !== debouncedSearch
              }
              aria-live="polite"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExporting
                ? exportProgress?.total
                  ? `Exporting ${exportProgress.completed} of ${exportProgress.total} records…`
                  : "Preparing export…"
                : `Export ${meta?.total ?? 0} records`}
            </button>
          </div>
        </header>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4">
          <label
            htmlFor="audit-search"
            className="mb-2 block text-sm font-medium text-zinc-300"
          >
            Search audit history
          </label>
          <input
            id="audit-search"
            type="search"
            value={search}
            maxLength={100}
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
                onChange={(event) => {
                  setPage(1);
                  setFromDate(event.target.value);
                }}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-zinc-400">
              To date
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(event) => {
                  setPage(1);
                  setToDate(event.target.value);
                }}
                className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white outline-none focus:border-blue-500"
              />
            </label>
            <button
              type="button"
              onClick={clearFilters}
              disabled={!search && !fromDate && !toDate && page === 1}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear filters
            </button>
          </div>
          {meta && (
            <p className="mt-2 text-xs text-zinc-500">
              {meta.total} matching audit records
            </p>
          )}
          {exportError && (
            <p role="alert" className="mt-2 text-sm text-red-400">
              {exportError}
            </p>
          )}
        </section>

        {error && (
          <p
            role="alert"
            className="rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-300"
          >
            {error}
          </p>
        )}
        {isLoading ? (
          <p className="py-12 text-center text-zinc-400">
            Loading audit history…
          </p>
        ) : entries.length === 0 ? (
          <p className="rounded-xl border border-zinc-800 p-8 text-center text-zinc-400">
            {debouncedSearch || fromDate || toDate
              ? "No audit records match the selected filters."
              : "No changes have been recorded yet."}
          </p>
        ) : (
          <>
            <div className="hidden overflow-x-auto rounded-xl border border-zinc-800 md:block">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="bg-zinc-900 text-xs uppercase tracking-wider text-zinc-400">
                  <tr>
                    <th className="px-4 py-3">When</th>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Record</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800">
                  {entries.map((entry) => (
                    <tr key={entry.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-4 text-zinc-300">
                        {formatAuditTimestamp(entry.createdAt)}
                      </td>
                      <td className="px-4 py-4">
                        <div>
                          {entry.actorNameSnapshot ||
                            entry.actor?.name ||
                            entry.actorEmailSnapshot ||
                            entry.actor?.email ||
                            "Former user"}
                        </div>
                        <div className="mt-1 text-xs text-zinc-500">
                          {entry.actorRoleSnapshot ?? entry.actor?.role ?? ""}
                        </div>
                      </td>
                      <td className="px-4 py-4 font-medium text-zinc-200">
                        {auditActionLabel(entry.action)}
                      </td>
                      <td className="px-4 py-4 text-zinc-300">
                        <div>{entry.entityType}</div>
                        <div className="mt-1 max-w-48 truncate text-xs text-zinc-500">
                          {entry.entityId ?? "—"}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <details>
                          <summary className="cursor-pointer text-blue-300">
                            View before / after
                          </summary>
                          <div className="mt-3 grid gap-3 xl:grid-cols-2">
                            <pre className="max-h-64 overflow-auto rounded-lg bg-black/40 p-3 text-xs text-zinc-300">
                              <strong>Before</strong>
                              {"\n"}
                              {JSON.stringify(entry.before, null, 2) ?? "—"}
                            </pre>
                            <pre className="max-h-64 overflow-auto rounded-lg bg-black/40 p-3 text-xs text-zinc-300">
                              <strong>After</strong>
                              {"\n"}
                              {JSON.stringify(entry.after, null, 2) ?? "—"}
                            </pre>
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
                <article
                  key={entry.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <p className="font-medium text-zinc-100">
                      {auditActionLabel(entry.action)}
                    </p>
                    <time className="shrink-0 text-right text-xs text-zinc-500">
                      {formatAuditTimestamp(entry.createdAt)}
                    </time>
                  </div>
                  <dl className="mt-4 grid gap-3 border-t border-zinc-800 pt-3 text-sm">
                    <div>
                      <dt className="text-xs text-zinc-500">User</dt>
                      <dd className="mt-1 text-zinc-200">
                        {entry.actorNameSnapshot ||
                          entry.actor?.name ||
                          entry.actorEmailSnapshot ||
                          entry.actor?.email ||
                          "Former user"}
                      </dd>
                      {(entry.actor?.role || entry.actorRoleSnapshot) && (
                        <dd className="mt-0.5 text-xs text-zinc-500">
                          {entry.actorRoleSnapshot ?? entry.actor?.role}
                        </dd>
                      )}
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">Record</dt>
                      <dd className="mt-1 break-all text-zinc-200">
                        {entry.entityType}
                      </dd>
                      <dd className="mt-0.5 break-all text-xs text-zinc-500">
                        {entry.entityId ?? "—"}
                      </dd>
                    </div>
                  </dl>
                  <details className="mt-4 border-t border-zinc-800 pt-3">
                    <summary className="cursor-pointer text-sm text-blue-300 outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
                      View before / after
                    </summary>
                    <div className="mt-3 space-y-3">
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/40 p-3 text-xs text-zinc-300">
                        <strong>Before</strong>
                        {"\n"}
                        {JSON.stringify(entry.before, null, 2) ?? "—"}
                      </pre>
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/40 p-3 text-xs text-zinc-300">
                        <strong>After</strong>
                        {"\n"}
                        {JSON.stringify(entry.after, null, 2) ?? "—"}
                      </pre>
                    </div>
                  </details>
                </article>
              ))}
            </div>
          </>
        )}

        {!isLoading && meta && meta.totalPages > 1 && (
          <nav
            aria-label="Audit log pages"
            className="flex items-center justify-between rounded-xl border border-zinc-800 px-5 py-4"
          >
            <p
              aria-live="polite"
              aria-atomic="true"
              className="text-sm text-zinc-400"
            >
              Page <span className="font-medium text-white">{meta.page}</span>{" "}
              of{" "}
              <span className="font-medium text-white">{meta.totalPages}</span>
              <span className="ml-2 text-zinc-500">({meta.total} records)</span>
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!meta.hasPreviousPage || isLoading}
                onClick={() => {
                  setIsLoading(true);
                  setError("");
                  setPage((current) => Math.max(current - 1, 1));
                }}
                className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!meta.hasNextPage || isLoading}
                onClick={() => {
                  setIsLoading(true);
                  setError("");
                  setPage((current) => current + 1);
                }}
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

export default function AuditLogPage() {
  return (
    <Suspense
      fallback={
        <div
          aria-busy="true"
          className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-500"
          role="status"
        >
          Loading audit history…
        </div>
      }
    >
      <AuditLogContent />
    </Suspense>
  );
}
