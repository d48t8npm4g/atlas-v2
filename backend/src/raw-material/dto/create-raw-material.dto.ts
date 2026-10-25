export class CreateRawMaterialDto {
  lotNo!: string;
  name!: string;
  supplier!: string;
  warehouse!: string;

  quantity!: number;
  remaining!: number;
  unit!: string;

  coaStatus!: "PENDING" | "APPROVED" | "REJECTED";
  analysisStatus!: "WAITING" | "IN_PROGRESS" | "COMPLETED";
}