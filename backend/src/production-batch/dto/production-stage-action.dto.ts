import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';
import { ProductionDowntimeReason } from '../../generated/prisma/client.js';
import { trimText } from '../../shared/trim-text.js';

export class ProductionStagePauseDto {
  @IsEnum(ProductionDowntimeReason)
  downtimeReason!: ProductionDowntimeReason;

  @Transform(trimText)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}

export class ProductionStageNoteDto {
  @Transform(trimText)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
