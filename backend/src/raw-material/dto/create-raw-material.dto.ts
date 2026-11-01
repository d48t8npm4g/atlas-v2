import { AnalysisStatus, CoaStatus } from "../../generated/prisma/client.js";
import {
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
} from "class-validator";

export class CreateRawMaterialDto {
  @IsString()
  @IsNotEmpty()
  lotNo!: string;

  @IsString()
  @IsNotEmpty()
  name!: string;

  @IsString()
  @IsNotEmpty()
  supplier!: string;

  @IsString()
  @IsNotEmpty()
  warehouse!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  remaining!: number;

  @IsString()
  @IsNotEmpty()
  unit!: string;

  @IsEnum(CoaStatus)
  coaStatus!: CoaStatus;

  @IsEnum(AnalysisStatus)
  analysisStatus!: AnalysisStatus;
}
