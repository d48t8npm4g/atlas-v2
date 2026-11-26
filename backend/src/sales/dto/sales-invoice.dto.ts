import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class SalesInvoiceLineDto {
  @IsUUID()
  finishedProductLotId!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity!: number;

  @Transform(trimText)
  @IsString()
  @Length(1, 24)
  unit!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(1_000_000_000)
  unitPrice!: number;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(100)
  taxRate!: number;
}

export class CreateSalesInvoiceDto {
  @Transform(trimText)
  @IsString()
  @Length(1, 100)
  invoiceNo!: string;

  @Transform(trimText)
  @IsString()
  @Length(1, 200)
  customerName!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(40)
  customerTaxId?: string;

  @IsOptional()
  @Transform(trimText)
  @IsEmail()
  @MaxLength(320)
  customerEmail?: string;

  @IsDateString()
  invoiceDate!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Length(3, 3)
  currency?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SalesInvoiceLineDto)
  lines!: SalesInvoiceLineDto[];
}

export class PostSalesInvoiceDto {
  @Transform(trimText)
  @IsUUID()
  idempotencyKey!: string;
}

export class SalesReturnLineDto {
  @IsUUID()
  salesInvoiceLineId!: string;

  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0.000001)
  @Max(1_000_000_000)
  quantity!: number;
}

export class CreateSalesReturnDto {
  @Transform(trimText)
  @IsUUID()
  idempotencyKey!: string;

  @Transform(trimText)
  @IsString()
  @Length(1, 500)
  note!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SalesReturnLineDto)
  lines!: SalesReturnLineDto[];
}
