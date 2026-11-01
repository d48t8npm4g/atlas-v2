import { RawMaterial } from "../types";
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

export interface RawMaterialDashboardStats {
  totalMaterials: number;
  lowStock: number;
  pendingAnalysis: number;
  coaMissing: number;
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

  console.log("📡 Fetching raw materials:", url);

  try {
    const response = await apiFetch(url, {
      method: "GET",
      cache: "no-store",
    });

    const result =
      await handleResponse<RawMaterialsResponse>(
        response,
        "Get raw materials",
      );

    console.log("📦 Raw materials:", result.data);
    console.log("📊 Pagination:", result.meta);

    return result.data;
  } catch (error) {
    console.error("❌ getRawMaterials error:", error);
    throw error;
  }
}

export async function getRawMaterialsPaginated(
  params: {
    search?: string;
    supplier?: string;
    warehouse?: string;
    coaStatus?: string;
    analysisStatus?: string;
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

  query.set("page", String(params.page ?? 1));
  query.set("limit", String(params.limit ?? 25));

  const url = `${API_URL}?${query.toString()}`;

  console.log("📡 Fetching paginated raw materials:", url);

  try {
    const response = await apiFetch(url, {
      method: "GET",
      cache: "no-store",
    });

    const result =
      await handleResponse<RawMaterialsResponse>(
        response,
        "Get paginated raw materials",
      );

    console.log("📦 Raw materials:", result.data);
    console.log("📊 Pagination:", result.meta);

    return result;
  } catch (error) {
    console.error(
      "❌ getRawMaterialsPaginated error:",
      error,
    );

    throw error;
  }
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
  data: Omit<RawMaterial, "id">,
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
