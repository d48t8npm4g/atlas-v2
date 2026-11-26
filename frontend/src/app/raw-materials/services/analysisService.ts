import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { isPaginatedData, type PaginatedData } from "@/lib/pagination";

const API_URL = `${API_BASE_URL}/raw-materials`;

export type AnalysisStatus = "WAITING" | "IN_PROGRESS" | "COMPLETED";

export interface LabAnalysis {
  id: string;
  rawMaterialId: string;

  analysisNo: string | null;
  laboratory: string | null;
  analyst: string | null;

  status: AnalysisStatus;

  analysisDate: string | null;
  completedAt: string | null;

  resultSummary: string | null;
  results: Record<string, unknown> | null;

  createdAt: string;
  updatedAt: string;
}

export interface AnalysisSummary {
  total: number;
  waiting: number;
  inProgress: number;
  completed: number;
}

export interface AnalysisPage extends PaginatedData<LabAnalysis> {
  summary: AnalysisSummary;
}

export interface CreateAnalysisData {
  analysisNo?: string;
  laboratory?: string;
  analyst?: string;
  analysisDate?: string;
  resultSummary?: string;
  results?: Record<string, unknown>;
}

export interface UpdateAnalysisData {
  analysisNo?: string | null;
  laboratory?: string | null;
  analyst?: string | null;
  analysisDate?: string | null;
  resultSummary?: string | null;
  results?: Record<string, unknown> | null;
}

const ANALYSIS_STATUSES = new Set<AnalysisStatus>([
  "WAITING",
  "IN_PROGRESS",
  "COMPLETED",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isNullableDate(value: unknown): value is string | null {
  return (
    isNullableString(value) &&
    (value === null || Number.isFinite(Date.parse(value)))
  );
}

function isLabAnalysis(value: unknown): value is LabAnalysis {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.rawMaterialId === "string" &&
    value.rawMaterialId.trim().length > 0 &&
    isNullableString(value.analysisNo) &&
    isNullableString(value.laboratory) &&
    isNullableString(value.analyst) &&
    typeof value.status === "string" &&
    ANALYSIS_STATUSES.has(value.status as AnalysisStatus) &&
    isNullableDate(value.analysisDate) &&
    isNullableDate(value.completedAt) &&
    isNullableString(value.resultSummary) &&
    (value.results === null || isRecord(value.results)) &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === "string" &&
    Number.isFinite(Date.parse(value.updatedAt))
  );
}

function isAnalysisPage(value: unknown): value is AnalysisPage {
  if (!isRecord(value) || !isPaginatedData(value) || !isRecord(value.summary)) {
    return false;
  }
  const { total: summaryTotal, waiting, inProgress, completed } = value.summary;
  if (
    typeof summaryTotal !== "number" ||
    !Number.isSafeInteger(summaryTotal) ||
    summaryTotal < 0 ||
    typeof waiting !== "number" ||
    !Number.isSafeInteger(waiting) ||
    waiting < 0 ||
    typeof inProgress !== "number" ||
    !Number.isSafeInteger(inProgress) ||
    inProgress < 0 ||
    typeof completed !== "number" ||
    !Number.isSafeInteger(completed) ||
    completed < 0
  ) {
    return false;
  }

  const ids = new Set<string>();
  return (
    value.data.every((analysis) => {
      if (!isLabAnalysis(analysis) || ids.has(analysis.id)) return false;
      ids.add(analysis.id);
      return true;
    }) &&
    waiting + inProgress + completed === summaryTotal &&
    value.meta.total <= summaryTotal
  );
}

function isDeleteResult(
  value: unknown,
): value is { success: boolean; message: string } {
  return (
    isRecord(value) &&
    typeof value.success === "boolean" &&
    typeof value.message === "string"
  );
}

function analysisUrl(rawMaterialId: string, analysisId?: string) {
  const materialPath = encodeURIComponent(rawMaterialId);
  return analysisId !== undefined
    ? `${API_URL}/${materialPath}/analysis/${encodeURIComponent(analysisId)}`
    : `${API_URL}/${materialPath}/analysis`;
}

export async function getAnalysesPage(
  rawMaterialId: string,
  page = 1,
  limit = 25,
  options: {
    search?: string;
    status?: AnalysisStatus;
    signal?: AbortSignal;
  } = {},
): Promise<AnalysisPage> {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const search = options.search?.trim();
  if (search) params.set("search", search);
  if (options.status) params.set("status", options.status);
  const url = `${analysisUrl(rawMaterialId)}?${params.toString()}`;
  const response = await apiFetch(url, {
    method: "GET",
    cache: "no-store",
    signal: options.signal,
  });

  return readApiResponse(response, "Get analyses", isAnalysisPage);
}

export async function getAnalyses(
  rawMaterialId: string,
): Promise<LabAnalysis[]> {
  const result = await getAnalysesPage(rawMaterialId, 1, 25);
  return result.data;
}

export async function getAnalysis(
  rawMaterialId: string,
  analysisId: string,
): Promise<LabAnalysis> {
  const url = analysisUrl(rawMaterialId, analysisId);

  const response = await apiFetch(url, {
    method: "GET",
    cache: "no-store",
  });

  return readApiResponse<LabAnalysis>(response, "Get analysis", isLabAnalysis);
}

export async function createAnalysis(
  rawMaterialId: string,
  data: CreateAnalysisData,
): Promise<LabAnalysis> {
  const url = analysisUrl(rawMaterialId);

  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return readApiResponse<LabAnalysis>(
    response,
    "Create analysis",
    isLabAnalysis,
  );
}

export async function updateAnalysis(
  rawMaterialId: string,
  analysisId: string,
  data: UpdateAnalysisData,
): Promise<LabAnalysis> {
  const url = analysisUrl(rawMaterialId, analysisId);

  const response = await apiFetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return readApiResponse<LabAnalysis>(
    response,
    "Update analysis",
    isLabAnalysis,
  );
}

export async function updateAnalysisStatus(
  rawMaterialId: string,
  analysisId: string,
  status: AnalysisStatus,
): Promise<LabAnalysis> {
  const url = `${analysisUrl(rawMaterialId, analysisId)}/status`;

  const response = await apiFetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      status,
    }),
  });

  return readApiResponse<LabAnalysis>(
    response,
    "Update analysis status",
    isLabAnalysis,
  );
}

export async function deleteAnalysis(
  rawMaterialId: string,
  analysisId: string,
): Promise<{
  success: boolean;
  message: string;
}> {
  const url = analysisUrl(rawMaterialId, analysisId);

  const response = await apiFetch(url, {
    method: "DELETE",
  });

  return readApiResponse(response, "Delete analysis", isDeleteResult);
}
