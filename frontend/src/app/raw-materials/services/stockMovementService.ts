import { API_BASE_URL, apiFetch } from "@/lib/api";

export type StockMovementType =
  | "IN"
  | "OUT"
  | "ADJUSTMENT"
  | "RESERVATION"
  | "RELEASE";

export interface StockMovement {
  id: string;
  rawMaterialId: string;
  type: StockMovementType;
  quantity: number;
  unit: string;
  referenceNo: string | null;
  reason: string | null;
  notes: string | null;
  movementDate: string;
  createdAt: string;
}

export interface CreateStockMovementData {
  type: StockMovementType;
  quantity: number;
  unit: string;
  referenceNo?: string;
  reason: string;
  notes?: string;
}

export interface RecentStockMovement extends StockMovement {
  rawMaterial: {
    id: string;
    lotNo: string;
    name: string;
  };
}

export interface StockMovementsMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface StockMovementsResponse {
  data: StockMovement[];
  countsByType: Record<StockMovementType, number>;
  meta: StockMovementsMeta;
}

async function handleResponse<T>(response: Response, operation: string): Promise<T> {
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
      // Use the response text when the server did not return JSON.
    }
    throw new Error(`${operation} failed. HTTP ${response.status}: ${message}`);
  }

  return response.json() as Promise<T>;
}

export async function createStockMovement(
  rawMaterialId: string,
  data: CreateStockMovementData,
): Promise<StockMovement> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/stock-movements`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
  );
  return handleResponse<StockMovement>(response, "Record stock movement");
}

export async function getRecentStockMovements(
  limit = 10,
): Promise<RecentStockMovement[]> {
  const response = await apiFetch(
    `${API_BASE_URL}/stock-movements/recent?limit=${limit}`,
    { method: "GET", cache: "no-store" },
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Recent stock movements could not be loaded. HTTP ${response.status}: ${text}`,
    );
  }

  const result = await response.json();
  if (!Array.isArray(result)) {
    throw new Error("Invalid recent stock movements response format.");
  }

  return result;
}

export async function getStockMovements(
  rawMaterialId: string,
  page = 1,
  limit = 25,
  search = "",
  type: "ALL" | StockMovementType = "ALL",
  fromDate = "",
  toDate = "",
): Promise<StockMovementsResponse> {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (search.trim()) query.set("search", search.trim());
  if (type !== "ALL") query.set("type", type);
  if (fromDate) query.set("fromDate", fromDate);
  if (toDate) query.set("toDate", toDate);
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/stock-movements?${query.toString()}`,
    {
      method: "GET",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    const text = await response.text();

    throw new Error(
      `Stock movements could not be loaded. HTTP ${response.status}: ${text}`,
    );
  }

  const result = await response.json();

  if (!result || !Array.isArray(result.data) || !result.meta || !result.countsByType) {
    throw new Error("Invalid stock movements response format.");
  }

  return result;
}
