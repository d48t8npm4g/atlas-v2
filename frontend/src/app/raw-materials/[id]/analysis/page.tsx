"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";

import {
  AnalysisStatus,
  AnalysisSummary,
  LabAnalysis,
  getAnalysesPage,
} from "../../services/analysisService";
import { getRawMaterial } from "../../services/rawMaterialService";
import { RawMaterial } from "../../types";
import { csvCell, downloadCsvFile } from "@/lib/csv";
import { collectAllPages } from "@/lib/pagination";

const ANALYSIS_PAGE_SIZE = 25;

const STATUS_LABELS: Record<AnalysisStatus, string> = {
  WAITING: "Waiting",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
};

const STATUS_STYLES: Record<AnalysisStatus, string> = {
  WAITING: "border-yellow-500/20 bg-yellow-500/10 text-yellow-300",
  IN_PROGRESS: "border-sky-500/20 bg-sky-500/10 text-sky-300",
  COMPLETED: "border-emerald-500/20 bg-emerald-500/10 text-emerald-300",
};

function formatDate(value: string | null, dateOnly = false) {
  if (!value) return "—";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(dateOnly ? { timeZone: "UTC" } : {}),
  });
}

function formatResultValue(value: unknown) {
  if (value === null) return "—";
  if (typeof value === "string") return value || "—";
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "Result could not be displayed.";
  }
}

function shouldPreserveResultFormatting(value: unknown) {
  return (
    (typeof value === "object" && value !== null) ||
    (typeof value === "string" && value.includes("\n"))
  );
}

function formatResultLabel(value: string) {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\w/, (character) => character.toUpperCase());
}

