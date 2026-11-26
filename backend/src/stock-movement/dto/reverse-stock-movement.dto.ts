import { Transform } from 'class-transformer';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class ReverseStockMovementDto {
  @IsUUID()
  idempotencyKey!: string;

  @Transform(trimText)
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}
