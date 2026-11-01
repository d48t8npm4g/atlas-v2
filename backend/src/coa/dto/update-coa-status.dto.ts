import { CoaStatus } from "../../generated/prisma/client.js";
import { IsEnum } from "class-validator";

export class UpdateCoaStatusDto {
  @IsEnum(CoaStatus)
  status!: CoaStatus;
}
