import { Transform } from "class-transformer";
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
} from "class-validator";

const emptyDateToUndefined = ({ value }: { value: unknown }) =>
  value === "" ? undefined : value;

export class CreateCoaDto {
  @IsString()
  @IsNotEmpty()
  documentName!: string;

  @IsOptional()
  @IsString()
  documentNo?: string | null;

  @IsOptional()
  @IsString()
  fileUrl?: string | null;

  @Transform(emptyDateToUndefined)
  @IsOptional()
  @IsDateString()
  issueDate?: string | null;

  @Transform(emptyDateToUndefined)
  @IsOptional()
  @IsDateString()
  expiryDate?: string | null;
}
