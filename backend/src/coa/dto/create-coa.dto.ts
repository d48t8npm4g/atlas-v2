import { Transform } from 'class-transformer';
import { trimText } from '../../shared/trim-text.js';
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  MaxLength,
} from 'class-validator';

const emptyDateToUndefined = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;
export class CreateCoaDto {
  @Transform(trimText)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  documentName!: string;

  @IsOptional()
  @Transform(trimText)
  @IsString()
  @MaxLength(120)
  documentNo?: string | null;

  @IsOptional()
  @Transform(trimText)
  @MaxLength(2048)
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
    require_tld: false,
    disallow_auth: true,
  })
  fileUrl?: string | null;

  @Transform(emptyDateToUndefined)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  issueDate?: string | null;

  @Transform(emptyDateToUndefined)
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  expiryDate?: string | null;
}
