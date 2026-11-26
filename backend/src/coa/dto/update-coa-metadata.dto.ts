import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

const emptyDateToNull = ({ value }: { value: unknown }) =>
  value === '' ? null : value;
export class UpdateCoaMetadataDto {
  @Transform(trimText)
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  documentName?: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  documentNo?: string | null;

  @Transform(emptyDateToNull)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  issueDate?: string | null;

  @Transform(emptyDateToNull)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  expiryDate?: string | null;
}
