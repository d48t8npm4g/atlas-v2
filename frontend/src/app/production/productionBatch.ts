export type ProductionBatchStatus =
  "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";

export interface ProductionBatchSummary {
  id: string;
  batchNo: string;
  productName: string;
  status: ProductionBatchStatus;
  plannedQuantity: number | null;
  actualQuantity: number | null;
  actualQuantitySourceRef?: string | null;
  unit: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

const PRODUCTION_BATCH_STATUSES = new Set<ProductionBatchStatus>([
  "PLANNED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isIsoDateTime(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)
  ) {
    return false;
  }

  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function isNullableDate(value: unknown): value is string | null {
  return value === null || isIsoDateTime(value);
}

function isNullableNonNegativeFiniteNumber(
  value: unknown,
): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value) && value >= 0)
  );
}

export function isProductionBatchSummary(
  value: unknown,
): value is ProductionBatchSummary {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.batchNo === "string" &&
    value.batchNo.trim().length > 0 &&
    typeof value.productName === "string" &&
    value.productName.trim().length > 0 &&
    typeof value.status === "string" &&
    PRODUCTION_BATCH_STATUSES.has(value.status as ProductionBatchStatus) &&
    isNullableNonNegativeFiniteNumber(value.plannedQuantity) &&
    isNullableNonNegativeFiniteNumber(value.actualQuantity) &&
    (value.actualQuantitySourceRef === undefined ||
      value.actualQuantitySourceRef === null ||
      (typeof value.actualQuantitySourceRef === "string" &&
        value.actualQuantitySourceRef.length <= 500)) &&
    (value.unit === null || typeof value.unit === "string") &&
    isNullableDate(value.startedAt) &&
    isNullableDate(value.completedAt) &&
    (value.status !== "IN_PROGRESS" || value.startedAt !== null) &&
    (value.status !== "COMPLETED" || value.completedAt !== null) &&
    isIsoDateTime(value.createdAt)
  );
}
