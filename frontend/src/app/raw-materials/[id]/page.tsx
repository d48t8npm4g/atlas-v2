"use client";

import { FormEvent, useEffect, useState } from "react";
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
  getAnalyses,
  updateAnalysis,
  updateAnalysisStatus,
} from "../services/analysisService";
import { RawMaterial, RawMaterialProductionUsage } from "../types";
import { useCurrentUser } from "@/lib/useCurrentUser";
import { API_BASE_URL } from "@/lib/api";

const MAX_COA_FILE_SIZE = 10 * 1024 * 1024;
const ALLOWED_COA_FILE_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
]);

function validateCoaFile(file: File) {
  if (file.size > MAX_COA_FILE_SIZE) {
    return "The selected file exceeds the 10 MB limit.";
  }
  if (!ALLOWED_COA_FILE_TYPES.has(file.type)) {
    return "Choose a PDF, PNG, or JPEG file.";
  }
  return "";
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
  const todayDay = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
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

function formatDate(date: string | null) {
  if (!date) {
    return "—";
  }

  return new Date(date).toLocaleDateString("tr-TR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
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
  fileUploading,
  onStatusChange,
  onEdit,
  onDelete,
  canWrite,
  isAdmin,
  rawMaterialId,
  onUploadFile,
}: {
  coa: CoaDocument;
  actionLoading: boolean;
  fileUploading: boolean;
  onStatusChange: (
    status: "PENDING" | "APPROVED" | "REJECTED",
  ) => void;
  onEdit: () => void;
  onDelete: () => void;
  canWrite: boolean;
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
              disabled={actionLoading}
              onClick={onEdit}
              className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-amber-500 hover:text-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
            >
              Edit details
            </button>
          )}

          {isAdmin && <select
            value={coa.status}
            aria-label={`COA status for ${coa.documentNo || coa.documentName}`}
            disabled={actionLoading}
            onChange={(event) =>
              onStatusChange(
                event.target.value as
                  | "PENDING"
                  | "APPROVED"
                  | "REJECTED",
              )
            }
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="PENDING">Pending</option>
            <option value="APPROVED">Approved</option>
            <option value="REJECTED">Rejected</option>
          </select>}

          {isAdmin && <button
            type="button"
            disabled={actionLoading}
            onClick={onDelete}
            aria-label={`Delete COA document ${coa.documentName}`}
            className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {actionLoading ? "Working..." : "Delete"}
          </button>}
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Issue Date
          </p>

          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(coa.issueDate)}
          </p>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Expiry Date
          </p>

          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(coa.expiryDate)}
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
              {fileUploading ? "Uploading…" : actionLoading ? "Working…" : coa.fileUrl ? "Replace File" : "Upload File"}
            </span>
            <input
              accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
              className="sr-only"
              disabled={actionLoading}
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
  onStatusChange,
  onEdit,
  onDelete,
  canWrite,
  isAdmin,
}: {
  analysis: LabAnalysis;
  actionLoading: boolean;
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

          {canWrite && <select
            value={analysis.status}
            aria-label={`Analysis status for ${analysis.analysisNo || "laboratory analysis"}`}
            disabled={actionLoading}
            onChange={(event) =>
              onStatusChange(event.target.value as AnalysisStatus)
            }
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-300 outline-none transition focus:border-amber-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <option value="WAITING">Waiting</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
          </select>}

          {canWrite && <button
            type="button"
            disabled={actionLoading}
            onClick={onEdit}
            className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-amber-500 hover:text-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Edit
          </button>}

          {isAdmin && <button
            type="button"
            disabled={actionLoading}
            onClick={onDelete}
            aria-label={`Delete analysis ${analysis.analysisNo || "laboratory analysis"}`}
            className="rounded-lg border border-red-500/20 bg-red-500/5 px-3 py-1.5 text-xs font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {actionLoading ? "Working..." : "Delete"}
          </button>}
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-zinc-600">
            Analysis Date
          </p>
          <p className="mt-1 text-sm text-zinc-300">
            {formatDate(analysis.analysisDate)}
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

      {analysis.results &&
        Object.keys(analysis.results).length > 0 && (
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
  const { canWrite, isAdmin } = useCurrentUser();
  const params = useParams();
  const router = useRouter();

  const id = params?.id as string;

  const [material, setMaterial] =
    useState<RawMaterial | null>(null);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detailReloadKey, setDetailReloadKey] = useState(0);
  const [productionUsages, setProductionUsages] =
    useState<RawMaterialProductionUsage[]>([]);
  const [traceabilityLoading, setTraceabilityLoading] = useState(true);
  const [traceabilityError, setTraceabilityError] = useState("");

  const [coas, setCoas] = useState<CoaDocument[]>([]);
  const [coaLoading, setCoaLoading] = useState(true);
  const [coaError, setCoaError] = useState("");
  const [coaUploadError, setCoaUploadError] = useState("");

  const [showCoaForm, setShowCoaForm] = useState(false);
  const [coaEditingId, setCoaEditingId] = useState<string | null>(null);
  const [coaSubmitting, setCoaSubmitting] = useState(false);
  const [coaActionId, setCoaActionId] = useState<string | null>(null);
  const [coaFileUploadingId, setCoaFileUploadingId] = useState<string | null>(null);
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
  const [analysisLoading, setAnalysisLoading] = useState(true);
  const [analysisError, setAnalysisError] = useState("");
  const [showAnalysisForm, setShowAnalysisForm] = useState(false);
  const [analysisSubmitting, setAnalysisSubmitting] = useState(false);
  const [analysisActionId, setAnalysisActionId] = useState<string | null>(null);
  const [editingAnalysisId, setEditingAnalysisId] = useState<string | null>(null);
  const [analysisFormError, setAnalysisFormError] = useState("");
  const [analysisForm, setAnalysisForm] = useState({
    analysisNo: "",
    laboratory: "",
    analyst: "",
    analysisDate: "",
    resultSummary: "",
    results: "",
  });

  function retryDetailLoad() {
    setDetailReloadKey((current) => current + 1);
  }

  useEffect(() => {
    if (!id) return;

    let active = true;

    async function loadMaterial() {
      setLoading(true);
      setError("");

      try {
        const result = await getRawMaterial(id);

        if (!active) return;

        setMaterial(result);
      } catch (err) {
        console.error(
          "Failed to load raw material:",
          err,
        );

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
        const result = await getAnalyses(id);

        if (!active) return;

        setAnalyses(Array.isArray(result) ? result : []);
      } catch (err) {
        console.error("Failed to load analyses:", err);

        if (!active) return;

        setAnalyses([]);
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

      try {
        const result = await getRawMaterialTraceability(id);
        if (!active) return;
        setProductionUsages(result);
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

      try {
        const result = (await getCoas(id)) as unknown;

        if (!active) return;

        // The API may return either a plain array or a wrapped response:
        // { value: [...], Count: number }
        const normalizedCoas: CoaDocument[] = Array.isArray(result)
          ? (result as CoaDocument[])
          : Array.isArray(
                (result as { value?: unknown })?.value,
              )
            ? ((result as { value: CoaDocument[] }).value)
            : [];

        setCoas(normalizedCoas);
      } catch (err) {
        console.error(
          "Failed to load COA documents:",
          err,
        );

        if (!active) return;

        setCoas([]);

        setCoaError(
          "COA documents could not be loaded.",
        );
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
    };
  }, [id, detailReloadKey]);

  async function handleCreateCoa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (coaFileError) {
      setCoaFormError(coaFileError);
      return;
    }

    if (!coaForm.documentName.trim() || (!coaEditingId && !coaForm.documentNo.trim())) {
      setCoaFormError(
        coaEditingId
          ? "Document name is required."
          : "Document name and document number are required.",
      );
      return;
    }

    try {
      setCoaSubmitting(true);
      setCoaFormError("");

      if (coaEditingId) {
        const updated = await updateCoa(id, coaEditingId, {
          documentName: coaForm.documentName.trim(),
          documentNo: coaForm.documentNo.trim() || null,
          issueDate: coaForm.issueDate || null,
          expiryDate: coaForm.expiryDate || null,
        });
        setCoas((current) => current.map((coa) => coa.id === updated.id ? updated : coa));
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

        if (coaFile) {
          setCoaActionId(created.id);
          setCoaFileUploadingId(created.id);
          try {
            const uploaded = await uploadCoaFile(id, created.id, coaFile);
            setCoas((current) => current.map((coa) => coa.id === uploaded.id ? uploaded : coa));
            setCoaUploadError("");
          } catch (uploadError) {
            const message = uploadError instanceof Error
              ? uploadError.message
              : "Attachment upload failed.";
            setCoaUploadError(`COA was saved, but its file was not uploaded: ${message}`);
          } finally {
            setCoaActionId(null);
            setCoaFileUploadingId(null);
          }
        }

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
    const validationError = validateCoaFile(file);
    if (validationError) {
      setCoaUploadError(validationError);
      return;
    }

    setCoaActionId(coaId);
    setCoaFileUploadingId(coaId);
    setCoaUploadError("");
    try {
      const updated = await uploadCoaFile(id, coaId, file);
      setCoas((current) => current.map((coa) => coa.id === updated.id ? updated : coa));
      setCoaUploadError("");
    } catch (uploadError) {
      setCoaUploadError(uploadError instanceof Error ? uploadError.message : "COA file could not be uploaded.");
    } finally {
      setCoaActionId(null);
      setCoaFileUploadingId(null);
    }
  }

  async function handleCoaStatusChange(
    coaId: string,
    status: "PENDING" | "APPROVED" | "REJECTED",
  ) {
    try {
      setCoaActionId(coaId);

      const updated = await updateCoaStatus(id, coaId, status);

      setCoas((current) =>
        current.map((coa) => (coa.id === coaId ? updated : coa)),
      );
      setMaterial(await getRawMaterial(id));
    } catch (err) {
      console.error("Failed to update COA status:", err);
      setCoaError(
        err instanceof Error
          ? err.message
          : "COA status could not be updated.",
      );
    } finally {
      setCoaActionId(null);
    }
  }

  async function handleDeleteCoa(coaId: string) {
    const coa = coas.find((item) => item.id === coaId);
    if (!coa) return;
    const confirmed = window.confirm(
      `Delete COA "${coa.documentName}"${coa.documentNo ? ` (${coa.documentNo})` : ""} from lot ${material?.lotNo ?? ""}? This deletes its Atlas record and any file stored in Atlas.`,
    );

    if (!confirmed) return;

    try {
      setCoaActionId(coaId);

      await deleteCoa(id, coaId);

      setCoas((current) => current.filter((coa) => coa.id !== coaId));
      setMaterial(await getRawMaterial(id));
    } catch (err) {
      console.error("Failed to delete COA:", err);
      setCoaError(
        err instanceof Error
          ? err.message
          : "COA could not be deleted.",
      );
    } finally {
      setCoaActionId(null);
    }
  }

  async function handleSaveAnalysis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setAnalysisFormError("");

    let parsedResults: Record<string, unknown> | undefined;

    if (analysisForm.results.trim()) {
      try {
        const parsed = JSON.parse(analysisForm.results);

        if (
          parsed === null ||
          Array.isArray(parsed) ||
          typeof parsed !== "object"
        ) {
          throw new Error("Results must be a JSON object.");
        }

        parsedResults = parsed as Record<string, unknown>;
      } catch {
        setAnalysisFormError(
          'Results must be valid JSON, for example: {"moisture": 5.2, "purity": 98.1}',
        );
        return;
      }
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
      setAnalysisSubmitting(true);

      if (editingAnalysisId) {
        const updated = await updateAnalysis(id, editingAnalysisId, data);

        setAnalyses((current) =>
          current.map((analysis) =>
            analysis.id === editingAnalysisId ? updated : analysis,
          ),
        );
      } else {
        const created = await createAnalysis(id, data);

        setAnalyses((current) => [created, ...current]);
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
        err instanceof Error
          ? err.message
          : "Analysis could not be saved.",
      );
    } finally {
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
    try {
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
    }
  }

  async function handleDeleteAnalysis(analysisId: string) {
    const analysis = analyses.find((item) => item.id === analysisId);
    if (!analysis) return;
    const confirmed = window.confirm(
      `Delete analysis ${analysis.analysisNo || "Laboratory Analysis"} from lot ${material?.lotNo ?? ""}? Its saved results and summary will be removed.`,
    );

    if (!confirmed) return;

    try {
      setAnalysisActionId(analysisId);

      await deleteAnalysis(id, analysisId);

      setAnalyses((current) =>
        current.filter((analysis) => analysis.id !== analysisId),
      );

      const refreshedMaterial = await getRawMaterial(id);
      setMaterial(refreshedMaterial);
    } catch (err) {
      console.error("Failed to delete analysis:", err);
      setAnalysisError(
        err instanceof Error
          ? err.message
          : "Analysis could not be deleted.",
      );
    } finally {
      setAnalysisActionId(null);
    }
  }

  if (loading) {
    return (
      <div className="text-white">
        <div className="mx-auto flex min-h-[70vh] max-w-[1400px] items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <div className="h-9 w-9 motion-safe:animate-spin rounded-full border-2 border-zinc-700 border-t-amber-400" />

            <p className="text-sm text-zinc-500">
              Loading raw material...
            </p>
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
              {error ||
                "The requested raw material does not exist."}
            </p>

            <button
              type="button"
              onClick={() =>
                router.push("/raw-materials")
              }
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
          Math.max(
            (material.remaining /
              material.quantity) *
              100,
            0,
          ),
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

          <span className="text-zinc-300">
            {material.name}
          </span>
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

              {canWrite && <Link
                href={`/raw-materials/${material.id}/edit`}
                className="rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400"
              >
                Edit Material
              </Link>}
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
                  Core identification and warehouse
                  information.
                </p>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <DetailItem
                  label="Material"
                  value={material.name}
                />

                <DetailItem
                  label="Lot No"
                  value={material.lotNo}
                  mono
                />

                <DetailItem
                  label="Supplier"
                  value={material.supplier}
                />

                <DetailItem
                  label="Warehouse"
                  value={material.warehouse}
                  mono
                />

                <DetailItem
                  label="Unit"
                  value={material.unit}
                />

                <DetailItem
                  label="Material ID"
                  value={material.id}
                  mono
                />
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
                    {formatStatus(
                      material.coaStatus,
                    )}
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
                    {formatStatus(
                      material.analysisStatus,
                    )}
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
                  {coas.length}{" "}
                  {coas.length === 1 ? "Document" : "Documents"}
                </span>
              )}

              {canWrite && <button
                type="button"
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
              </button>}
            </div>
          </div>

          {showCoaForm && canWrite && (
            <form
              onSubmit={handleCreateCoa}
              className="mt-6 rounded-xl border border-amber-500/20 bg-amber-500/5 p-5"
            >
              <div className="mb-5">
                <h3 className="text-sm font-semibold text-zinc-100">
                  {coaEditingId ? "Edit Certificate of Analysis" : "Add Certificate of Analysis"}
                </h3>
                <p className="mt-1 text-xs text-zinc-600">
                  {coaEditingId
                    ? "Correct the document details and dates. Changing an issue or expiry date sends the COA back for approval; its attachment is kept."
                    : "Register the COA information for this raw material lot."}
                </p>
              </div>

              {coaFormError && (
                <div className="mb-4 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-400">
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
                    onChange={(event) =>
                      setCoaForm((current) => ({
                        ...current,
                        expiryDate: event.target.value,
                      }))
                    }
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition focus:border-amber-500"
                  />
                </label>

                {!coaEditingId && <label className="block md:col-span-2">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    File URL
                  </span>
                  <input
                    type="url"
                    value={coaForm.fileUrl}
                    onChange={(event) =>
                      setCoaForm((current) => ({
                        ...current,
                        fileUrl: event.target.value,
                      }))
                    }
                    placeholder="https://..."
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-200 outline-none transition placeholder:text-zinc-700 focus:border-amber-500"
                  />
                </label>}

                {!coaEditingId && <label className="block md:col-span-2">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Upload file (PDF, PNG, or JPEG; max 10 MB)
                  </span>
                  <input
                    accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-sm text-zinc-300 outline-none transition focus-visible:border-amber-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 file:mr-4 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-2 file:text-xs file:text-zinc-200"
                    disabled={coaSubmitting}
                    onChange={(event) => {
                      const selectedFile = event.currentTarget.files?.[0] ?? null;
                      const validationError = selectedFile ? validateCoaFile(selectedFile) : "";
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
                </label>}
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="submit"
                  disabled={coaSubmitting}
                  className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-black transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {coaSubmitting ? "Saving..." : coaEditingId ? "Save changes" : "Save COA"}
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
              <p className="text-sm font-medium text-red-400">
                {coaError}
              </p>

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
                  actionLoading={coaActionId === coa.id || coaFileUploadingId === coa.id}
                  fileUploading={coaFileUploadingId === coa.id}
                  canWrite={canWrite}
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
              <p
                className={`text-3xl font-semibold ${stock.color}`}
              >
                {material.remaining}{" "}
                <span className="text-lg text-zinc-500">
                  {material.unit}
                </span>
              </p>

              <p className="mt-1 text-xs uppercase tracking-wider text-zinc-600">
                Remaining
              </p>
            </div>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between text-xs">
              <span className="text-zinc-500">
                Stock level
              </span>

              <span className={stock.color}>
                {stockPercentage.toFixed(0)}%
              </span>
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
                  {material.quantity}{" "}
                  {material.unit}
                </p>
              </div>

              <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4">
                <p className="text-xs uppercase tracking-wider text-zinc-600">
                  Used Quantity
                </p>

                <p className="mt-2 text-lg font-semibold text-zinc-200">
                  {Math.max(
                    material.quantity -
                      material.remaining,
                    0,
                  )}{" "}
                  {material.unit}
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Laboratory Analysis */}
        <section className="mt-6 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-xl">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Laboratory Analysis
              </h2>

              <p className="mt-1 text-sm text-zinc-600">
                Analysis results and quality measurements for this raw material lot.
              </p>
            </div>

            <div className="flex items-center gap-2">
              {!analysisLoading && (
                <span className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-500">
                  {analyses.length}{" "}
                  {analyses.length === 1 ? "Analysis" : "Analyses"}
                </span>
              )}

              {canWrite && <button
                type="button"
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
                {showAnalysisForm
                  ? "Cancel"
                  : "+ Add Analysis"}
              </button>}
            </div>
          </div>

          {showAnalysisForm && canWrite && (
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
                  Register laboratory information and analysis results for this lot.
                </p>
              </div>

          {analysisFormError && canWrite && (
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
                </label>

                <label className="block md:col-span-2">
                  <span className="mb-2 block text-xs font-medium text-zinc-500">
                    Results (JSON)
                  </span>
                  <textarea
                    value={analysisForm.results}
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
                  <p className="mt-1 text-[11px] text-zinc-600">
                    Enter results as a JSON object. This keeps the analysis system flexible for different laboratory tests.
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
                No laboratory analysis has been registered for this raw material yet.
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-4">
              {analyses.map((analysis) => (
                <AnalysisCard
                  key={analysis.id}
                  analysis={analysis}
                  actionLoading={analysisActionId === analysis.id}
                  canWrite={canWrite}
                  isAdmin={isAdmin}
                  onStatusChange={(status) =>
                    handleAnalysisStatusChange(analysis.id, status)
                  }
                  onEdit={() => startEditAnalysis(analysis)}
                  onDelete={() => handleDeleteAnalysis(analysis.id)}
                />
              ))}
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
              <p className="mt-3 text-xs text-zinc-500">Loading production history…</p>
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
                          {usage.productionBatch.productName} · {usage.productionBatch.status.replaceAll("_", " ")}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-zinc-400">
                        {usage.quantityUsed} {usage.unit}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
