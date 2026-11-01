import { API_BASE_URL, apiFetch } from "@/lib/api";

const API_URL = `${API_BASE_URL}/raw-materials`;

export type AnalysisStatus =
  | "WAITING"
  | "IN_PROGRESS"
  | "COMPLETED";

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

export interface CreateAnalysisData {
  analysisNo?: string;
  laboratory?: string;
  analyst?: string;
  analysisDate?: string;
  resultSummary?: string;
  results?: Record<string, unknown>;
}

export interface UpdateAnalysisData {
  analysisNo?: string;
  laboratory?: string;
  analyst?: string;
  analysisDate?: string;
  resultSummary?: string;
  results?: Record<string, unknown>;
}

async function handleResponse<T>(
  response: Response,
  operation: string,
): Promise<T> {
  if (!response.ok) {
    const text = await response.text();

    let message = text;

    try {
      const errorData = JSON.parse(text);

      if (Array.isArray(errorData?.message)) {
        message = errorData.message.join(", ");
      } else if (errorData?.message) {
        message = errorData.message;
      }
    } catch {
      // Response JSON değilse text kullanılacak.
    }

    throw new Error(
      `${operation} failed. HTTP ${response.status}: ${message}`,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

export async function getAnalyses(
  rawMaterialId: string,
): Promise<LabAnalysis[]> {
  const url = `${API_URL}/${rawMaterialId}/analysis`;

  console.log("📡 Fetching analyses:", url);

  try {
    const response = await apiFetch(url, {
      method: "GET",
      cache: "no-store",
    });

    const result = await handleResponse<LabAnalysis[]>(
      response,
      "Get analyses",
    );

    console.log("🧪 Analyses:", result);

    return result;
  } catch (error) {
    console.error("❌ getAnalyses error:", error);
    throw error;
  }
}

export async function getAnalysis(
  rawMaterialId: string,
  analysisId: string,
): Promise<LabAnalysis> {
  const url = `${API_URL}/${rawMaterialId}/analysis/${analysisId}`;

  const response = await apiFetch(url, {
    method: "GET",
    cache: "no-store",
  });

  return handleResponse<LabAnalysis>(
    response,
    "Get analysis",
  );
}

export async function createAnalysis(
  rawMaterialId: string,
  data: CreateAnalysisData,
): Promise<LabAnalysis> {
  const url = `${API_URL}/${rawMaterialId}/analysis`;

  const response = await apiFetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return handleResponse<LabAnalysis>(
    response,
    "Create analysis",
  );
}

export async function updateAnalysis(
  rawMaterialId: string,
  analysisId: string,
  data: UpdateAnalysisData,
): Promise<LabAnalysis> {
  const url = `${API_URL}/${rawMaterialId}/analysis/${analysisId}`;

  const response = await apiFetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return handleResponse<LabAnalysis>(
    response,
    "Update analysis",
  );
}

export async function updateAnalysisStatus(
  rawMaterialId: string,
  analysisId: string,
  status: AnalysisStatus,
): Promise<LabAnalysis> {
  const url = `${API_URL}/${rawMaterialId}/analysis/${analysisId}/status`;

  const response = await apiFetch(url, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      status,
    }),
  });

  return handleResponse<LabAnalysis>(
    response,
    "Update analysis status",
  );
}

export async function deleteAnalysis(
  rawMaterialId: string,
  analysisId: string,
): Promise<{
  success: boolean;
  message: string;
}> {
  const url = `${API_URL}/${rawMaterialId}/analysis/${analysisId}`;

  const response = await apiFetch(url, {
    method: "DELETE",
  });

  return handleResponse<{
    success: boolean;
    message: string;
  }>(
    response,
    "Delete analysis",
  );
}
