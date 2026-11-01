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

export interface RecentStockMovement extends StockMovement {
  rawMaterial: {
    id: string;
    lotNo: string;
    name: string;
  };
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
): Promise<StockMovement[]> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/stock-movements`,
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

  if (!Array.isArray(result)) {
    throw new Error("Invalid stock movements response format.");
  }

  return result;
}
