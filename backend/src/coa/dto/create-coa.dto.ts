import { Transform } from "class-transformer";
import {
  IsDateString,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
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
  @IsUrl({
    protocols: ["http", "https"],
    require_protocol: true,
    require_tld: false,
    disallow_auth: true,
  })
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
