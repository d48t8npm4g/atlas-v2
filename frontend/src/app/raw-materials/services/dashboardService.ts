import { API_BASE_URL, apiFetch } from "@/lib/api";

export interface DashboardStats {
  totalMaterials: number;
  lowStock: number;
  pendingAnalysis: number;
  coaMissing: number;
}

const API_URL = `${API_BASE_URL}/raw-materials/dashboard`;

export async function getDashboardStats(): Promise<DashboardStats> {
  const response = await apiFetch(API_URL, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("Failed to fetch dashboard stats.");
  }

  return response.json();
}
