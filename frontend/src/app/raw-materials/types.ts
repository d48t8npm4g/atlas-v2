export type CoaStatus =
  | "APPROVED"
  | "PENDING"
  | "REJECTED";

export type AnalysisStatus =
  | "WAITING"
  | "IN_PROGRESS"
  | "COMPLETED";

export type ReleaseStatus =
  | "QUARANTINE"
  | "AVAILABLE"
  | "REJECTED";

export interface RawMaterial {
  id: string;

  lotNo: string;

  name: string;

  supplier: string;

  warehouse: string;

  quantity: number;

  reserved?: number;

  remaining: number;

  unit: string;

  coaStatus: CoaStatus;

  latestCoa?: {
    status: CoaStatus;
    expiryDate: string | null;
  } | null;

  analysisStatus: AnalysisStatus;

  releaseStatus?: ReleaseStatus;
}

export interface RawMaterialProductionUsage {
  id: string;
  quantityUsed: number;
  unit: string;
  createdAt: string;
  productionBatch: {
    id: string;
    batchNo: string;
    productName: string;
    status: "PLANNED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
    completedAt: string | null;
  };
}
