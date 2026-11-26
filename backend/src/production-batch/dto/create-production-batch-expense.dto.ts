import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ProductionCostCategory } from '../../generated/prisma/client.js';
import { trimText } from '../../shared/trim-text.js';

export class CreateProductionBatchExpenseDto {
  @IsEnum(ProductionCostCategory)
  category!: ProductionCostCategory;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sourceReference!: string;

  @IsUUID()
  idempotencyKey!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(999999999999999)
  amount!: number;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}
