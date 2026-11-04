import { RawMaterial, RawMaterialProductionUsage } from "../types";
import { API_BASE_URL, apiFetch } from "@/lib/api";

const API_URL = `${API_BASE_URL}/raw-materials`;

export interface RawMaterialsMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface RawMaterialsResponse {
  data: RawMaterial[];
  meta: RawMaterialsMeta;
}

export interface RawMaterialFilterOptions {
  suppliers: string[];
  warehouses: string[];
  coaStatuses: string[];
  analysisStatuses: string[];
}

export interface RawMaterialDashboardStats {
  totalMaterials: number;
  lowStock: number;
  pendingAnalysis: number;
  coaMissing: number;
  expiredCoa: number;
  expiringCoa: number;
  missingExpiryCoa: number;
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

export async function getRawMaterials(
  search: string = "",
): Promise<RawMaterial[]> {
  const trimmedSearch = search.trim();

  const url = trimmedSearch
    ? `${API_URL}?search=${encodeURIComponent(trimmedSearch)}`
    : API_URL;

  const response = await apiFetch(url, {
    method: "GET",
    cache: "no-store",
  });

  const result = await handleResponse<RawMaterialsResponse>(
    response,
    "Get raw materials",
  );

  return result.data;
}

export async function getRawMaterialsPaginated(
  params: {
    search?: string;
    supplier?: string;
    warehouse?: string;
    coaStatus?: string;
    analysisStatus?: string;
    releaseStatus?: string;
    coaExpiry?: "EXPIRED" | "EXPIRING_SOON" | "MISSING_EXPIRY";
    lowStock?: boolean;
    page?: number;
    limit?: number;
  } = {},
): Promise<RawMaterialsResponse> {
  const query = new URLSearchParams();

  if (params.search?.trim()) {
    query.set("search", params.search.trim());
  }

  if (params.supplier) {
    query.set("supplier", params.supplier);
  }

  if (params.warehouse) {
    query.set("warehouse", params.warehouse);
  }

  if (params.coaStatus) {
    query.set("coaStatus", params.coaStatus);
  }

  if (params.analysisStatus) {
    query.set("analysisStatus", params.analysisStatus);
  }

  if (params.releaseStatus) {
    query.set("releaseStatus", params.releaseStatus);
  }

  if (params.coaExpiry) {
    query.set("coaExpiry", params.coaExpiry);
  }

  if (params.lowStock) {
    query.set("lowStock", "true");
  }

  query.set("page", String(params.page ?? 1));
  query.set("limit", String(params.limit ?? 25));

  const url = `${API_URL}?${query.toString()}`;

  const response = await apiFetch(url, {
    method: "GET",
    cache: "no-store",
  });

  return handleResponse<RawMaterialsResponse>(
    response,
    "Get paginated raw materials",
  );
}

export async function getRawMaterialDashboardStats(): Promise<RawMaterialDashboardStats> {
  const response = await apiFetch(`${API_URL}/dashboard`, {
    method: "GET",
    cache: "no-store",
  });

  return handleResponse<RawMaterialDashboardStats>(
    response,
    "Get raw material dashboard stats",
  );
}

export async function getRawMaterialFilterOptions(): Promise<RawMaterialFilterOptions> {
  const response = await apiFetch(`${API_URL}/filter-options`, {
    method: "GET",
    cache: "no-store",
  });

  return handleResponse<RawMaterialFilterOptions>(
    response,
    "Get raw material filter options",
  );
}

export async function getRawMaterial(
  id: string,
): Promise<RawMaterial> {
  const response = await apiFetch(`${API_URL}/${id}`, {
    method: "GET",
    cache: "no-store",
  });

  return handleResponse<RawMaterial>(
    response,
    "Get raw material",
  );
}

export async function getRawMaterialTraceability(
  id: string,
): Promise<RawMaterialProductionUsage[]> {
  const response = await apiFetch(`${API_URL}/${id}/traceability`, {
    method: "GET",
    cache: "no-store",
  });

  return handleResponse<RawMaterialProductionUsage[]>(
    response,
    "Get raw material production traceability",
  );
}

export async function createRawMaterial(
  data: Omit<RawMaterial, "id">,
): Promise<RawMaterial> {
  const response = await apiFetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return handleResponse<RawMaterial>(
    response,
    "Create raw material",
  );
}

export async function updateRawMaterial(
  id: string,
  data: Omit<RawMaterial, "id"> & { adjustmentReason?: string },
): Promise<RawMaterial> {
  const response = await apiFetch(`${API_URL}/${id}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return handleResponse<RawMaterial>(
    response,
    "Update raw material",
  );
}

export async function archiveRawMaterial(
  id: string,
): Promise<{ success: boolean; message: string }> {
  const response = await apiFetch(`${API_URL}/${id}`, {
    method: "DELETE",
  });

  return handleResponse<{ success: boolean; message: string }>(
    response,
    "Archive raw material",
  );
}
