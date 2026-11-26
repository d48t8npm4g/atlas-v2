import { Transform } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class CreateProductionLineDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  code!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  targetDurationMinutes?: number | null;
}
