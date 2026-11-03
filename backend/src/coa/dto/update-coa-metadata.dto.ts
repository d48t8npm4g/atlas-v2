import { Transform } from "class-transformer";
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateIf,
} from "class-validator";

const emptyDateToNull = ({ value }: { value: unknown }) =>
  value === "" ? null : value;

export class UpdateCoaMetadataDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  documentName?: string;

  @IsOptional()
  @IsString()
  documentNo?: string | null;

  @Transform(emptyDateToNull)
  @IsOptional()
  @IsDateString()
  issueDate?: string | null;

  @Transform(emptyDateToNull)
  @IsOptional()
  @IsDateString()
  expiryDate?: string | null;
}
