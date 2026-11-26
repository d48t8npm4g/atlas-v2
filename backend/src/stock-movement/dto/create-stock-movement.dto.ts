import { StockMovementType } from '../../generated/prisma/client.js';
import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateStockMovementDto {
  @IsUUID()
  idempotencyKey!: string;

  @IsEnum(StockMovementType)
  type!: StockMovementType;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity!: number;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  unit!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  referenceNo?: string | null;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(2000)
  notes?: string | null;

  @IsOptional()
  @IsDateString({ strict: true })
  movementDate?: string | null;
}
