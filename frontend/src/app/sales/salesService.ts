import {
  API_BASE_URL,
  apiFetch,
  assertApiSuccess,
  readApiResponse,
} from "@/lib/api";

type Money = string | number;
export type SalesInvoiceStatus = "DRAFT" | "POSTED" | "CANCELLED";

export interface AvailableFinishedProductLot {
  id: string;
  lotNo: string;
  productName: string;
  unit: string;
  qualityStatus: "AVAILABLE";
  availableQuantity: number;
}

export interface SalesInvoiceLineInput {
  finishedProductLotId: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  taxRate: number;
}

export interface SalesInvoiceInput {
  invoiceNo: string;
  customerName: string;
  customerTaxId?: string;
  customerEmail?: string;
  invoiceDate: string;
  currency: string;
  lines: SalesInvoiceLineInput[];
}

export interface SalesInvoiceLine {
  id: string;
  finishedProductLotId: string;
  quantity: number;
  unit: string;
  unitPrice: Money;
  taxRate: Money;
  netAmount: Money;
  taxAmount: Money;
  finishedProductLot: {
    id: string;
    lotNo: string;
    productName: string;
    unit: string;
  };
  stockMovement?: {
    id: string;
    movementType: "SALE";
    quantity: number;
    balanceBefore: number;
    balanceAfter: number;
    createdAt: string;
  } | null;
  returnLines?: { id: string; quantity: number }[];
}

export interface SalesReturn {
  id: string;
  note: string;
  netTotal: Money;
  taxTotal: Money;
  grandTotal: Money;
  createdAt: string;
}

export interface SalesInvoice {
  id: string;
  invoiceNo: string;
  customerName: string;
  customerTaxId: string | null;
  customerEmail: string | null;
  invoiceDate: string;
  currency: string;
  netTotal: Money;
  taxTotal: Money;
  grandTotal: Money;
  status: SalesInvoiceStatus;
  postedAt: string | null;
  cancelledAt: string | null;
  lines?: SalesInvoiceLine[];
  returns?: SalesReturn[];
  _count?: { lines: number; returns: number };
}

export interface SalesInvoiceList {
  data: SalesInvoice[];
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

function isAvailableLot(value: unknown): value is AvailableFinishedProductLot {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.lotNo === "string" &&
    typeof value.productName === "string" &&
    typeof value.unit === "string" &&
    value.qualityStatus === "AVAILABLE" &&
    typeof value.availableQuantity === "number" &&
    Number.isFinite(value.availableQuantity) &&
    value.availableQuantity > 0
  );
}

function isInvoiceLine(value: unknown): value is SalesInvoiceLine {
  if (!isRecord(value) || !isRecord(value.finishedProductLot)) return false;
  const lot = value.finishedProductLot;
  const movement = value.stockMovement;
  return (
    typeof value.id === "string" &&
    typeof value.finishedProductLotId === "string" &&
    typeof value.quantity === "number" &&
    Number.isFinite(value.quantity) &&
    typeof value.unit === "string" &&
    isMoney(value.unitPrice) &&
    isMoney(value.taxRate) &&
    isMoney(value.netAmount) &&
    isMoney(value.taxAmount) &&
    typeof lot.id === "string" &&
    typeof lot.lotNo === "string" &&
    typeof lot.productName === "string" &&
    typeof lot.unit === "string" &&
    (value.returnLines === undefined ||
      (Array.isArray(value.returnLines) &&
        value.returnLines.every(
          (line) =>
            isRecord(line) &&
            typeof line.id === "string" &&
            typeof line.quantity === "number" &&
            Number.isFinite(line.quantity),
        ))) &&
    (movement === undefined ||
      movement === null ||
      (isRecord(movement) &&
        typeof movement.id === "string" &&
        movement.movementType === "SALE" &&
        typeof movement.quantity === "number" &&
        typeof movement.balanceBefore === "number" &&
        typeof movement.balanceAfter === "number" &&
        typeof movement.createdAt === "string"))
  );
}

