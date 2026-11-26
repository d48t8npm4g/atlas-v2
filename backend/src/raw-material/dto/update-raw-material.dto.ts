import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

const isProvided = (_object: unknown, value: unknown) => value !== undefined;
export class UpdateRawMaterialDto {
  @Transform(trimText)
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lotNo?: string;

  @Transform(trimText)
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @Transform(trimText)
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  supplier?: string;

  @Transform(trimText)
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  warehouse?: string;

  @ValidateIf(isProvided)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity?: number;

  @ValidateIf(isProvided)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  remaining?: number;

  @Transform(trimText)
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  unit?: string;

  @Transform(trimText)
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  adjustmentReason?: string;
}
