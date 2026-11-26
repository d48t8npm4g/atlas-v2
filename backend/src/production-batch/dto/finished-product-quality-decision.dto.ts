import { Transform } from 'class-transformer';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { FinishedProductStatus } from '../../generated/prisma/client.js';
import { trimText } from '../../shared/trim-text.js';

export class FinishedProductQualityDecisionDto {
  @IsIn([FinishedProductStatus.AVAILABLE, FinishedProductStatus.REJECTED])
  qualityStatus!: FinishedProductStatus;

  @Transform(trimText)
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  note!: string;
}