function isSalesInvoice(value: unknown): value is SalesInvoice {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.invoiceNo === "string" &&
    typeof value.customerName === "string" &&
    (typeof value.customerTaxId === "string" || value.customerTaxId === null) &&
    (typeof value.customerEmail === "string" || value.customerEmail === null) &&
    typeof value.invoiceDate === "string" &&
    typeof value.currency === "string" &&
    isMoney(value.netTotal) &&
    isMoney(value.taxTotal) &&
    isMoney(value.grandTotal) &&
    ["DRAFT", "POSTED", "CANCELLED"].includes(String(value.status)) &&
    (typeof value.postedAt === "string" || value.postedAt === null) &&
    (typeof value.cancelledAt === "string" || value.cancelledAt === null) &&
    (value.lines === undefined ||
      (Array.isArray(value.lines) && value.lines.every(isInvoiceLine)))
  );
}

function isInvoiceList(value: unknown): value is SalesInvoiceList {
  if (!isRecord(value) || !Array.isArray(value.data) || !isRecord(value.meta)) {
    return false;
  }
  const meta = value.meta;
  return (
    value.data.every(isSalesInvoice) &&
    [meta.page, meta.limit, meta.total, meta.totalPages].every(
      (item) => typeof item === "number" && Number.isSafeInteger(item),
    ) &&
    typeof meta.hasNextPage === "boolean" &&
    typeof meta.hasPreviousPage === "boolean"
  );
}

function isAvailableLotsResponse(
  value: unknown,
): value is { data: AvailableFinishedProductLot[] } {
  return (
    isRecord(value) &&
    Array.isArray(value.data) &&
    value.data.every(isAvailableLot)
  );
}

function isSalesReturnResult(
  value: unknown,
): value is { id: string; grandTotal: Money } {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    isMoney(value.grandTotal)
  );
}

export async function listAvailableFinishedLots(): Promise<AvailableFinishedProductLot[]> {
  const response = await apiFetch(`${API_BASE_URL}/sales-invoices/available-lots`, {
    method: "GET",
    cache: "no-store",
  });
  const result = await readApiResponse(
    response,
    "Satılabilir bitmiş ürün lotlarını getir",
    isAvailableLotsResponse,
  );
  return result.data;
}

export async function listSalesInvoices(page = 1): Promise<SalesInvoiceList> {
  const response = await apiFetch(
    `${API_BASE_URL}/sales-invoices?page=${page}&limit=50`,
    { method: "GET", cache: "no-store" },
  );
  return readApiResponse(response, "Satış faturalarını getir", isInvoiceList);
}

export async function getSalesInvoice(id: string): Promise<SalesInvoice> {
  const response = await apiFetch(
    `${API_BASE_URL}/sales-invoices/${encodeURIComponent(id)}`,
    { method: "GET", cache: "no-store" },
  );
  return readApiResponse(response, "Satış faturasını aç", isSalesInvoice);
}

export async function createSalesInvoice(input: SalesInvoiceInput): Promise<SalesInvoice> {
  const response = await apiFetch(`${API_BASE_URL}/sales-invoices`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  return readApiResponse(response, "Satış taslağını kaydet", isSalesInvoice);
}

export async function updateSalesInvoice(
  id: string,
  input: SalesInvoiceInput,
): Promise<SalesInvoice> {
  const response = await apiFetch(
    `${API_BASE_URL}/sales-invoices/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  return readApiResponse(response, "Satış taslağını güncelle", isSalesInvoice);
}

export async function postSalesInvoice(
  id: string,
  idempotencyKey: string,
): Promise<SalesInvoice> {
  const response = await apiFetch(
    `${API_BASE_URL}/sales-invoices/${encodeURIComponent(id)}/post`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idempotencyKey }),
    },
  );
  return readApiResponse(response, "Satışı kesinleştir ve stoktan düş", isSalesInvoice);
}

export async function cancelSalesInvoice(id: string): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/sales-invoices/${encodeURIComponent(id)}/cancel`,
    { method: "POST" },
  );
  await assertApiSuccess(response, "Satış taslağını iptal et");
}

export async function createSalesReturn(
  id: string,
  body: {
    idempotencyKey: string;
    note: string;
    lines: { salesInvoiceLineId: string; quantity: number }[];
  },
): Promise<{ id: string; grandTotal: Money }> {
  const response = await apiFetch(
    `${API_BASE_URL}/sales-invoices/${encodeURIComponent(id)}/returns`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
  );
  return readApiResponse(response, "Satış iadesini kaydet", isSalesReturnResult);
}
