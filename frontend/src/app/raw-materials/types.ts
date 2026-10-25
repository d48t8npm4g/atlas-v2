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

  remaining: number;

  unit: string;

  coaStatus: CoaStatus;

  analysisStatus: AnalysisStatus;

  releaseStatus?: ReleaseStatus;
}