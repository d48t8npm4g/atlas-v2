import { IsOptional, IsString } from "class-validator";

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
  @IsString()
  coaStatus?: string;

  @IsOptional()
  @IsString()
  analysisStatus?: string;
}