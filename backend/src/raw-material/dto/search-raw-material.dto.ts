import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
} from '../../generated/prisma/client.js';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

const trimSearch = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const parseIntegerQuery = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const normalized = value.trim();
  return /^\d+$/.test(normalized) ? Number(normalized) : value;
};

export class SearchRawMaterialDto {
  @IsOptional()
  @Transform(trimSearch)
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Transform(trimSearch)
  @IsString()
  @MaxLength(200)
  supplier?: string;

  @IsOptional()
  @Transform(trimSearch)
  @IsString()
  @MaxLength(100)
  warehouse?: string;

  @IsOptional()
  @IsEnum(CoaStatus)
  coaStatus?: CoaStatus;

  @IsOptional()
  @IsEnum(AnalysisStatus)
  analysisStatus?: AnalysisStatus;

  @IsOptional()
  @IsEnum(MaterialReleaseStatus)
  releaseStatus?: MaterialReleaseStatus;

  @IsOptional()
  @IsIn(['EXPIRED', 'EXPIRING_SOON', 'MISSING_EXPIRY'])
  coaExpiry?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  lowStock?: string;

  @Transform(parseIntegerQuery)
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @Transform(parseIntegerQuery)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
