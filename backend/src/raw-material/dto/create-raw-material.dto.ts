import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsNotEmpty,
  IsNumber,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateRawMaterialDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lotNo!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  supplier!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  warehouse!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  remaining!: number;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(24)
  unit!: string;
}
