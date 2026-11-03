import {
  AnalysisStatus,
  CoaStatus,
  MaterialReleaseStatus,
} from "../../generated/prisma/client.js";
import { Type } from "class-transformer";
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from "class-validator";

export class SearchRawMaterialDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  supplier?: string;

  @IsOptional()
  @IsString()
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
  @IsIn(["EXPIRED", "EXPIRING_SOON", "MISSING_EXPIRY"])
  coaExpiry?: string;

  @IsOptional()
  @IsIn(["true", "false"])
  lowStock?: string;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @Type(() => Number)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
