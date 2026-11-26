import {
  API_BASE_URL,
  apiFetch,
  assertApiSuccess,
  readApiResponse,
} from "@/lib/api";
import { isPaginatedData, type PaginatedData } from "@/lib/pagination";

export interface CoaDocument {
  id: string;
  rawMaterialId: string;
  documentName: string;
  documentNo: string | null;
  fileUrl: string | null;
  issueDate: string | null;
  expiryDate: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED";
  createdAt: string;
  updatedAt: string;
}

export interface CreateCoaData {
  documentName: string;
  documentNo: string;
  fileUrl?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
}

export interface UpdateCoaData {
  documentName?: string;
  documentNo?: string | null;
  issueDate?: string | null;
  expiryDate?: string | null;
}

const COA_STATUSES = new Set<CoaDocument["status"]>([
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === "string";
}

function isCoaDocument(value: unknown): value is CoaDocument {
  if (!isRecord(value)) return false;

  return (
    typeof value.id === "string" &&
    value.id.trim().length > 0 &&
    typeof value.rawMaterialId === "string" &&
    value.rawMaterialId.trim().length > 0 &&
    typeof value.documentName === "string" &&
    value.documentName.trim().length > 0 &&
    isNullableString(value.documentNo) &&
    isNullableString(value.fileUrl) &&
    isNullableString(value.issueDate) &&
    (value.issueDate === null ||
      Number.isFinite(Date.parse(value.issueDate))) &&
    isNullableString(value.expiryDate) &&
    (value.expiryDate === null ||
      Number.isFinite(Date.parse(value.expiryDate))) &&
    typeof value.status === "string" &&
    COA_STATUSES.has(value.status as CoaDocument["status"]) &&
    typeof value.createdAt === "string" &&
    Number.isFinite(Date.parse(value.createdAt)) &&
    typeof value.updatedAt === "string" &&
    Number.isFinite(Date.parse(value.updatedAt))
  );
}

function isCoaDocumentsPage(
  value: unknown,
): value is PaginatedData<CoaDocument> {
  if (!isPaginatedData(value)) return false;
  const ids = new Set<string>();
  return value.data.every((document) => {
    if (!isCoaDocument(document) || ids.has(document.id)) return false;
    ids.add(document.id);
    return true;
  });
}

async function readCoaDocument(
  response: Response,
  operation: string,
): Promise<CoaDocument> {
  return readApiResponse(response, operation, isCoaDocument);
}

function coaUrl(rawMaterialId: string, coaId?: string) {
  const materialPath = encodeURIComponent(rawMaterialId);
  return coaId === undefined
    ? `${API_BASE_URL}/raw-materials/${materialPath}/coa`
    : `${API_BASE_URL}/raw-materials/${materialPath}/coa/${encodeURIComponent(coaId)}`;
}

export async function getCoas(
  rawMaterialId: string,
  page = 1,
  limit = 25,
  signal?: AbortSignal,
): Promise<PaginatedData<CoaDocument>> {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  const response = await apiFetch(
    `${coaUrl(rawMaterialId)}?${query.toString()}`,
    {
      method: "GET",
      cache: "no-store",
      signal,
    },
  );

  return readApiResponse(response, "Get COA documents", isCoaDocumentsPage);
}

export async function createCoa(
  rawMaterialId: string,
  data: CreateCoaData,
): Promise<CoaDocument> {
  const response = await apiFetch(coaUrl(rawMaterialId), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  return readCoaDocument(response, "Create COA");
}

export async function updateCoa(
  rawMaterialId: string,
  coaId: string,
  data: UpdateCoaData,
): Promise<CoaDocument> {
  const response = await apiFetch(coaUrl(rawMaterialId, coaId), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });

  return readCoaDocument(response, "Update COA details");
}

export async function uploadCoaFile(
  rawMaterialId: string,
  coaId: string,
  file: File,
): Promise<CoaDocument> {
  const body = new FormData();
  body.append("file", file);

  const response = await apiFetch(`${coaUrl(rawMaterialId, coaId)}/file`, {
    method: "POST",
    body,
  });

  return readCoaDocument(response, "Upload COA file");
}

export async function updateCoaStatus(
  rawMaterialId: string,
  coaId: string,
  status: "PENDING" | "APPROVED" | "REJECTED",
): Promise<CoaDocument> {
  const response = await apiFetch(`${coaUrl(rawMaterialId, coaId)}/status`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ status }),
  });

  return readCoaDocument(response, "Update COA status");
}

export async function deleteCoa(
  rawMaterialId: string,
  coaId: string,
): Promise<void> {
  const response = await apiFetch(coaUrl(rawMaterialId, coaId), {
    method: "DELETE",
  });

  await assertApiSuccess(response, "Delete COA");
}
