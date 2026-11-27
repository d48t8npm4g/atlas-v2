import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { isPaginatedData } from "@/lib/pagination";

export type StockMovementType =
  "IN" | "OUT" | "ADJUSTMENT" | "RESERVATION" | "RELEASE" | "REVERSAL";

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
  reversesMovementId?: string | null;
  canReverse?: boolean;
  reversal?: {
    id: string;
    createdAt: string;
    reason: string | null;
  } | null;
}

export interface CreateStockMovementData {
  idempotencyKey: string;
  type: Exclude<StockMovementType, "REVERSAL">;
  quantity: number;
  unit: string;
  referenceNo?: string;
  reason: string;
  notes?: string;
}

export interface ReverseStockMovementData {
  idempotencyKey: string;
  reason: string;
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

const MOVEMENT_TYPES = new Set<StockMovementType>([
  "IN",
  "OUT",
  "ADJUSTMENT",
  "RESERVATION",
  "RELEASE",
  "REVERSAL",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isStockMovement(value: unknown): value is StockMovement {
  if (!(
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.rawMaterialId === "string" &&
    typeof value.type === "string" &&
    MOVEMENT_TYPES.has(value.type as StockMovementType) &&
    typeof value.quantity === "number" &&
    Number.isFinite(value.quantity) &&
    value.quantity >= 0 &&
    typeof value.unit === "string" &&
    isNullableString(value.referenceNo) &&
    isNullableString(value.reason) &&
    isNullableString(value.notes) &&
    typeof value.movementDate === "string" &&
    Number.isFinite(Date.parse(value.movementDate)) &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt))
  ))
    return false;

  if (
    "reversesMovementId" in value &&
    value.reversesMovementId !== null &&
    typeof value.reversesMovementId !== "string"
  ) {
    return false;
  }
  if ("canReverse" in value && typeof value.canReverse !== "boolean") {
    return false;
  }
  if ("reversal" in value && value.reversal !== null) {
    if (!isRecord(value.reversal)) return false;
    return (
      typeof value.reversal.id === "string" &&
      typeof value.reversal.createdAt === "string" &&
      Number.isFinite(Date.parse(value.reversal.createdAt)) &&
      (value.reversal.reason === null ||
        typeof value.reversal.reason === "string")
    );
  }
  return true;
}

function isRecentStockMovement(value: unknown): value is RecentStockMovement {
  if (!isRecord(value) || !isStockMovement(value)) return false;
  const rawMaterial = (value as Record<string, unknown>).rawMaterial;
  return (
    isRecord(rawMaterial) &&
    typeof rawMaterial.id === "string" &&
    typeof rawMaterial.lotNo === "string" &&
    typeof rawMaterial.name === "string"
  );
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isStockMovementsResponse(
  value: unknown,
): value is StockMovementsResponse {
  if (!isRecord(value) || !isPaginatedData(value)) return false;
  const countsByType = isRecord(value.countsByType) ? value.countsByType : null;
  const ids = new Set<string>();

  return (
    value.data.every((movement) => {
      if (
        !isStockMovement(movement) ||
        !movement.id.trim() ||
        ids.has(movement.id)
      ) {
        return false;
      }
      ids.add(movement.id);
      return true;
    }) &&
    countsByType !== null &&
    [...MOVEMENT_TYPES].every((type) => isCount(countsByType[type]))
  );
}

export async function createStockMovement(
  rawMaterialId: string,
  data: CreateStockMovementData,
  factoryId?: string,
): Promise<StockMovement> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (factoryId !== undefined) {
    headers.set("X-Atlas-Factory-Id", factoryId);
  }
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${encodeURIComponent(rawMaterialId)}/stock-movements`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    },
  );
  return readApiResponse(response, "Record stock movement", isStockMovement);
}

export async function reverseStockMovement(
  rawMaterialId: string,
  movementId: string,
  data: ReverseStockMovementData,
  factoryId?: string,
): Promise<StockMovement> {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (factoryId !== undefined) {
    headers.set("X-Atlas-Factory-Id", factoryId);
  }
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${encodeURIComponent(rawMaterialId)}/stock-movements/${encodeURIComponent(movementId)}/reverse`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    },
  );
  return readApiResponse(response, "Reverse stock movement", isStockMovement);
}

export async function getRecentStockMovements(
  limit = 10,
  signal?: AbortSignal,
): Promise<RecentStockMovement[]> {
  const safeLimit =
    Number.isSafeInteger(limit) && limit > 0 ? Math.min(limit, 100) : 10;
  const query = new URLSearchParams({ limit: String(safeLimit) });
  const response = await apiFetch(
    `${API_BASE_URL}/stock-movements/recent?${query.toString()}`,
    { method: "GET", cache: "no-store", signal },
  );

  const isRecentList = (value: unknown): value is RecentStockMovement[] =>
    Array.isArray(value) && value.every(isRecentStockMovement);
  return readApiResponse(response, "Get recent stock movements", isRecentList);
}

export async function getStockMovements(
  rawMaterialId: string,
  page = 1,
  limit = 25,
  search = "",
  type: "ALL" | StockMovementType = "ALL",
  fromDate = "",
  toDate = "",
  signal?: AbortSignal,
): Promise<StockMovementsResponse> {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (search.trim()) query.set("search", search.trim());
  if (type !== "ALL") query.set("type", type);
  if (fromDate) query.set("fromDate", fromDate);
  if (toDate) query.set("toDate", toDate);
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${encodeURIComponent(rawMaterialId)}/stock-movements?${query.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  return readApiResponse(
    response,
    "Get stock movements",
    isStockMovementsResponse,
  );
}
