export type StockMovementPreviewInput = {
  type: "IN" | "OUT" | "ADJUSTMENT" | "RESERVATION" | "RELEASE";
  amount: number;
  quantity: number;
  remaining: number;
  reserved?: number;
  unit: string;
  releaseStatus?: string | null;
};

export type StockMovementPreview = {
  total: number | null;
  available: number | null;
  reserved: number | null;
  error: string;
};

export function calculateStockMovementPreview(
  input: StockMovementPreviewInput,
): StockMovementPreview;
