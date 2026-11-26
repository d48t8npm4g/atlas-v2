import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';

export class CreateProductionBatchDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  batchNo!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  productName!: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsPositive()
  plannedQuantity?: number | null;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  unit?: string | null;

  @IsOptional()
  @IsUUID()
  productionLineId?: string | null;
}
