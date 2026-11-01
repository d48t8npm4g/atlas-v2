import { Prisma } from "../../generated/prisma/client.js";
import { Transform } from "class-transformer";
import {
  IsDateString,
  IsObject,
  IsOptional,
  IsString,
  ValidateIf,
} from "class-validator";

const emptyDateToUndefined = ({ value }: { value: unknown }) =>
  value === "" ? undefined : value;
const isProvided = (_object: unknown, value: unknown) =>
  value !== undefined;

export class CreateAnalysisDto {
  @IsOptional()
  @IsString()
  analysisNo?: string | null;

  @IsOptional()
  @IsString()
  laboratory?: string | null;

  @IsOptional()
  @IsString()
  analyst?: string | null;

  @Transform(emptyDateToUndefined)
  @IsOptional()
  @IsDateString()
  analysisDate?: string | null;

  @IsOptional()
  @IsString()
  resultSummary?: string | null;

  @ValidateIf(isProvided)
  @IsObject()
  results?: Prisma.InputJsonValue;
}

export class UpdateAnalysisDto extends CreateAnalysisDto {}
