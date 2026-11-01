import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from "class-validator";

export class CreateProductionBatchDto {
  @IsString()
  @IsNotEmpty()
  batchNo!: string;

  @IsString()
  @IsNotEmpty()
  productName!: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  plannedQuantity?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  unit?: string | null;
}
