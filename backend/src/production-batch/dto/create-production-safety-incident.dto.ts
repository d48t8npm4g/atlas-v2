import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import {
  ProductionSafetyIncidentType,
  ProductionSafetySeverity,
} from '../../generated/prisma/client.js';
import { trimText } from '../../shared/trim-text.js';

export class CreateProductionSafetyIncidentDto {
  @IsEnum(ProductionSafetyIncidentType)
  incidentType!: ProductionSafetyIncidentType;

  @IsEnum(ProductionSafetySeverity)
  severity!: ProductionSafetySeverity;

  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  note!: string;

  @IsOptional()
  @IsDateString({ strict: true })
  occurredAt?: string;
}
