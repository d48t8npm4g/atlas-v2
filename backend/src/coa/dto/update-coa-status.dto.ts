import { CoaStatus } from "@prisma/client";
import { IsEnum } from "class-validator";

export class UpdateCoaStatusDto {
  @IsEnum(CoaStatus)
  status!: CoaStatus;
}
