const API_BASE_URL = "http://localhost:3001";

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

export async function getStockMovements(
  rawMaterialId: string,
): Promise<StockMovement[]> {
  const response = await fetch(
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
