import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
} from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class CreateProductionStageDto {
  @Transform(trimText)
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(/^[a-zA-Z0-9 _-]+$/)
  stageCode!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  stageName!: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsInt()
  @Min(1)
  @Max(100000)
  targetMinutes?: number | null;
}
