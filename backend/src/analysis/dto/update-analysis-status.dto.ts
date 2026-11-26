import { AnalysisStatus } from '../../generated/prisma/client.js';
import { IsEnum } from 'class-validator';

export class UpdateAnalysisStatusDto {
  @IsEnum(AnalysisStatus)
  status!: AnalysisStatus;
}
