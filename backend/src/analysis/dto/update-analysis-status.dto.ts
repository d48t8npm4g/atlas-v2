import { AnalysisStatus } from "@prisma/client";
import { IsEnum } from "class-validator";

export class UpdateAnalysisStatusDto {
  @IsEnum(AnalysisStatus)
  status!: AnalysisStatus;
}
