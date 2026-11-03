import { API_BASE_URL, apiFetch } from "@/lib/api";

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

export async function getCoas(
  rawMaterialId: string,
): Promise<CoaDocument[]> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa`,
    {
      method: "GET",
      cache: "no-store",
    },
  );

  if (!response.ok) {
    throw new Error(
      `COA documents could not be loaded. HTTP ${response.status}`,
    );
  }

  const result = await response.json();

  if (!Array.isArray(result)) {
    throw new Error("Invalid COA response format.");
  }

  return result;
}

export async function createCoa(
  rawMaterialId: string,
  data: CreateCoaData,
): Promise<CoaDocument> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
    },
  );

  if (!response.ok) {
    const text = await response.text();

    throw new Error(
      `COA could not be created. HTTP ${response.status}: ${text}`,
    );
  }

  return response.json();
}

export async function updateCoa(
  rawMaterialId: string,
  coaId: string,
  data: UpdateCoaData,
): Promise<CoaDocument> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa/${coaId}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
  );

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`COA details could not be updated. HTTP ${response.status}: ${text}`);
  }

  return response.json();
}

export async function uploadCoaFile(
  rawMaterialId: string,
  coaId: string,
  file: File,
): Promise<CoaDocument> {
  const body = new FormData();
  body.append("file", file);

  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa/${coaId}/file`,
    { method: "POST", body },
  );

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as
      | { message?: string | string[] }
      | null;
    const message = Array.isArray(payload?.message)
      ? payload.message.join(" ")
      : payload?.message;
    throw new Error(message || "COA file could not be uploaded.");
  }

  return response.json();
}

export async function updateCoaStatus(
  rawMaterialId: string,
  coaId: string,
  status: "PENDING" | "APPROVED" | "REJECTED",
): Promise<CoaDocument> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa/${coaId}/status`,
    {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ status }),
    },
  );

  if (!response.ok) {
    const text = await response.text();

    throw new Error(
      `COA status could not be updated. HTTP ${response.status}: ${text}`,
    );
  }

  return response.json();
}

export async function deleteCoa(
  rawMaterialId: string,
  coaId: string,
): Promise<void> {
  const response = await apiFetch(
    `${API_BASE_URL}/raw-materials/${rawMaterialId}/coa/${coaId}`,
    {
      method: "DELETE",
    },
  );

  if (!response.ok) {
    const text = await response.text();

    throw new Error(
      `COA could not be deleted. HTTP ${response.status}: ${text}`,
    );
  }
}
