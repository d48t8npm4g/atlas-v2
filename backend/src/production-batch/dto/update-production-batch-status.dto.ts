import { ProductionBatchStatus } from "../../generated/prisma/client.js";
import {
  IsEnum,
  IsNumber,
  IsOptional,
  Min,
} from "class-validator";

export class UpdateProductionBatchStatusDto {
  @IsEnum(ProductionBatchStatus)
  status!: ProductionBatchStatus;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  actualQuantity?: number | null;
}
