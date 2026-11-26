import {
  API_BASE_URL,
  apiFetch,
  assertApiSuccess,
  readApiResponse,
} from "@/lib/api";
import { getRawMaterialsPaginated } from "@/app/raw-materials/services/rawMaterialService";
import type { RawMaterial } from "@/app/raw-materials/types";

export type InvoiceStatus = "DRAFT" | "POSTED" | "CANCELLED";
export type Money = string | number;

export interface PurchaseInvoice {
  id: string;
  supplier: string;
  invoiceNo: string;
  invoiceDate: string;
  currency: string;
  additionalCosts: Money;
  netTotal: Money;
  taxTotal: Money;
  grandTotal: Money;
  documentName: string | null;
  status: InvoiceStatus;
  postedAt: string | null;
  cancelledAt: string | null;
  _count?: { lines: number };
}

export interface PurchaseInvoiceLineInput {
  rawMaterialId: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxRate: number;
}

export interface CreatePurchaseInvoiceInput {
  supplier: string;
  invoiceNo: string;
  invoiceDate: string;
  currency: string;
  additionalCosts: number;
  lines: PurchaseInvoiceLineInput[];
}

export interface PurchaseInvoiceList {
  data: PurchaseInvoice[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPreviousPage: boolean;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isMoney(value: unknown): value is Money {
  return (
    (typeof value === "string" && value.length > 0) ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function isInvoice(value: unknown): value is PurchaseInvoice {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.supplier === "string" &&
    typeof value.invoiceNo === "string" &&
    typeof value.invoiceDate === "string" &&
    typeof value.currency === "string" &&
    isMoney(value.additionalCosts) &&
    isMoney(value.netTotal) &&
    isMoney(value.taxTotal) &&
    isMoney(value.grandTotal) &&
    (typeof value.documentName === "string" || value.documentName === null) &&
    ["DRAFT", "POSTED", "CANCELLED"].includes(String(value.status)) &&
    (typeof value.postedAt === "string" || value.postedAt === null) &&
    (typeof value.cancelledAt === "string" || value.cancelledAt === null)
  );
}

function isInvoiceList(value: unknown): value is PurchaseInvoiceList {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.meta)) {
    return false;
  }
  const meta = value.meta;
  return (
    value.data.every(isInvoice) &&
    [meta.page, meta.limit, meta.total, meta.totalPages].every(
      (item) => typeof item === "number" && Number.isSafeInteger(item),
    ) &&
    typeof meta.hasNextPage === "boolean" &&
    typeof meta.hasPreviousPage === "boolean"
  );
}

export async function listPurchaseInvoices(
  page = 1,
): Promise<PurchaseInvoiceList> {
  const response = await apiFetch(
    `${API_BASE_URL}/purchase-invoices?page=${page}&limit=50`,
    { method: "GET", cache: "no-store" },
  );
  return readApiResponse(response, "Satın alma faturalarını getir", isInvoiceList);
}

export async function listInvoiceLots(search = ""): Promise<RawMaterial[]> {
  const result = await getRawMaterialsPaginated({
    search: search.trim() || undefined,
    page: 1,
    limit: 100,
  });
  return result.data;
}

export async function createPurchaseInvoice(
  input: CreatePurchaseInvoiceInput,
): Promise<PurchaseInvoice> {
  const response = await apiFetch(`${API_BASE_URL}/purchase-invoices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return readApiResponse(response, "Fatura taslağını kaydet", isInvoice);
}

export async function uploadPurchaseInvoiceFile(
  invoiceId: string,
  file: File,
): Promise<PurchaseInvoice> {
  const body = new FormData();
  body.append("file", file);
  const response = await apiFetch(
    `${API_BASE_URL}/purchase-invoices/${encodeURIComponent(invoiceId)}/file`,
    { method: "POST", body },
  );
  return readApiResponse(response, "Fatura dosyasını yükle", isInvoice);
}

export async function postPurchaseInvoice(
  invoiceId: string,
  idempotencyKey: string,
): Promise<PurchaseInvoice> {
  const response = await apiFetch(
    `${API_BASE_URL}/purchase-invoices/${encodeURIComponent(invoiceId)}/post`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey }),
    },
  );
  return readApiResponse(response, "Faturayı stoğa işle", isInvoice);
}

export async function cancelPurchaseInvoice(invoiceId: string): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/purchase-invoices/${encodeURIComponent(invoiceId)}/cancel`,
    { method: "POST" },
  );
  await assertApiSuccess(response, "Fatura taslağını iptal et");
}

export async function downloadPurchaseInvoiceFile(
  invoiceId: string,
  fileName: string,
): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/purchase-invoices/${encodeURIComponent(invoiceId)}/file`,
    { method: "GET", cache: "no-store" },
  );
  if (!response.ok) {
    const { formatApiError } = await import("@/lib/api");
    throw new Error(await formatApiError(response, "Fatura dosyasını indir"));
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
  } finally {
    URL.revokeObjectURL(url);
  }
}
