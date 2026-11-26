import { ProductionBatchStatus } from '../../generated/prisma/client.js';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class UpdateProductionBatchStatusDto {
  @IsEnum(ProductionBatchStatus)
  status!: ProductionBatchStatus;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  actualQuantity?: number | null;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  actualQuantitySourceRef?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  actualQuantityUnit?: string;
}
