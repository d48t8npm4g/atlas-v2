"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";

import {
  getRawMaterial,
  getRawMaterialTraceability,
} from "../services/rawMaterialService";
import {
  CoaDocument,
  createCoa,
  deleteCoa,
  getCoas,
  uploadCoaFile,
  updateCoa,
  updateCoaStatus,
} from "../services/coaService";
import {
  AnalysisStatus,
  CreateAnalysisData,
  LabAnalysis,
  createAnalysis,
  deleteAnalysis,
  getAnalysesPage,
  updateAnalysis,
  updateAnalysisStatus,
} from "../services/analysisService";
import { RawMaterial, RawMaterialProductionUsage } from "../types";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { API_BASE_URL } from "@/lib/api";
import { subtractQuantities } from "@/lib/decimal-quantity.mjs";

const MAX_COA_FILE_SIZE = 10 * 1024 * 1024;
const MAX_ANALYSIS_RESULTS_SIZE = 64 * 1024;
const MAX_ANALYSIS_RESULTS_DEPTH = 32;
const MAX_ANALYSIS_RESULTS_VALUES = 10_000;
const ALLOWED_COA_FILE_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
]);

function validateCoaFile(file: File) {
  if (file.size > MAX_COA_FILE_SIZE) {
    return "The selected file exceeds the 10 MB limit.";
  }
  const extension = file.name.split(".").pop()?.toLowerCase();
  const hasSupportedExtension = ["pdf", "png", "jpg", "jpeg"].includes(
    extension ?? "",
  );
  const hasGenericMime = !file.type || file.type === "application/octet-stream";
  if (
    hasGenericMime
      ? !hasSupportedExtension
      : !ALLOWED_COA_FILE_TYPES.has(file.type)
  ) {
    return "Choose a PDF, PNG, or JPEG file.";
  }
  return "";
}

function formatByteSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function formatFileSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function coaVariant(status: string) {
  switch (status) {
    case "APPROVED":
      return "border-green-500/20 bg-green-500/10 text-green-400";

    case "PENDING":
      return "border-yellow-500/20 bg-yellow-500/10 text-yellow-400";

    case "REJECTED":
      return "border-red-500/20 bg-red-500/10 text-red-400";

    default:
      return "border-zinc-700 bg-zinc-800 text-zinc-400";
  }
}

function analysisVariant(status: string) {
  switch (status) {
    case "COMPLETED":
      return "border-green-500/20 bg-green-500/10 text-green-400";

    case "IN_PROGRESS":
      return "border-sky-500/20 bg-sky-500/10 text-sky-400";

    case "WAITING":
      return "border-yellow-500/20 bg-yellow-500/10 text-yellow-400";

    default:
      return "border-zinc-700 bg-zinc-800 text-zinc-400";
  }
}

function formatStatus(status: string) {
  return status.replace(/_/g, " ");
}

function coaExpiryNotice(expiryDate: string | null) {
  if (!expiryDate) return null;

  const [year, month, day] = expiryDate.slice(0, 10).split("-").map(Number);
  const expiryDay = Date.UTC(year, month - 1, day);
  const now = new Date();
  const todayDay = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const daysRemaining = Math.round((expiryDay - todayDay) / 86_400_000);

  if (daysRemaining < 0) {
    const daysExpired = Math.abs(daysRemaining);
    return {
      label: `Expired ${daysExpired} day${daysExpired === 1 ? "" : "s"} ago`,
      className: "border-red-500/30 bg-red-500/10 text-red-300",
    };
  }

  if (daysRemaining === 0) {
    return {
      label: "Expires today",
      className: "border-red-500/30 bg-red-500/10 text-red-300",
    };
  }

  if (daysRemaining <= 30) {
    return {
      label: `Expires in ${daysRemaining} day${daysRemaining === 1 ? "" : "s"}`,
      className: "border-amber-500/30 bg-amber-500/10 text-amber-300",
    };
  }

  return null;
}

function formatDate(date: string | null, dateOnly = false) {
  if (!date) {
    return "—";
  }

  return new Date(date).toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    ...(dateOnly ? { timeZone: "UTC" } : {}),
  });
}

function safeExternalFileUrl(fileUrl: string | null): string | null {
  if (!fileUrl) return null;

  try {
    const url = new URL(fileUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    ) {
      return null;
    }

    return url.toString();
  } catch {
    return null;
  }
}

function stockStatus(remaining: number) {
  if (remaining <= 20) {
    return {
      label: "Low Stock",
      color: "text-red-400",
      bar: "bg-red-500",
    };
  }

  if (remaining <= 50) {
    return {
      label: "Medium",
      color: "text-yellow-400",
      bar: "bg-yellow-500",
    };
  }

  return {
    label: "Available",
    color: "text-green-400",
    bar: "bg-green-500",
  };
}

function DetailItem({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string | number;
  mono?: boolean;
}) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
      <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
        {label}
      </p>

      <p
        className={`mt-2 text-sm font-medium text-zinc-200 ${
          mono ? "font-mono" : ""
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function CoaCard({
  coa,
  actionLoading,
  actionsDisabled,
  fileUploading,
  onStatusChange,
  onEdit,
  onDelete,
  canWrite,
  canApprove,
  isAdmin,
  rawMaterialId,
  onUploadFile,
}: {
  coa: CoaDocument;
  actionLoading: boolean;
  actionsDisabled: boolean;
  fileUploading: boolean;
  onStatusChange: (status: "PENDING" | "APPROVED" | "REJECTED") => void;
  onEdit: () => void;
  onDelete: () => void;
  canWrite: boolean;
  canApprove: boolean;
  isAdmin: boolean;
  rawMaterialId: string;
  onUploadFile: (file: File) => void;
}) {
  const expiryNotice = coaExpiryNotice(coa.expiryDate);
  const documentHref = coa.fileUrl?.startsWith("local:")
    ? `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa/${coa.id}/file`
    : safeExternalFileUrl(coa.fileUrl);

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
            Document
          </p>

          <h3 className="mt-2 text-sm font-semibold text-zinc-100">
            {coa.documentName}
          </h3>

          <p className="mt-1 font-mono text-xs text-zinc-500">
            {coa.documentNo}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`w-fit rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase ${coaVariant(
              coa.status,
            )}`}
          >
            {formatStatus(coa.status)}
          </span>

          {canWrite && (
            <button
              type="button"
              disabled={actionsDisabled}
              onClick={onEdit}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-amber-500 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Edit details
            </button>
          )}

          {canApprove && (
            <select
              value={coa.status}
              aria-label={`COA status for ${coa.documentNo || coa.documentName}`}
              disabled={actionsDisabled}
              onChange={(event) =>
                onStatusChange(
                  event.target.value as "PENDING" | "APPROVED" | "REJECTED",
                )
              }
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="PENDING">Pending</option>
              <option value="APPROVED">Approved</option>
              <option value="REJECTED">Rejected</option>
            </select>
          )}

          {isAdmin && (
            <button
              type="button"
              disabled={actionsDisabled}
              onClick={onDelete}
              aria-label={`Delete COA document ${coa.documentName}`}
              className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {actionLoading ? "Working..." : "Delete"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Issue Date
          </p>

          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(coa.issueDate, true)}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Expiry Date
          </p>

          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(coa.expiryDate, true)}
          </p>
        </div>
      </div>

      {expiryNotice && (
        <p
          role="status"
          className={`mt-4 rounded-lg border px-3 py-2 text-xs font-medium ${expiryNotice.className}`}
        >
          {expiryNotice.label}
        </p>
      )}

      <div className="mt-4 flex items-center justify-between border-t border-zinc-800 pt-4">
        <div>
          <p className="text-[10px] uppercase tracking-wider text-zinc-600">
            Created
          </p>

          <p className="mt-1 text-xs text-zinc-500">
            {formatDate(coa.createdAt)}
          </p>
        </div>

        {documentHref ? (
          <a
            href={documentHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Download COA document ${coa.documentName}`}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
          >
            Download Document
          </a>
        ) : (
          <span className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-zinc-600">
            {coa.fileUrl ? "Invalid File Link" : "No File"}
          </span>
        )}
        {canWrite && (
          <label className="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-amber-500 hover:text-amber-300 focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-amber-400">
            <span aria-live="polite" aria-atomic="true">
              {fileUploading
                ? "Uploading…"
                : actionLoading
                  ? "Working…"
                  : coa.fileUrl
                    ? "Replace File"
                    : "Upload File"}
            </span>
            <input
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              className="sr-only"
              disabled={actionsDisabled}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                if (file) onUploadFile(file);
                event.currentTarget.value = "";
              }}
              type="file"
            />
          </label>
        )}
      </div>
    </div>
  );
}

