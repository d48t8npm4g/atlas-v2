import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  MaxLength,
} from 'class-validator';

export class AddProductionMaterialDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  rawMaterialId!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsPositive()
  quantityUsed!: number;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  unit!: string;
}