function AnalysisCard({ analysis }: { analysis: LabAnalysis }) {
  const resultEntries = Object.entries(analysis.results ?? {});

  return (
    <article className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-lg sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <p className="font-mono text-xs text-zinc-500">
            {analysis.analysisNo || "No analysis number"}
          </p>
          <h2 className="mt-1 break-words text-lg font-semibold text-zinc-100">
            {analysis.laboratory || "Laboratory analysis"}
          </h2>
          {analysis.analyst && (
            <p className="mt-1 text-sm text-zinc-500">Analyst: {analysis.analyst}</p>
          )}
        </div>

        <span
          className={`w-fit shrink-0 rounded-lg border px-3 py-1.5 text-xs font-semibold ${STATUS_STYLES[analysis.status]}`}
        >
          {STATUS_LABELS[analysis.status]}
        </span>
      </div>

      <dl className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <dt className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Analysis date
          </dt>
          <dd className="mt-1 text-sm text-zinc-300">{formatDate(analysis.analysisDate, true)}</dd>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <dt className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Completed
          </dt>
          <dd className="mt-1 text-sm text-zinc-300">{formatDate(analysis.completedAt)}</dd>
        </div>
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <dt className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Record created
          </dt>
          <dd className="mt-1 text-sm text-zinc-300">{formatDate(analysis.createdAt)}</dd>
        </div>
      </dl>

      {analysis.resultSummary && (
        <section className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
          <h3 className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Result summary
          </h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-300">
            {analysis.resultSummary}
          </p>
        </section>
      )}

      {resultEntries.length > 0 && (
        <section className="mt-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
          <h3 className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Results
          </h3>
          <dl className="mt-3 grid gap-2 sm:grid-cols-2">
            {resultEntries.map(([key, value]) => (
              <div key={key} className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-900/70 px-3 py-2">
                <dt className="text-xs text-zinc-500">{formatResultLabel(key)}</dt>
                  <dd className="mt-1 break-words text-sm text-zinc-200">
                    {shouldPreserveResultFormatting(value) ? (
                      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-zinc-950/80 p-3 font-mono text-xs leading-5 text-zinc-300">
                        {formatResultValue(value)}
                      </pre>
                    ) : (
                      formatResultValue(value)
                    )}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {!analysis.resultSummary && resultEntries.length === 0 && (
        <p className="mt-4 rounded-xl border border-dashed border-zinc-800 px-4 py-3 text-sm text-zinc-500">
          No result summary or measurements have been saved for this analysis yet.
        </p>
      )}
    </article>
  );
}

export default function LaboratoryAnalysisPage() {
  const params = useParams<{ id: string }>();
  const rawMaterialId = params.id;

  const [material, setMaterial] = useState<RawMaterial | null>(null);
  const [analyses, setAnalyses] = useState<LabAnalysis[]>([]);
  const [analysisSummary, setAnalysisSummary] = useState<AnalysisSummary | null>(null);
  const [analysisTotal, setAnalysisTotal] = useState(0);
  const [analysisPage, setAnalysisPage] = useState(1);
  const [analysisHasNextPage, setAnalysisHasNextPage] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [materialLoading, setMaterialLoading] = useState(true);
  const [analysesLoading, setAnalysesLoading] = useState(true);
  const [materialError, setMaterialError] = useState("");
  const [analysesError, setAnalysesError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | AnalysisStatus>("ALL");
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const exportControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function loadMaterial() {
      setMaterialLoading(true);
      setMaterialError("");
      try {
        const result = await getRawMaterial(rawMaterialId, controller.signal);
        if (!cancelled) setMaterial(result);
      } catch (error) {
        if (cancelled) return;
        setMaterial(null);
        setMaterialError(
          error instanceof Error ? error.message : "Raw material could not be loaded.",
        );
      } finally {
        if (!cancelled) setMaterialLoading(false);
      }
    }

    if (rawMaterialId) {
      void loadMaterial();
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [rawMaterialId, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;
    exportControllerRef.current?.abort();
    exportControllerRef.current = null;
    const timeout = window.setTimeout(() => {
      setAnalysesLoading(true);
      setLoadingMore(false);
      setExporting(false);
      setAnalysesError("");
      setLoadMoreError("");
      setExportError("");
      void getAnalysesPage(rawMaterialId, 1, ANALYSIS_PAGE_SIZE, {
        search,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        signal: controller.signal,
      })
        .then((result) => {
          if (cancelled) return;
          setAnalyses(result.data);
          setAnalysisSummary(result.summary);
          setAnalysisTotal(result.meta.total);
          setAnalysisPage(result.meta.page);
          setAnalysisHasNextPage(result.meta.hasNextPage);
        })
        .catch((error: unknown) => {
          if (cancelled || controller.signal.aborted) return;
          setAnalyses([]);
          setAnalysisSummary(null);
          setAnalysisTotal(0);
          setAnalysisPage(1);
          setAnalysisHasNextPage(false);
          setAnalysesError(
            error instanceof Error ? error.message : "Laboratory analyses could not be loaded.",
          );
        })
        .finally(() => {
          if (!cancelled) setAnalysesLoading(false);
        });
    }, search ? 250 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      controller.abort();
      loadMoreControllerRef.current?.abort();
      exportControllerRef.current?.abort();
    };
  }, [rawMaterialId, reloadKey, search, statusFilter]);

  const analysisMetrics = [
    { label: "Total records", value: analysisSummary?.total ?? 0, tone: "text-zinc-100" },
    { label: "Waiting", value: analysisSummary?.waiting ?? 0, tone: "text-yellow-300" },
    { label: "In progress", value: analysisSummary?.inProgress ?? 0, tone: "text-sky-300" },
    { label: "Completed", value: analysisSummary?.completed ?? 0, tone: "text-emerald-300" },
  ].map((item) => ({
    ...item,
    value: analysesError ? "Unavailable" : item.value,
    tone: analysesError ? "text-zinc-500" : item.tone,
  }));
  const isLoading = materialLoading || (analysesLoading && !analysisSummary);
  const visibleAnalyses = analyses;
  const hasFilters = Boolean(search.trim() || statusFilter !== "ALL");

  async function loadMoreAnalyses() {
    if (!analysisHasNextPage || loadingMore || !rawMaterialId) return;

    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    setLoadingMore(true);
    setLoadMoreError("");
    try {
      const result = await getAnalysesPage(rawMaterialId, analysisPage + 1, ANALYSIS_PAGE_SIZE, {
        search,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;

      const summaryUnchanged =
        analysisSummary !== null &&
        result.summary.total === analysisSummary.total &&
        result.summary.waiting === analysisSummary.waiting &&
        result.summary.inProgress === analysisSummary.inProgress &&
        result.summary.completed === analysisSummary.completed;
      const existingIds = new Set(analyses.map((analysis) => analysis.id));
      if (
        result.meta.total !== analysisTotal ||
        !summaryUnchanged ||
        result.data.some((analysis) => existingIds.has(analysis.id))
      ) {
        setReloadKey((value) => value + 1);
        return;
      }

      setAnalyses((current) => [...current, ...result.data]);
      setAnalysisPage(result.meta.page);
      setAnalysisHasNextPage(result.meta.hasNextPage);
    } catch (error) {
      if (controller.signal.aborted) return;
      setLoadMoreError(
        error instanceof Error ? error.message : "More analyses could not be loaded.",
      );
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        setLoadingMore(false);
      }
    }
  }

  async function exportAnalyses() {
    if (!material || analysisTotal === 0 || exporting) return;

    const controller = new AbortController();
    exportControllerRef.current = controller;
    setExporting(true);
    setExportError("");

    try {
      const filters = {
        search,
        status: statusFilter === "ALL" ? undefined : statusFilter,
        signal: controller.signal,
      };
      const firstPage = await getAnalysesPage(
        rawMaterialId,
        1,
        ANALYSIS_PAGE_SIZE,
        filters,
      );
      const allAnalyses = await collectAllPages(firstPage, async (page, signal) => {
        const result = await getAnalysesPage(
          rawMaterialId,
          page,
          ANALYSIS_PAGE_SIZE,
          { ...filters, signal: signal ?? controller.signal },
        );
        if (
          result.summary.total !== firstPage.summary.total ||
          result.summary.waiting !== firstPage.summary.waiting ||
          result.summary.inProgress !== firstPage.summary.inProgress ||
          result.summary.completed !== firstPage.summary.completed
        ) {
          throw new Error("Analysis counts changed during export. Start again.");
        }
        return result;
      }, undefined, controller.signal);
      if (controller.signal.aborted) return;

      const rows = [
        [
          "Analysis No",
          "Laboratory",
          "Analyst",
          "Status",
          "Analysis Date",
          "Completed At",
          "Result Summary",
          "Results JSON",
        ],
        ...allAnalyses.map((analysis) => [
          analysis.analysisNo,
          analysis.laboratory,
          analysis.analyst,
          STATUS_LABELS[analysis.status],
          analysis.analysisDate,
          analysis.completedAt,
          analysis.resultSummary,
          analysis.results ? JSON.stringify(analysis.results) : "",
        ]),
      ];
      const safeLotNo = material.lotNo
        .normalize("NFC")
        .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "_")
        .replace(/[. ]+$/g, "")
        .trim()
        .slice(0, 100) || material.id;
      const csv = rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
      downloadCsvFile(`laboratory-analyses-${safeLotNo}.csv`, csv);
    } catch (error) {
      if (controller.signal.aborted) return;
      setExportError(
        error instanceof Error ? error.message : "Analyses could not be exported.",
      );
    } finally {
      if (exportControllerRef.current === controller) {
        exportControllerRef.current = null;
        setExporting(false);
      }
    }
  }

  if (isLoading) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-[1400px] items-center justify-center text-sm text-zinc-500">
        Loading laboratory analyses…
      </div>
    );
  }

  if (materialError || !material) {
    return (
      <div className="mx-auto flex min-h-[65vh] max-w-[1400px] items-center justify-center px-4 text-white">
        <section className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-900/80 p-7 text-center">
          <h1 className="text-lg font-semibold">Analysis workspace unavailable</h1>
          <p className="mt-2 break-words text-sm text-zinc-500">
            {materialError || "The requested raw material could not be found."}
          </p>
          <button
            type="button"
            onClick={() => setReloadKey((value) => value + 1)}
            className="mt-5 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Try again
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1400px] text-white">
      <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-2 text-sm">
        <Link href="/raw-materials" className="text-zinc-500 transition hover:text-zinc-300">
          Raw materials
        </Link>
        <span className="text-zinc-700">/</span>
        <Link
          href={`/raw-materials/${material.id}`}
          className="text-zinc-500 transition hover:text-zinc-300"
        >
          {material.name}
        </Link>
        <span className="text-zinc-700">/</span>
        <span aria-current="page" className="text-zinc-300">Laboratory analysis</span>
      </nav>

      <header className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl sm:p-8">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <span className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-mono text-xs text-amber-300">
              {material.lotNo}
            </span>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">
              Laboratory analysis
            </h1>
            <p className="mt-2 text-sm text-zinc-500">
              {material.name} · {material.supplier}
            </p>
          </div>
          <Link
            href={`/raw-materials/${material.id}#laboratory-analysis`}
            className="w-fit rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            Manage analyses
          </Link>
        </div>

        <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {analysisMetrics.map((item) => (
            <div key={item.label} className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">{item.label}</p>
              <p className={`mt-2 text-2xl font-semibold ${item.tone}`}>{item.value}</p>
            </div>
          ))}
        </div>
      </header>

      <section aria-labelledby="analysis-records-title" className="mt-6">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="analysis-records-title" className="text-lg font-semibold">Analysis records</h2>
            <p className="mt-1 text-sm text-zinc-500">
              Laboratory status, dates, summaries, and saved measurements for this lot.
            </p>
          </div>
          {analysisSummary && !analysesError && (
            <span className="text-xs text-zinc-500">
              Showing {visibleAnalyses.length} of {analysisTotal} matching records
              {analysesLoading ? " · Updating…" : ""}
            </span>
          )}
        </div>

        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
          <label className="min-w-0 flex-1">
            <span className="sr-only">Search analyses</span>
            <input
              type="search"
              value={search}
              maxLength={100}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search number, laboratory, analyst, summary, or measurements…"
              autoComplete="off"
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-600 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/10"
            />
          </label>
          <label className="flex items-center gap-2 text-sm text-zinc-500">
            <span>Status</span>
            <select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as "ALL" | AnalysisStatus)
              }
              aria-label="Filter by analysis status"
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none focus:border-amber-500"
            >
              <option value="ALL">All statuses</option>
              {Object.entries(STATUS_LABELS).map(([status, label]) => (
                <option key={status} value={status}>{label}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => void exportAnalyses()}
            disabled={analysisTotal === 0 || Boolean(analysesError) || exporting || analysesLoading}
            className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {exporting ? "Preparing CSV…" : `Export ${analysisTotal} CSV`}
          </button>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setStatusFilter("ALL");
            }}
            disabled={!hasFilters}
            className="rounded-xl border border-zinc-800 px-4 py-2.5 text-sm text-zinc-300 transition hover:border-zinc-600 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Clear filters
          </button>
        </div>

        {exportError && (
          <p role="alert" className="mb-4 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-300">
            {exportError}
          </p>
        )}

        {analysesError ? (
          <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-5">
            <p role="alert" className="text-sm text-red-300">{analysesError}</p>
            <button
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
              className="mt-4 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Retry
            </button>
          </div>
        ) : analysisTotal === 0 && !hasFilters ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-10 text-center">
            <div aria-hidden="true" className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-zinc-900 text-xl text-amber-300">
              🧪
            </div>
            <h3 className="mt-4 text-base font-semibold text-zinc-200">No analyses recorded</h3>
            <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-zinc-500">
              Add a laboratory record from the raw material detail page to keep measurements and review status together.
            </p>
            <Link
              href={`/raw-materials/${material.id}#laboratory-analysis`}
              className="mt-5 inline-flex rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-amber-400 hover:text-amber-300"
            >
              Open raw material details
            </Link>
          </div>
        ) : analysisTotal === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 p-10 text-center">
            <h3 className="text-base font-semibold text-zinc-200">No matching analyses</h3>
            <p className="mt-2 text-sm text-zinc-500">
              Change the search term or status filter to see other records.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("ALL");
              }}
              className="mt-5 rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-amber-400 hover:text-amber-300"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {visibleAnalyses.map((analysis) => (
              <AnalysisCard key={analysis.id} analysis={analysis} />
            ))}
          </div>
        )}

        {!analysesError && analysisHasNextPage && (
          <div className="mt-6 flex flex-col items-center gap-3">
            {loadMoreError && (
              <p role="alert" className="text-sm text-red-300">{loadMoreError}</p>
            )}
            <button
              type="button"
              onClick={() => void loadMoreAnalyses()}
              disabled={loadingMore || analysesLoading}
              className="rounded-xl border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 disabled:cursor-wait disabled:opacity-60"
            >
              {loadingMore
                ? "Loading…"
                : `Load more analyses (${Math.max(analysisTotal - analyses.length, 0)} remaining)`}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