function AnalysisCard({
  analysis,
  actionLoading,
  actionsDisabled,
  onStatusChange,
  onEdit,
  onDelete,
  canWrite,
  isAdmin,
}: {
  analysis: LabAnalysis;
  actionLoading: boolean;
  actionsDisabled: boolean;
  onStatusChange: (status: AnalysisStatus) => void;
  onEdit: () => void;
  onDelete: () => void;
  canWrite: boolean;
  isAdmin: boolean;
}) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
            Analysis
          </p>

          <h3 className="mt-2 text-sm font-semibold text-zinc-100">
            {analysis.analysisNo || "Laboratory Analysis"}
          </h3>

          <p className="mt-1 text-xs text-zinc-500">
            {analysis.laboratory || "Laboratory not specified"}
            {analysis.analyst ? ` • ${analysis.analyst}` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`w-fit rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase ${analysisVariant(
              analysis.status,
            )}`}
          >
            {formatStatus(analysis.status)}
          </span>

          {canWrite && (
            <select
              value={analysis.status}
              aria-label={`Analysis status for ${analysis.analysisNo || "laboratory analysis"}`}
              disabled={actionsDisabled}
              onChange={(event) =>
                onStatusChange(event.target.value as AnalysisStatus)
              }
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <option value="WAITING">Waiting</option>
              <option value="IN_PROGRESS">In Progress</option>
              <option value="COMPLETED">Completed</option>
            </select>
          )}

          {canWrite && (
            <button
              type="button"
              disabled={actionsDisabled}
              onClick={onEdit}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-amber-500 hover:text-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Edit
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              disabled={actionsDisabled}
              onClick={onDelete}
              aria-label={`Delete analysis ${analysis.analysisNo || "laboratory analysis"}`}
              className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {actionLoading ? "Working..." : "Delete"}
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Analysis Date
          </p>
          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(analysis.analysisDate, true)}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Completed
          </p>
          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(analysis.completedAt)}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Created
          </p>
          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(analysis.createdAt)}
          </p>
        </div>
      </div>

      {analysis.resultSummary && (
        <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-900/70 p-4">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Result Summary
          </p>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-zinc-300">
            {analysis.resultSummary}
          </p>
        </div>
      )}

      {analysis.results && Object.keys(analysis.results).length > 0 && (
        <div className="mt-4 rounded-lg border border-zinc-800 bg-zinc-900/70 p-4">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Results
          </p>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {Object.entries(analysis.results).map(([key, value]) => (
              <div
                key={key}
                className="rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2"
              >
                <p className="text-[10px] uppercase tracking-wider text-zinc-600">
                  {key}
                </p>
                <p className="mt-1 text-sm text-zinc-300">
                  {typeof value === "object"
                    ? JSON.stringify(value)
                    : String(value)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function RawMaterialDetailPage() {
  const {
    canManageRawMaterials,
    canManageCoa,
    canManageQuality,
    canApproveQuality,
    isAdmin,
  } = useCurrentUser();
  const params = useParams();
  const router = useRouter();

  const id = params?.id as string;

  const [material, setMaterial] = useState<RawMaterial | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  const [productionUsages, setProductionUsages] = useState<
    RawMaterialProductionUsage[]
  >([]);
  const [traceabilityLoading, setTraceabilityLoading] = useState(true);
  const [traceabilityError, setTraceabilityError] = useState("");
  const [traceabilityPage, setTraceabilityPage] = useState(1);
  const [traceabilityTotal, setTraceabilityTotal] = useState(0);
  const [traceabilityHasNextPage, setTraceabilityHasNextPage] = useState(false);
  const [traceabilityLoadingMore, setTraceabilityLoadingMore] = useState(false);
  const [traceabilityLoadMoreError, setTraceabilityLoadMoreError] =
    useState("");
  const traceabilityMoreControllerRef = useRef<AbortController | null>(null);

  const [coas, setCoas] = useState<CoaDocument[]>([]);
  const [coaLoading, setCoaLoading] = useState(true);
  const [coaError, setCoaError] = useState("");
  const [coaPage, setCoaPage] = useState(1);
  const [coaTotal, setCoaTotal] = useState(0);
  const [coaHasNextPage, setCoaHasNextPage] = useState(false);
  const [coaLoadingMore, setCoaLoadingMore] = useState(false);
  const [coaLoadMoreError, setCoaLoadMoreError] = useState("");
  const coaMoreControllerRef = useRef<AbortController | null>(null);
  const [coaUploadError, setCoaUploadError] = useState("");

  const [showCoaForm, setShowCoaForm] = useState(false);
  const [coaEditingId, setCoaEditingId] = useState<string | null>(null);
  const [coaSubmitting, setCoaSubmitting] = useState(false);
  const coaMutationInFlightRef = useRef(false);
  const [coaActionId, setCoaActionId] = useState<string | null>(null);
  const [coaFileUploadingId, setCoaFileUploadingId] = useState<string | null>(
    null,
  );
  const [coaFormError, setCoaFormError] = useState("");
  const [coaFile, setCoaFile] = useState<File | null>(null);
  const [coaFileError, setCoaFileError] = useState("");

  const [coaForm, setCoaForm] = useState({
    documentName: "",
    documentNo: "",
    issueDate: "",
    expiryDate: "",
    fileUrl: "",
  });

  const [analyses, setAnalyses] = useState<LabAnalysis[]>([]);
  const [analysisTotal, setAnalysisTotal] = useState(0);
  const [analysisLoading, setAnalysisLoading] = useState(true);
  const [analysisError, setAnalysisError] = useState("");
  const [showAnalysisForm, setShowAnalysisForm] = useState(false);
  const [analysisSubmitting, setAnalysisSubmitting] = useState(false);
  const analysisMutationInFlightRef = useRef(false);
  const [analysisActionId, setAnalysisActionId] = useState<string | null>(null);
  const [editingAnalysisId, setEditingAnalysisId] = useState<string | null>(
    null,
  );
  const [analysisFormError, setAnalysisFormError] = useState("");
  const [analysisForm, setAnalysisForm] = useState({
    analysisNo: "",
    laboratory: "",
    analyst: "",
    analysisDate: "",
    resultSummary: "",
    results: "",
  });
  const analysisResultsValidation = useMemo(() => {
    const value = analysisForm.results.trim();
    if (!value) return { type: "empty" } as const;

    try {
      const parsed = JSON.parse(value);
      if (
        parsed === null ||
        Array.isArray(parsed) ||
        typeof parsed !== "object"
      ) {
        return { type: "object-required" } as const;
      }

      const pending: Array<{ value: unknown; depth: number }> = [
        { value: parsed, depth: 0 },
      ];
      let valueCount = 0;
      while (pending.length > 0) {
        const current = pending.pop()!;
        valueCount += 1;

        if (
          current.depth > MAX_ANALYSIS_RESULTS_DEPTH ||
          valueCount > MAX_ANALYSIS_RESULTS_VALUES
        ) {
          return { type: "too-complex" } as const;
        }

        if (
          typeof current.value === "number" &&
          !Number.isFinite(current.value)
        ) {
          return { type: "non-finite-number" } as const;
        }

        if (typeof current.value === "object" && current.value !== null) {
          for (const child of Object.values(current.value)) {
            pending.push({ value: child, depth: current.depth + 1 });
          }
        }
      }

      const serialized = JSON.stringify(parsed);
      const bytes = new TextEncoder().encode(serialized).byteLength;
      if (bytes > MAX_ANALYSIS_RESULTS_SIZE) {
        return { type: "too-large", bytes } as const;
      }

      return {
        type: "valid",
        bytes,
        results: parsed as Record<string, unknown>,
      } as const;
    } catch {
      return { type: "invalid" } as const;
    }
  }, [analysisForm.results]);

  function retryDetailLoad() {
    setDetailReloadKey((current) => current + 1);
  }

  async function loadMoreCoas() {
    if (!coaHasNextPage || coaLoadingMore || coaMoreControllerRef.current) {
      return;
    }

    const controller = new AbortController();
    coaMoreControllerRef.current = controller;
    setCoaLoadingMore(true);
    setCoaLoadMoreError("");

    try {
      const result = await getCoas(id, coaPage + 1, 25, controller.signal);
      if (controller.signal.aborted) return;

      const loadedIds = new Set(coas.map((coa) => coa.id));
      if (
        result.meta.total !== coaTotal ||
        result.data.some((coa) => loadedIds.has(coa.id))
      ) {
        retryDetailLoad();
        return;
      }

      setCoas((current) => [...current, ...result.data]);
      setCoaPage(result.meta.page);
      setCoaTotal(result.meta.total);
      setCoaHasNextPage(result.meta.hasNextPage);
    } catch (error) {
      if (!controller.signal.aborted) {
        setCoaLoadMoreError(
          error instanceof Error
            ? error.message
            : "More COA documents could not be loaded.",
        );
      }
    } finally {
      if (coaMoreControllerRef.current === controller) {
        coaMoreControllerRef.current = null;
      }
      if (!controller.signal.aborted) setCoaLoadingMore(false);
    }
  }

  async function loadMoreProductionUsages() {
    if (
      !traceabilityHasNextPage ||
      traceabilityLoadingMore ||
      traceabilityMoreControllerRef.current
    ) {
      return;
    }

    const controller = new AbortController();
    traceabilityMoreControllerRef.current = controller;
    setTraceabilityLoadingMore(true);
    setTraceabilityLoadMoreError("");

    try {
      const result = await getRawMaterialTraceability(
        id,
        traceabilityPage + 1,
        25,
        controller.signal,
      );
      if (controller.signal.aborted) return;

      setProductionUsages((current) => {
        const existingIds = new Set(current.map((usage) => usage.id));
        return [
          ...current,
          ...result.data.filter((usage) => !existingIds.has(usage.id)),
        ];
      });
      setTraceabilityPage(result.meta.page);
      setTraceabilityTotal(result.meta.total);
      setTraceabilityHasNextPage(result.meta.hasNextPage);
    } catch (error) {
      if (!controller.signal.aborted) {
        setTraceabilityLoadMoreError(
          error instanceof Error
            ? error.message
            : "More production history could not be loaded.",
        );
      }
    } finally {
      if (traceabilityMoreControllerRef.current === controller) {
        traceabilityMoreControllerRef.current = null;
      }
      if (!controller.signal.aborted) setTraceabilityLoadingMore(false);
    }
  }

  useEffect(() => {
    if (!id) return;

    let active = true;
    const detailLoadController = new AbortController();

    async function loadMaterial() {
      setLoading(true);
      setError("");

      try {
        const result = await getRawMaterial(id, detailLoadController.signal);

        if (!active) return;

        setMaterial(result);
      } catch {
        if (!active) return;

        setMaterial(null);

        setError(
          "Raw material could not be loaded. Please check the backend connection.",
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    async function loadAnalyses() {
      setAnalysisLoading(true);
      setAnalysisError("");

      try {
        const result = await getAnalysesPage(id, 1, 25, {
          signal: detailLoadController.signal,
        });

        if (!active) return;

        setAnalyses(result.data);
        setAnalysisTotal(result.meta.total);
      } catch {
        if (!active) return;

        setAnalyses([]);
        setAnalysisTotal(0);
        setAnalysisError("Laboratory analyses could not be loaded.");
      } finally {
        if (active) {
          setAnalysisLoading(false);
        }
      }
    }

    async function loadProductionUsages() {
      setTraceabilityLoading(true);
      setTraceabilityError("");
      setTraceabilityPage(1);
      setTraceabilityTotal(0);
      setTraceabilityHasNextPage(false);
      setTraceabilityLoadingMore(false);
      setTraceabilityLoadMoreError("");

      try {
        const result = await getRawMaterialTraceability(
          id,
          1,
          25,
          detailLoadController.signal,
        );
        if (!active) return;
        setProductionUsages(result.data);
        setTraceabilityPage(result.meta.page);
        setTraceabilityTotal(result.meta.total);
        setTraceabilityHasNextPage(result.meta.hasNextPage);
      } catch (err) {
        if (!active) return;
        setProductionUsages([]);
        setTraceabilityError(
          err instanceof Error
            ? err.message
            : "Production traceability could not be loaded.",
        );
      } finally {
        if (active) setTraceabilityLoading(false);
      }
    }

    async function loadCoas() {
      setCoaLoading(true);
      setCoaError("");
      setCoaPage(1);
      setCoaTotal(0);
      setCoaHasNextPage(false);
      setCoaLoadingMore(false);
      setCoaLoadMoreError("");

      try {
        const result = await getCoas(id, 1, 25, detailLoadController.signal);

        if (!active) return;
        setCoas(result.data);
        setCoaPage(result.meta.page);
        setCoaTotal(result.meta.total);
        setCoaHasNextPage(result.meta.hasNextPage);
      } catch {
        if (!active) return;

        setCoas([]);

        setCoaError("COA documents could not be loaded.");
      } finally {
        if (active) {
          setCoaLoading(false);
        }
      }
    }

    loadMaterial();
    loadCoas();
    loadAnalyses();
    loadProductionUsages();

    return () => {
      active = false;
      detailLoadController.abort();
      coaMoreControllerRef.current?.abort();
      coaMoreControllerRef.current = null;
      traceabilityMoreControllerRef.current?.abort();
      traceabilityMoreControllerRef.current = null;
    };
  }, [id, detailReloadKey]);

  async function handleCreateCoa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (coaMutationInFlightRef.current) return;

    if (coaFileError) {
      setCoaFormError(coaFileError);
      return;
    }

    if (
      !coaForm.documentName.trim() ||
      (!coaEditingId && !coaForm.documentNo.trim())
    ) {
      setCoaFormError(
        coaEditingId
          ? "Document name is required."
          : "Document name and document number are required.",
      );
      return;
    }

    if (
      coaForm.issueDate &&
      coaForm.expiryDate &&
      coaForm.expiryDate < coaForm.issueDate
    ) {
      setCoaFormError(
        "Expiry date must be the same as or later than the issue date.",
      );
      return;
    }

    try {
      coaMutationInFlightRef.current = true;
      setCoaSubmitting(true);
      setCoaFormError("");

      if (coaEditingId) {
        const updated = await updateCoa(id, coaEditingId, {
          documentName: coaForm.documentName.trim(),
          documentNo: coaForm.documentNo.trim() || null,
          issueDate: coaForm.issueDate || null,
          expiryDate: coaForm.expiryDate || null,
        });
        setCoas((current) =>
          current.map((coa) => (coa.id === updated.id ? updated : coa)),
        );
        setMaterial(await getRawMaterial(id));
      } else {
        const created = await createCoa(id, {
          documentName: coaForm.documentName.trim(),
          documentNo: coaForm.documentNo.trim(),
          issueDate: coaForm.issueDate || null,
          expiryDate: coaForm.expiryDate || null,
          fileUrl: coaForm.fileUrl.trim() || null,
        });

        setCoas((current) => [created, ...current]);
        setCoaTotal((current) => current + 1);

        if (coaFile) {
          setCoaActionId(created.id);
          setCoaFileUploadingId(created.id);
          try {
            const uploaded = await uploadCoaFile(id, created.id, coaFile);
            setCoas((current) =>
              current.map((coa) => (coa.id === uploaded.id ? uploaded : coa)),
            );
            setCoaUploadError("");
          } catch (uploadError) {
            const message =
              uploadError instanceof Error
                ? uploadError.message
                : "Attachment upload failed.";
            setCoaUploadError(
              `COA was saved, but its file was not uploaded: ${message}`,
            );
          } finally {
            setCoaActionId(null);
            setCoaFileUploadingId(null);
          }
        }

        retryDetailLoad();
        setMaterial(await getRawMaterial(id));
      }

      setCoaForm({
        documentName: "",
        documentNo: "",
        issueDate: "",
        expiryDate: "",
        fileUrl: "",
      });
      setCoaFile(null);
      setCoaFileError("");
      setCoaEditingId(null);

      setShowCoaForm(false);
    } catch (err) {
      console.error("Failed to create COA:", err);
      setCoaFormError(
        err instanceof Error
          ? err.message
          : coaEditingId
            ? "COA details could not be updated."
            : "COA could not be created.",
      );
    } finally {
      coaMutationInFlightRef.current = false;
      setCoaSubmitting(false);
    }
  }

  function handleEditCoa(coa: CoaDocument) {
    setCoaForm({
      documentName: coa.documentName,
      documentNo: coa.documentNo ?? "",
      issueDate: coa.issueDate?.slice(0, 10) ?? "",
      expiryDate: coa.expiryDate?.slice(0, 10) ?? "",
      fileUrl: "",
    });
    setCoaFile(null);
    setCoaFileError("");
    setCoaFormError("");
    setCoaEditingId(coa.id);
    setShowCoaForm(true);
  }

  async function handleUploadCoaFile(coaId: string, file: File) {
    if (coaMutationInFlightRef.current) return;

    const validationError = validateCoaFile(file);
    if (validationError) {
      setCoaUploadError(validationError);
      return;
    }

    setCoaActionId(coaId);
    setCoaFileUploadingId(coaId);
    setCoaUploadError("");
    try {
      coaMutationInFlightRef.current = true;
      const updated = await uploadCoaFile(id, coaId, file);
      setCoas((current) =>
        current.map((coa) => (coa.id === updated.id ? updated : coa)),
      );
      setCoaUploadError("");
      try {
        setMaterial(await getRawMaterial(id));
      } catch {
        setCoaUploadError(
          "COA file was uploaded, but material release status could not be refreshed. Reload the page to see the updated status.",
        );
      }
    } catch (uploadError) {
      setCoaUploadError(
        uploadError instanceof Error
          ? uploadError.message
          : "COA file could not be uploaded.",
      );
    } finally {
      setCoaActionId(null);
      setCoaFileUploadingId(null);
      coaMutationInFlightRef.current = false;
    }
  }

  async function handleCoaStatusChange(
    coaId: string,
    status: "PENDING" | "APPROVED" | "REJECTED",
  ) {
    if (coaMutationInFlightRef.current) return;

    try {
      coaMutationInFlightRef.current = true;
      setCoaActionId(coaId);

      const updated = await updateCoaStatus(id, coaId, status);

      setCoas((current) =>
        current.map((coa) => (coa.id === coaId ? updated : coa)),
      );
      setMaterial(await getRawMaterial(id));
    } catch (err) {
      console.error("Failed to update COA status:", err);
      setCoaError(
        err instanceof Error ? err.message : "COA status could not be updated.",
      );
    } finally {
      setCoaActionId(null);
      coaMutationInFlightRef.current = false;
    }
  }

  async function handleDeleteCoa(coaId: string) {
    if (coaMutationInFlightRef.current) return;

    const coa = coas.find((item) => item.id === coaId);
    if (!coa) return;
    const confirmed = window.confirm(
      `Delete COA "${coa.documentName}"${coa.documentNo ? ` (${coa.documentNo})` : ""} from lot ${material?.lotNo ?? ""}? This deletes its Atlas record and any file stored in Atlas.`,
    );

    if (!confirmed) return;

    try {
      coaMutationInFlightRef.current = true;
      setCoaActionId(coaId);

      await deleteCoa(id, coaId);

      setCoas((current) => current.filter((coa) => coa.id !== coaId));
      setCoaTotal((current) => Math.max(current - 1, 0));
      retryDetailLoad();
      setMaterial(await getRawMaterial(id));
    } catch (err) {
      console.error("Failed to delete COA:", err);
      setCoaError(
        err instanceof Error ? err.message : "COA could not be deleted.",
      );
    } finally {
      setCoaActionId(null);
      coaMutationInFlightRef.current = false;
    }
  }

  async function handleSaveAnalysis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (analysisMutationInFlightRef.current) return;

    setAnalysisFormError("");

    let parsedResults: Record<string, unknown> | undefined;

    if (analysisResultsValidation.type === "invalid") {
      setAnalysisFormError(
        'Results must be valid JSON, for example: {"moisture": 5.2, "purity": 98.1}',
      );
      return;
    }
    if (analysisResultsValidation.type === "object-required") {
      setAnalysisFormError(
        "Results must be a JSON object, not an array or scalar value.",
      );
      return;
    }
    if (analysisResultsValidation.type === "too-large") {
      setAnalysisFormError("Analysis results must be 64 KB or smaller.");
      return;
    }
    if (analysisResultsValidation.type === "valid") {
      parsedResults = analysisResultsValidation.results;
    }

    const data: CreateAnalysisData = {
      analysisNo: analysisForm.analysisNo.trim() || undefined,
      laboratory: analysisForm.laboratory.trim() || undefined,
      analyst: analysisForm.analyst.trim() || undefined,
      analysisDate: analysisForm.analysisDate || undefined,
      resultSummary: analysisForm.resultSummary.trim() || undefined,
      results: parsedResults,
    };

    try {
      analysisMutationInFlightRef.current = true;
      setAnalysisSubmitting(true);

      if (editingAnalysisId) {
        const updated = await updateAnalysis(id, editingAnalysisId, {
          analysisNo: data.analysisNo ?? null,
          laboratory: data.laboratory ?? null,
          analyst: data.analyst ?? null,
          analysisDate: data.analysisDate ?? null,
          resultSummary: data.resultSummary ?? null,
          results: parsedResults ?? null,
        });

        setAnalyses((current) =>
          current.map((analysis) =>
            analysis.id === editingAnalysisId ? updated : analysis,
          ),
        );
      } else {
        const created = await createAnalysis(id, data);

        setAnalyses((current) => [created, ...current].slice(0, 25));
        setAnalysisTotal((current) => current + 1);
      }

      setAnalysisForm({
        analysisNo: "",
        laboratory: "",
        analyst: "",
        analysisDate: "",
        resultSummary: "",
        results: "",
      });

      setEditingAnalysisId(null);
      setShowAnalysisForm(false);
    } catch (err) {
      console.error("Failed to save analysis:", err);
      setAnalysisFormError(
        err instanceof Error ? err.message : "Analysis could not be saved.",
      );
    } finally {
      analysisMutationInFlightRef.current = false;
      setAnalysisSubmitting(false);
    }
  }

  function startEditAnalysis(analysis: LabAnalysis) {
    setEditingAnalysisId(analysis.id);
    setShowAnalysisForm(true);
    setAnalysisFormError("");

    setAnalysisForm({
      analysisNo: analysis.analysisNo || "",
      laboratory: analysis.laboratory || "",
      analyst: analysis.analyst || "",
      analysisDate: analysis.analysisDate
        ? analysis.analysisDate.slice(0, 10)
        : "",
      resultSummary: analysis.resultSummary || "",
      results: analysis.results
        ? JSON.stringify(analysis.results, null, 2)
        : "",
    });
  }

  function resetAnalysisForm() {
    setShowAnalysisForm(false);
    setEditingAnalysisId(null);
    setAnalysisFormError("");
    setAnalysisForm({
      analysisNo: "",
      laboratory: "",
      analyst: "",
      analysisDate: "",
      resultSummary: "",
      results: "",
    });
  }

  async function handleAnalysisStatusChange(
    analysisId: string,
    status: AnalysisStatus,
  ) {
    if (analysisMutationInFlightRef.current) return;

    try {
      analysisMutationInFlightRef.current = true;
      setAnalysisActionId(analysisId);

      const updated = await updateAnalysisStatus(id, analysisId, status);

      setAnalyses((current) =>
        current.map((analysis) =>
          analysis.id === analysisId ? updated : analysis,
        ),
      );

      const refreshedMaterial = await getRawMaterial(id);
      setMaterial(refreshedMaterial);
    } catch (err) {
      console.error("Failed to update analysis status:", err);
      setAnalysisError(
        err instanceof Error
          ? err.message
          : "Analysis status could not be updated.",
      );
    } finally {
      setAnalysisActionId(null);
      analysisMutationInFlightRef.current = false;
    }
  }

  async function handleDeleteAnalysis(analysisId: string) {
    if (analysisMutationInFlightRef.current) return;

    const analysis = analyses.find((item) => item.id === analysisId);
    if (!analysis) return;
    const confirmed = window.confirm(
      `Delete analysis ${analysis.analysisNo || "Laboratory Analysis"} from lot ${material?.lotNo ?? ""}? Its saved results and summary will be removed.`,
    );

    if (!confirmed) return;

    try {
      analysisMutationInFlightRef.current = true;
      setAnalysisActionId(analysisId);

      await deleteAnalysis(id, analysisId);

      setAnalyses((current) =>
        current.filter((analysis) => analysis.id !== analysisId),
      );
      setAnalysisTotal((current) => Math.max(current - 1, 0));
      retryDetailLoad();

      const refreshedMaterial = await getRawMaterial(id);
      setMaterial(refreshedMaterial);
    } catch (err) {
      console.error("Failed to delete analysis:", err);
      setAnalysisError(
        err instanceof Error ? err.message : "Analysis could not be deleted.",
      );
    } finally {
      setAnalysisActionId(null);
      analysisMutationInFlightRef.current = false;
    }
  }

  if (loading) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="h-9 w-9 motion-safe:animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />

            <p className="text-sm text-zinc-500">Loading raw material...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !material) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-8 text-center shadow-xl">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-500/10 text-xl text-red-400">
              !
            </div>

            <h1 className="mt-4 text-lg font-semibold text-zinc-100">
              {error ? "Raw material unavailable" : "Raw material not found"}
            </h1>

            <p className="mt-2 text-sm leading-6 text-zinc-500">
              {error || "The requested raw material does not exist."}
            </p>

            <button
              type="button"
              onClick={() => router.push("/raw-materials")}
              className="mt-6 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
            >
              Back to Raw Materials
            </button>
            {error && (
              <button
                type="button"
                onClick={retryDetailLoad}
                aria-label="Retry loading raw material details"
                className="mt-3 rounded-xl border border-zinc-700 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                Try again
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const stock = stockStatus(material.remaining);

  const stockPercentage =
    material.quantity > 0
      ? Math.min(
          Math.max((material.remaining / material.quantity) * 100, 0),
          100,
        )
      : 0;

  return (
    <div className="text-white">
      <div className="mx-auto max-w-[1400px]">
        {/* Breadcrumb */}
        <div className="mb-6 flex items-center gap-2 text-sm">
          <Link
            href="/raw-materials"
            className="text-zinc-500 transition hover:text-zinc-300"
          >
            Raw Materials
          </Link>

          <span className="text-zinc-700">/</span>

          <span className="text-zinc-300">{material.name}</span>
        </div>

        {/* Header */}
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 shadow-xl">
          <div className="flex flex-col gap-6 border-b border-zinc-800 px-6 py-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-medium text-amber-400">
                  {material.lotNo}
                </span>

                <span
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium uppercase ${stock.color} border-zinc-800 bg-zinc-950`}
                >
                  {stock.label}
                </span>
              </div>

              <h1 className="mt-4 text-2xl font-semibold tracking-tight text-white lg:text-3xl">
                {material.name}
              </h1>

              <p className="mt-2 text-sm text-zinc-500">
                Raw material inventory record
              </p>
            </div>

            <div className="flex items-center gap-3">
              <Link
                href="/raw-materials"
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-sm font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-white"
              >
                ← Back
              </Link>

              {canManageRawMaterials && (
                <Link
                  href={`/raw-materials/${material.id}/edit`}
                  className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
                >
                  Edit Material
                </Link>
              )}
            </div>
          </div>

          {/* Main content */}
          <div className="grid gap-6 p-6 lg:grid-cols-[1.5fr_1fr]">
            {/* Material Information */}
            <section>
              <div className="mb-4">
                <h2 className="text-base font-semibold text-zinc-100">
                  Material Information
                </h2>

                <p className="mt-1 text-sm text-zinc-600">
                  Core identification and warehouse information.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <DetailItem label="Material" value={material.name} />

                <DetailItem label="Lot No" value={material.lotNo} mono />

                <DetailItem label="Supplier" value={material.supplier} />

                <DetailItem label="Warehouse" value={material.warehouse} mono />

                <DetailItem label="Unit" value={material.unit} />

                <DetailItem label="Material ID" value={material.id} mono />
              </div>
            </section>

            {/* Quality */}
            <section>
              <div className="mb-4">
                <h2 className="text-base font-semibold text-zinc-100">
                  Quality Status
                </h2>

                <p className="mt-1 text-sm text-zinc-600">
                  Current quality and analysis state.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-zinc-600">
                      COA Status
                    </p>

                    <p className="mt-1 text-sm text-zinc-400">
                      Certificate of Analysis
                    </p>
                  </div>

                  <span
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase ${coaVariant(
                      material.coaStatus,
                    )}`}
                  >
                    {formatStatus(material.coaStatus)}
                  </span>
                </div>

                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                  <div>
                    <p className="text-xs uppercase tracking-wider text-zinc-600">
                      Analysis Status
                    </p>

                    <p className="mt-1 text-sm text-zinc-400">
                      Laboratory analysis
                    </p>
                  </div>

                  <span
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase ${analysisVariant(
                      material.analysisStatus,
                    )}`}
                  >
                    {formatStatus(material.analysisStatus)}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </section>

        {/* COA Documents */}
        <section className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                COA Documents
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Certificates of Analysis linked to this raw material.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {!coaLoading && (
                <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-500">
                  {coaTotal} {coaTotal === 1 ? "Document" : "Documents"}
                </span>
              )}

              {canManageCoa && (
                <button
                  type="button"
                  disabled={coaSubmitting}
                  onClick={() => {
                    const nextOpen = !showCoaForm;
                    setShowCoaForm(nextOpen);
                    setCoaEditingId(null);
                    setCoaFile(null);
                    setCoaFormError("");
                    setCoaFileError("");
                    if (nextOpen) {
                      setCoaForm({
                        documentName: "",
                        documentNo: "",
                        issueDate: "",
                        expiryDate: "",
                        fileUrl: "",
                      });
                    }
                  }}
                  className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
                >
                  {showCoaForm ? "Cancel" : "+ Add COA"}
                </button>
              )}
            </div>
          </div>

          {showCoaForm && canManageCoa && (
            <form
              onSubmit={handleCreateCoa}
              className="mt-6 rounded-xl border border-amber-500/20 bg-amber-500/5 p-5"
            >
              <div className="mb-5">
                <h3 className="text-sm font-semibold text-zinc-100">
                  {coaEditingId
                    ? "Edit Certificate of Analysis"
                    : "Add Certificate of Analysis"}
                </h3>
                <p className="mt-1 text-xs text-zinc-600">
                  {coaEditingId
                    ? "Correct the document details and dates. Changing an issue or expiry date sends the COA back for approval; its attachment is kept."
                    : "Register the COA information for this raw material lot."}
                </p>
              </div>

              {coaFormError && (
                <div
                  role="alert"
                  className="mb-4 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-400"
                >
                  {coaFormError}
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Document Name *
                  </span>
                  <input
                    value={coaForm.documentName}
                    maxLength={200}
                    disabled={coaSubmitting}
                    onChange={(event) =>
                      setCoaForm((current) => ({
                        ...current,
                        documentName: event.target.value,
                      }))
                    }
                    placeholder="e.g. Ham Propolis COA"
                    required
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Document No{coaEditingId ? "" : " *"}
                  </span>
                  <input
                    value={coaForm.documentNo}
                    maxLength={120}
                    disabled={coaSubmitting}
                    onChange={(event) =>
                      setCoaForm((current) => ({
                        ...current,
                        documentNo: event.target.value,
                      }))
                    }
                    placeholder="e.g. COA-2026-001"
                    required={!coaEditingId}
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Issue Date
                  </span>
                  <input
                    type="date"
                    value={coaForm.issueDate}
                    disabled={coaSubmitting}
                    max={coaForm.expiryDate || undefined}
                    aria-describedby="coa-date-range-help"
                    onChange={(event) =>
                      setCoaForm((current) => ({
                        ...current,
                        issueDate: event.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition focus:border-amber-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Expiry Date
                  </span>
                  <input
                    type="date"
                    value={coaForm.expiryDate}
                    disabled={coaSubmitting}
                    min={coaForm.issueDate || undefined}
                    aria-describedby="coa-date-range-help"
                    onChange={(event) =>
                      setCoaForm((current) => ({
                        ...current,
                        expiryDate: event.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition focus:border-amber-500"
                  />
                </label>

                <p
                  id="coa-date-range-help"
                  className="text-[11px] text-zinc-600 md:col-span-2"
                >
                  Expiry date must be the same as or later than the issue date.
                </p>

                {!coaEditingId && (
                  <label className="block md:col-span-2">
                    <span className="mb-2 block text-xs font-medium text-zinc-500">
                      File URL
                    </span>
                    <input
                      type="url"
                      value={coaForm.fileUrl}
                      maxLength={2048}
                      disabled={coaSubmitting}
                      onChange={(event) =>
                        setCoaForm((current) => ({
                          ...current,
                          fileUrl: event.target.value,
                        }))
                      }
                      placeholder="https://..."
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                    />
                  </label>
                )}

                {!coaEditingId && (
                  <label className="block md:col-span-2">
                    <span className="mb-2 block text-xs font-medium text-zinc-500">
                      Upload file (PDF, PNG, or JPEG; max 10 MB)
                    </span>
                    <input
                      accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-300 outline-none transition focus-visible:border-amber-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 file:mr-4 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-2 file:text-xs file:text-zinc-200"
                      disabled={coaSubmitting}
                      onChange={(event) => {
                        const selectedFile =
                          event.currentTarget.files?.[0] ?? null;
                        const validationError = selectedFile
                          ? validateCoaFile(selectedFile)
                          : "";
                        if (validationError) {
                          setCoaFileError(validationError);
                          setCoaFormError(validationError);
                          setCoaFile(null);
                          event.currentTarget.value = "";
                        } else {
                          setCoaFileError("");
                          setCoaFormError("");
                          setCoaFile(selectedFile);
                        }
                      }}
                      type="file"
                    />
                    {coaFile && (
                      <span className="mt-2 block break-all text-xs text-zinc-500">
                        {coaFile.name} · {formatFileSize(coaFile.size)}
                      </span>
                    )}
                  </label>
                )}
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="submit"
                  disabled={coaSubmitting}
                  className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {coaSubmitting
                    ? "Saving..."
                    : coaEditingId
                      ? "Save changes"
                      : "Save COA"}
                </button>
              </div>
            </form>
          )}

          {coaUploadError && (
            <p
              className="mt-5 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
              role="alert"
            >
              {coaUploadError}
            </p>
          )}

          {coaLoading ? (
            <div className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950/60 p-8 text-center">
              <div className="mx-auto h-7 w-7 motion-safe:animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />

              <p className="mt-3 text-sm text-zinc-500">
                Loading COA documents...
              </p>
            </div>
          ) : coaError ? (
            <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/5 p-5">
              <p className="text-sm font-medium text-red-400">{coaError}</p>

              <p className="mt-1 text-xs text-zinc-600">
                The raw material itself was loaded successfully, but the COA
                records could not be retrieved.
              </p>
              <button
                type="button"
                onClick={retryDetailLoad}
                aria-label="Retry loading COA documents"
                className="mt-4 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                Try again
              </button>
            </div>
          ) : coas.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-900 text-zinc-600">
                📄
              </div>

              <h3 className="mt-3 text-sm font-semibold text-zinc-300">
                No COA documents
              </h3>

              <p className="mt-1 text-xs text-zinc-600">
                No Certificate of Analysis has been registered for this raw
                material yet.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {coas.map((coa) => (
                <CoaCard
                  key={coa.id}
                  coa={coa}
                  actionLoading={
                    coaActionId === coa.id || coaFileUploadingId === coa.id
                  }
                  actionsDisabled={
                    coaSubmitting ||
                    coaActionId !== null ||
                    coaFileUploadingId !== null
                  }
                  fileUploading={coaFileUploadingId === coa.id}
                  canWrite={canManageCoa}
                  canApprove={canApproveQuality}
                  isAdmin={isAdmin}
                  rawMaterialId={id}
                  onEdit={() => handleEditCoa(coa)}
                  onUploadFile={(file) => handleUploadCoaFile(coa.id, file)}
                  onStatusChange={(status) =>
                    handleCoaStatusChange(coa.id, status)
                  }
                  onDelete={() => handleDeleteCoa(coa.id)}
                />
              ))}
              {coaLoadMoreError && (
                <p role="alert" className="text-xs text-red-400">
                  {coaLoadMoreError}
                </p>
              )}
              {coaHasNextPage && (
                <button
                  type="button"
                  onClick={loadMoreCoas}
                  disabled={coaLoadingMore}
                  aria-busy={coaLoadingMore}
                  className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-wait disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  {coaLoadingMore
                    ? "Loading more COA documents…"
                    : coaLoadMoreError
                      ? "Retry loading more"
                      : `Load more COA documents (${Math.max(coaTotal - coas.length, 0)} remaining)`}
                </button>
              )}
            </div>
          )}
        </section>

        {/* Stock Overview */}
        <section className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Stock Overview
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Current inventory level for this lot.
              </p>
            </div>

            <div className="text-left lg:text-right">
              <p className={`text-3xl font-semibold ${stock.color}`}>
                {material.remaining}{" "}
                <span className="text-lg text-zinc-500">{material.unit}</span>
              </p>

              <p className="mt-1 text-xs uppercase tracking-wider text-zinc-600">
                Remaining
              </p>
            </div>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-zinc-500">Stock level</span>

              <span className={stock.color}>{stockPercentage.toFixed(0)}%</span>
            </div>

            <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
              <div
                className={`h-full rounded-full transition-all ${stock.bar}`}
                style={{
                  width: `${stockPercentage}%`,
                }}
              />
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                <p className="text-xs uppercase tracking-wider text-zinc-600">
                  Original Quantity
                </p>

                <p className="mt-2 text-lg font-semibold text-zinc-200">
                  {material.quantity} {material.unit}
                </p>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                <p className="text-xs uppercase tracking-wider text-zinc-600">
                  Used Quantity
                </p>

                <p className="mt-2 text-lg font-semibold text-zinc-200">
                  {Math.max(
                    subtractQuantities(material.quantity, material.remaining),
                    0,
                  )}{" "}
                  {material.unit}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Laboratory Analysis */}
        <section
          id="laboratory-analysis"
          className="mt-6 scroll-mt-24 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Laboratory Analysis
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Analysis results and quality measurements for this raw material
                lot.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/raw-materials/${material.id}/analysis`}
                className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm font-medium text-zinc-300 transition hover:border-amber-500 hover:text-amber-300"
              >
                Analysis overview
              </Link>
              {!analysisLoading && (
                <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-500">
                  {analysisTotal}{" "}
                  {analysisTotal === 1 ? "Analysis" : "Analyses"}
                </span>
              )}

              {canManageQuality && (
                <button
                  type="button"
                  disabled={analysisSubmitting}
                  onClick={() => {
                    if (showAnalysisForm) {
                      resetAnalysisForm();
                    } else {
                      setEditingAnalysisId(null);
                      setAnalysisFormError("");
                      setShowAnalysisForm(true);
                    }
                  }}
                  className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
                >
                  {showAnalysisForm ? "Cancel" : "+ Add Analysis"}
                </button>
              )}
            </div>
          </div>

          {showAnalysisForm && canManageQuality && (
            <form
              onSubmit={handleSaveAnalysis}
              className="mt-6 rounded-xl border border-amber-500/20 bg-amber-500/5 p-5"
            >
              <div className="mb-5">
                <h3 className="text-sm font-semibold text-zinc-100">
                  {editingAnalysisId
                    ? "Edit Laboratory Analysis"
                    : "Add Laboratory Analysis"}
                </h3>

                <p className="mt-1 text-xs text-zinc-600">
                  Register laboratory information and analysis results for this
                  lot.
                </p>
                {editingAnalysisId && (
                  <p className="mt-1 text-xs text-zinc-500">
                    Clear an optional field and save to remove its current
                    value.
                  </p>
                )}
              </div>

              {analysisFormError && canManageQuality && (
                <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-400">
                  {analysisFormError}
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2">
                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Analysis No
                  </span>
                  <input
                    value={analysisForm.analysisNo}
                    maxLength={120}
                    disabled={analysisSubmitting}
                    onChange={(event) =>
                      setAnalysisForm((current) => ({
                        ...current,
                        analysisNo: event.target.value,
                      }))
                    }
                    placeholder="e.g. LAB-2026-001"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Laboratory
                  </span>
                  <input
                    value={analysisForm.laboratory}
                    maxLength={160}
                    disabled={analysisSubmitting}
                    onChange={(event) =>
                      setAnalysisForm((current) => ({
                        ...current,
                        laboratory: event.target.value,
                      }))
                    }
                    placeholder="e.g. Atlas Quality Laboratory"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Analyst
                  </span>
                  <input
                    value={analysisForm.analyst}
                    maxLength={120}
                    disabled={analysisSubmitting}
                    onChange={(event) =>
                      setAnalysisForm((current) => ({
                        ...current,
                        analyst: event.target.value,
                      }))
                    }
                    placeholder="e.g. Quality Analyst"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Analysis Date
                  </span>
                  <input
                    type="date"
                    value={analysisForm.analysisDate}
                    disabled={analysisSubmitting}
                    onChange={(event) =>
                      setAnalysisForm((current) => ({
                        ...current,
                        analysisDate: event.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition focus:border-amber-500"
                  />
                </label>

                <label className="block md:col-span-2">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Result Summary
                  </span>
                  <textarea
                    value={analysisForm.resultSummary}
                    maxLength={5000}
                    disabled={analysisSubmitting}
                    aria-describedby="analysis-summary-limit"
                    onChange={(event) =>
                      setAnalysisForm((current) => ({
                        ...current,
                        resultSummary: event.target.value,
                      }))
                    }
                    rows={3}
                    placeholder="e.g. Raw propolis meets incoming quality specifications."
                    className="w-full resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                  <span
                    id="analysis-summary-limit"
                    className="mt-1 block text-[11px] text-zinc-600"
                  >
                    Maximum 5,000 characters.
                  </span>
                </label>

                <label className="block md:col-span-2">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Results (JSON)
                  </span>
                  <textarea
                    value={analysisForm.results}
                    disabled={analysisSubmitting}
                    aria-describedby="analysis-results-feedback"
                    onChange={(event) =>
                      setAnalysisForm((current) => ({
                        ...current,
                        results: event.target.value,
                      }))
                    }
                    rows={6}
                    spellCheck={false}
                    placeholder={'{"moisture": 5.2, "purity": 98.1}'}
                    className="w-full resize-y rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 font-mono text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                  <p
                    id="analysis-results-feedback"
                    className={`mt-1 text-[11px] ${
                      analysisResultsValidation.type === "invalid" ||
                      analysisResultsValidation.type === "object-required" ||
                      analysisResultsValidation.type === "too-large" ||
                      analysisResultsValidation.type === "too-complex" ||
                      analysisResultsValidation.type === "non-finite-number"
                        ? "text-red-300"
                        : "text-zinc-600"
                    }`}
                  >
                    {analysisResultsValidation.type === "empty"
                      ? editingAnalysisId
                        ? "Optional JSON object, up to 64 KB. Leave blank to remove saved measurements."
                        : "Optional JSON object, up to 64 KB."
                      : analysisResultsValidation.type === "invalid"
                        ? "JSON syntax is invalid. Check commas, quotes, and braces."
                        : analysisResultsValidation.type === "object-required"
                          ? 'Enter a JSON object, for example: {"moisture": 5.2}. Arrays and scalar values are not accepted.'
                          : analysisResultsValidation.type === "too-large"
                            ? `Current result is ${formatByteSize(analysisResultsValidation.bytes)}; maximum is 64 KB.`
                            : analysisResultsValidation.type === "too-complex"
                              ? "Use no more than 32 nested levels and 10,000 values."
                              : analysisResultsValidation.type ===
                                  "non-finite-number"
                                ? "Results cannot contain numbers outside the finite numeric range."
                                : `${formatByteSize(analysisResultsValidation.bytes)} / 64 KB.`}
                  </p>
                </label>
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="submit"
                  disabled={analysisSubmitting}
                  className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {analysisSubmitting
                    ? "Saving..."
                    : editingAnalysisId
                      ? "Update Analysis"
                      : "Save Analysis"}
                </button>
              </div>
            </form>
          )}

          {analysisLoading ? (
            <div className="mt-6 rounded-xl border border-zinc-800 bg-zinc-950/60 p-8 text-center">
              <div className="mx-auto h-7 w-7 motion-safe:animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />
              <p className="mt-3 text-sm text-zinc-500">
                Loading laboratory analyses...
              </p>
            </div>
          ) : analysisError ? (
            <div className="mt-6 rounded-xl border border-red-500/20 bg-red-500/5 p-5">
              <p className="text-sm font-medium text-red-400">
                {analysisError}
              </p>
              <button
                type="button"
                onClick={retryDetailLoad}
                aria-label="Retry loading laboratory analyses"
                className="mt-4 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                Try again
              </button>
            </div>
          ) : analyses.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-zinc-800 bg-zinc-950/40 p-8 text-center">
              <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-900 text-zinc-600">
                🧪
              </div>

              <h3 className="mt-3 text-sm font-semibold text-zinc-300">
                No laboratory analyses
              </h3>

              <p className="mt-1 text-xs text-zinc-600">
                No laboratory analysis has been registered for this raw material
                yet.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {analyses.map((analysis) => (
                <AnalysisCard
                  key={analysis.id}
                  analysis={analysis}
                  actionLoading={analysisActionId === analysis.id}
                  actionsDisabled={
                    analysisSubmitting || analysisActionId !== null
                  }
                  canWrite={canManageQuality}
                  isAdmin={isAdmin}
                  onStatusChange={(status) =>
                    handleAnalysisStatusChange(analysis.id, status)
                  }
                  onEdit={() => startEditAnalysis(analysis)}
                  onDelete={() => handleDeleteAnalysis(analysis.id)}
                />
              ))}
              {analysisTotal > analyses.length && (
                <p className="text-center text-xs text-zinc-500">
                  Showing the latest {analyses.length} of {analysisTotal}{" "}
                  analyses. Open the analysis overview to view all records.
                </p>
              )}
            </div>
          )}
        </section>

        {/* Related Modules */}
        <section className="mt-6 grid gap-4 md:grid-cols-2">
          <Link
            href={`/raw-materials/${material.id}/stock-movements`}
            className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5 transition hover:border-zinc-600 hover:bg-zinc-900"
          >
            <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800 text-amber-400">
              →
            </div>

            <h3 className="text-sm font-semibold text-zinc-200">
              Stock Movements
            </h3>

            <p className="mt-2 text-xs leading-5 text-zinc-600">
              Incoming, consumption and adjustment history.
            </p>

            <div className="mt-4 text-[10px] font-medium uppercase tracking-wider text-amber-500/80">
              View history
            </div>
          </Link>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <div className="mb-4 flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800 text-amber-400">
              →
            </div>

            <h3 className="text-sm font-semibold text-zinc-200">
              Traceability
            </h3>

            {traceabilityLoading ? (
              <p className="mt-3 text-xs text-zinc-500">
                Loading production history…
              </p>
            ) : traceabilityError ? (
              <div className="mt-3">
                <p className="text-xs text-red-400">{traceabilityError}</p>
                <button
                  type="button"
                  onClick={retryDetailLoad}
                  aria-label="Retry loading production traceability"
                  className="mt-3 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-amber-400 hover:text-amber-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  Try again
                </button>
              </div>
            ) : productionUsages.length === 0 ? (
              <p className="mt-3 text-xs leading-5 text-zinc-500">
                This lot has not been used in a production batch.
              </p>
            ) : (
              <>
                <p className="mt-2 text-[11px] text-zinc-500">
                  Showing {productionUsages.length} of {traceabilityTotal}{" "}
                  production uses
                </p>
                <ul className="mt-3 space-y-2">
                  {productionUsages.map((usage) => (
                    <li key={usage.id}>
                      <Link
                        href={`/production/${usage.productionBatch.id}`}
                        className="flex items-start justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 transition hover:border-blue-500/40"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-xs font-medium text-blue-300">
                            {usage.productionBatch.batchNo}
                          </span>
                          <span className="mt-1 block truncate text-xs text-zinc-500">
                            {usage.productionBatch.productName} ·{" "}
                            {usage.productionBatch.status.replaceAll("_", " ")}
                          </span>
                        </span>
                        <span className="shrink-0 text-right text-xs text-zinc-400">
                          {usage.quantityUsed} {usage.unit}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
                {traceabilityLoadMoreError && (
                  <p role="alert" className="mt-3 text-xs text-red-400">
                    {traceabilityLoadMoreError}
                  </p>
                )}
                {traceabilityHasNextPage && (
                  <button
                    type="button"
                    onClick={loadMoreProductionUsages}
                    disabled={traceabilityLoadingMore}
                    aria-busy={traceabilityLoadingMore}
                    className="mt-3 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-wait disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                  >
                    {traceabilityLoadingMore
                      ? "Loading more history…"
                      : traceabilityLoadMoreError
                        ? "Retry loading more"
                        : `Load more production history (${Math.max(traceabilityTotal - productionUsages.length, 0)} remaining)`}
                  </button>
                )}
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
