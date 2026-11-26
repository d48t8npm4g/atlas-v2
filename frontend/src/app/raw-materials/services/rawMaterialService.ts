import { RawMaterial, RawMaterialProductionUsage } from "../types";
import { API_BASE_URL, apiFetch, readApiResponse } from "@/lib/api";
import { isPaginatedData } from "@/lib/pagination";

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

export interface RawMaterialSearchResult {
  id: string;
  name: string;
  lotNo: string;
  supplier: string;
  remaining: number;
  unit: string;
}

export interface RawMaterialTraceabilityResponse {
  data: RawMaterialProductionUsage[];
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

export type CreateRawMaterialData = Pick<
  RawMaterial,
  | "lotNo"
  | "name"
  | "supplier"
  | "warehouse"
  | "quantity"
  | "remaining"
  | "unit"
>;

export type UpdateRawMaterialData = Partial<
  Pick<
    RawMaterial,
    | "lotNo"
    | "name"
    | "supplier"
    | "warehouse"
    | "quantity"
    | "remaining"
    | "unit"
  >
> & { adjustmentReason?: string };

const COA_STATUSES = new Set(["APPROVED", "PENDING", "REJECTED"]);
const ANALYSIS_STATUSES = new Set(["WAITING", "IN_PROGRESS", "COMPLETED"]);
const RELEASE_STATUSES = new Set(["QUARANTINE", "AVAILABLE", "REJECTED"]);
const PRODUCTION_STATUSES = new Set([
  "PLANNED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

function isNullableString(value: unknown): value is string | null {
  return value === null || isString(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isRawMaterial(value: unknown): value is RawMaterial {
  if (!isRecord(value)) return false;

  const hasValidNumbers =
    [value.quantity, value.remaining].every(
      (quantity) =>
        typeof quantity === "number" &&
        Number.isFinite(quantity) &&
        quantity >= 0,
    ) &&
    (value.reserved === undefined ||
      (typeof value.reserved === "number" &&
        Number.isFinite(value.reserved) &&
        value.reserved >= 0));
  const latestCoa = value.latestCoa;

  return (
    isString(value.id) &&
    value.id.trim().length > 0 &&
    isString(value.lotNo) &&
    value.lotNo.trim().length > 0 &&
    isString(value.name) &&
    value.name.trim().length > 0 &&
    isString(value.supplier) &&
    isString(value.warehouse) &&
    hasValidNumbers &&
    isString(value.unit) &&
    typeof value.coaStatus === "string" &&
    COA_STATUSES.has(value.coaStatus) &&
    typeof value.analysisStatus === "string" &&
    ANALYSIS_STATUSES.has(value.analysisStatus) &&
    (value.releaseStatus === undefined ||
      (typeof value.releaseStatus === "string" &&
        RELEASE_STATUSES.has(value.releaseStatus))) &&
    (latestCoa === undefined ||
      latestCoa === null ||
      (isRecord(latestCoa) &&
        typeof latestCoa.status === "string" &&
        COA_STATUSES.has(latestCoa.status) &&
        isNullableString(latestCoa.expiryDate) &&
        (latestCoa.expiryDate === null ||
          Number.isFinite(Date.parse(latestCoa.expiryDate)))))
  );
}

function isRawMaterialsResponse(value: unknown): value is RawMaterialsResponse {
  if (!isPaginatedData(value)) return false;
  const ids = new Set<string>();
  return value.data.every((material) => {
    if (!isRawMaterial(material) || ids.has(material.id)) return false;
    ids.add(material.id);
    return true;
  });
}

function isRawMaterialSearchResults(
  value: unknown,
): value is RawMaterialSearchResult[] {
  if (!Array.isArray(value) || value.length > 6) return false;
  const ids = new Set<string>();
  return value.every((item) => {
    if (
      !isRecord(item) ||
      !isString(item.id) ||
      !item.id.trim() ||
      ids.has(item.id) ||
      !isString(item.name) ||
      !item.name.trim() ||
      !isString(item.lotNo) ||
      !item.lotNo.trim() ||
      !isString(item.supplier) ||
      typeof item.remaining !== "number" ||
      !Number.isFinite(item.remaining) ||
      item.remaining < 0 ||
      !isString(item.unit)
    ) {
      return false;
    }

    ids.add(item.id);
    return true;
  });
}

function isRawMaterialFilterOptions(
  value: unknown,
): value is RawMaterialFilterOptions {
  if (!isRecord(value)) return false;
  const isStringList = (list: unknown) =>
    Array.isArray(list) && list.every(isString);
  return (
    isStringList(value.suppliers) &&
    isStringList(value.warehouses) &&
    Array.isArray(value.coaStatuses) &&
    value.coaStatuses.every(
      (status) => typeof status === "string" && COA_STATUSES.has(status),
    ) &&
    Array.isArray(value.analysisStatuses) &&
    value.analysisStatuses.every(
      (status) => typeof status === "string" && ANALYSIS_STATUSES.has(status),
    )
  );
}

function isRawMaterialDashboardStats(
  value: unknown,
): value is RawMaterialDashboardStats {
  if (
    !isRecord(value) ||
    !isCount(value.totalMaterials) ||
    !isCount(value.lowStock) ||
    !isCount(value.pendingAnalysis) ||
    !isCount(value.coaMissing) ||
    !isCount(value.expiredCoa) ||
    !isCount(value.expiringCoa) ||
    !isCount(value.missingExpiryCoa)
  ) {
    return false;
  }

  const expiryCount =
    value.expiredCoa + value.expiringCoa + value.missingExpiryCoa;
  return (
    Number.isSafeInteger(expiryCount) &&
    value.lowStock <= value.totalMaterials &&
    value.pendingAnalysis <= value.totalMaterials &&
    value.coaMissing <= value.totalMaterials &&
    expiryCount <= value.totalMaterials
  );
}

function isRawMaterialProductionUsage(
  item: unknown,
): item is RawMaterialProductionUsage {
  return (
    isRecord(item) &&
    isString(item.id) &&
    item.id.trim().length > 0 &&
    typeof item.quantityUsed === "number" &&
    Number.isFinite(item.quantityUsed) &&
    item.quantityUsed >= 0 &&
    isString(item.unit) &&
    isString(item.createdAt) &&
    Number.isFinite(Date.parse(item.createdAt)) &&
    isRecord(item.productionBatch) &&
    isString(item.productionBatch.id) &&
    item.productionBatch.id.trim().length > 0 &&
    isString(item.productionBatch.batchNo) &&
    item.productionBatch.batchNo.trim().length > 0 &&
    isString(item.productionBatch.productName) &&
    item.productionBatch.productName.trim().length > 0 &&
    typeof item.productionBatch.status === "string" &&
    PRODUCTION_STATUSES.has(item.productionBatch.status) &&
    isNullableString(item.productionBatch.completedAt) &&
    (item.productionBatch.completedAt === null ||
      Number.isFinite(Date.parse(item.productionBatch.completedAt)))
  );
}

function isRawMaterialTraceabilityResponse(
  value: unknown,
): value is RawMaterialTraceabilityResponse {
  if (!isPaginatedData(value)) return false;
  const ids = new Set<string>();
  return value.data.every((usage) => {
    if (!isRawMaterialProductionUsage(usage) || ids.has(usage.id)) return false;
    ids.add(usage.id);
    return true;
  });
}

function isArchiveResult(
  value: unknown,
): value is { success: boolean; message: string } {
  return (
    isRecord(value) &&
    typeof value.success === "boolean" &&
    isString(value.message)
  );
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

  const result = await readApiResponse(
    response,
    "Get raw materials",
    isRawMaterialsResponse,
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
  options: { signal?: AbortSignal } = {},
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
    signal: options.signal,
  });

  return readApiResponse(
    response,
    "Get paginated raw materials",
    isRawMaterialsResponse,
  );
}

export async function searchRawMaterials(
  search: string,
  signal?: AbortSignal,
): Promise<RawMaterialSearchResult[]> {
  const query = new URLSearchParams({ q: search.trim() });
  const response = await apiFetch(`${API_URL}/search?${query}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  return readApiResponse(
    response,
    "Search raw materials",
    isRawMaterialSearchResults,
  );
}

export async function getRawMaterialDashboardStats(
  signal?: AbortSignal,
): Promise<RawMaterialDashboardStats> {
  const response = await apiFetch(`${API_URL}/dashboard`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  return readApiResponse(
    response,
    "Get raw material dashboard stats",
    isRawMaterialDashboardStats,
  );
}

export async function getRawMaterialFilterOptions(
  signal?: AbortSignal,
): Promise<RawMaterialFilterOptions> {
  const response = await apiFetch(`${API_URL}/filter-options`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  return readApiResponse(
    response,
    "Get raw material filter options",
    isRawMaterialFilterOptions,
  );
}

export async function getRawMaterial(
  id: string,
  signal?: AbortSignal,
): Promise<RawMaterial> {
  const response = await apiFetch(`${API_URL}/${encodeURIComponent(id)}`, {
    method: "GET",
    cache: "no-store",
    signal,
  });

  return readApiResponse(response, "Get raw material", isRawMaterial);
}

export async function getRawMaterialTraceability(
  id: string,
  page = 1,
  limit = 25,
  signal?: AbortSignal,
): Promise<RawMaterialTraceabilityResponse> {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const response = await apiFetch(
    `${API_URL}/${encodeURIComponent(id)}/traceability?${query.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  return readApiResponse(
    response,
    "Get raw material production traceability",
    isRawMaterialTraceabilityResponse,
  );
}

export async function createRawMaterial(
  data: CreateRawMaterialData,
): Promise<RawMaterial> {
  const response = await apiFetch(API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return readApiResponse(response, "Create raw material", isRawMaterial);
}

export async function updateRawMaterial(
  id: string,
  data: UpdateRawMaterialData,
): Promise<RawMaterial> {
  const response = await apiFetch(`${API_URL}/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return readApiResponse(response, "Update raw material", isRawMaterial);
}

export async function archiveRawMaterial(
  id: string,
): Promise<{ success: boolean; message: string }> {
  const response = await apiFetch(`${API_URL}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });

  return readApiResponse(response, "Archive raw material", isArchiveResult);
}
