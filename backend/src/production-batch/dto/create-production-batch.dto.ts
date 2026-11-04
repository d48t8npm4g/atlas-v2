import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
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
  @IsPositive()
  plannedQuantity?: number | null;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  unit?: string | null;
}
