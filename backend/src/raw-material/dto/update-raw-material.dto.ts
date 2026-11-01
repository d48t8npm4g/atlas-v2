import {
  IsNotEmpty,
  IsNumber,
  IsString,
  Min,
  ValidateIf,
} from "class-validator";

const isProvided = (_object: unknown, value: unknown) =>
  value !== undefined;

export class UpdateRawMaterialDto {
  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  lotNo?: string;

  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  supplier?: string;

  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  warehouse?: string;

  @ValidateIf(isProvided)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  quantity?: number;

  @ValidateIf(isProvided)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  remaining?: number;

  @ValidateIf(isProvided)
  @IsString()
  @IsNotEmpty()
  unit?: string;
}
