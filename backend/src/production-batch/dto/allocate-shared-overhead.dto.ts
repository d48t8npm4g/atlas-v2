import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsNotEmpty,
  IsNumber,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class AllocateSharedOverheadDto {
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  productionBatchIds!: string[];

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sourceReference!: string;

  @IsUUID()
  idempotencyKey!: string;

  @Type(() => Number)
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
