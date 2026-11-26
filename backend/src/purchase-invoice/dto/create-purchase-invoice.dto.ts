import { Type } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class CreatePurchaseInvoiceLineDto {
  @IsUUID()
  rawMaterialId!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 6 })
  @Min(0.000001)
  quantity!: number;

  @Transform(trimText)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  unit!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 4 })
  @Min(0)
  unitPrice!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 3 })
  @Min(0)
  @Max(100)
  taxRate!: number;
}

export class CreatePurchaseInvoiceDto {
  @Transform(trimText)
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  supplier!: string;

  @Transform(trimText)
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  invoiceNo!: string;

  @Transform(trimText)
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  invoiceDate!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Matches(/^[A-Z]{3}$/)
  currency?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0)
  additionalCosts?: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => CreatePurchaseInvoiceLineDto)
  lines!: CreatePurchaseInvoiceLineDto[];
}

export class UpdatePurchaseInvoiceDto extends CreatePurchaseInvoiceDto {}

export class PostPurchaseInvoiceDto {
  @IsUUID()
  idempotencyKey!: string;
}
