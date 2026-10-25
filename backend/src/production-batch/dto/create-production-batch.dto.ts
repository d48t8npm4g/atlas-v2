export interface CreateProductionBatchDto {
    batchNo: string;
    productName: string;
    plannedQuantity?: number;
    unit?: string;
  }