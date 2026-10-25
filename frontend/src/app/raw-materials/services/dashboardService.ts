export interface DashboardStats {
    totalMaterials: number;
    lowStock: number;
    pendingAnalysis: number;
    coaMissing: number;
  }

  const API_URL = "http://localhost:3001/raw-materials/dashboard";

  export async function getDashboardStats(): Promise<DashboardStats> {
    const response = await fetch(API_URL, {
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error("Failed to fetch dashboard stats.");
    }

    return response.json();
  }
