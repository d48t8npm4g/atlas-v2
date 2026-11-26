import { Prisma } from '../../generated/prisma/client.js';
import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const emptyDateToUndefined = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;
const isProvidedNonNull = (_object: unknown, value: unknown) =>
  value !== undefined && value !== null;

export class CreateAnalysisDto {
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  analysisNo?: string | null;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(160)
  laboratory?: string | null;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  analyst?: string | null;

  @Transform(emptyDateToUndefined)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  analysisDate?: string | null;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(5000)
  resultSummary?: string | null;

  @ValidateIf(isProvidedNonNull)
  @IsObject()
  results?: Prisma.InputJsonValue | null;
}

export class UpdateAnalysisDto extends CreateAnalysisDto {}
