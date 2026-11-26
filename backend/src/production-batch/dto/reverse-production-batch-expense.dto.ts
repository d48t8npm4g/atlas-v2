import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, IsUUID, MaxLength } from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class ReverseProductionBatchExpenseDto {
  @IsUUID()
  idempotencyKey!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  sourceReference!: string;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  note!: string;
}
