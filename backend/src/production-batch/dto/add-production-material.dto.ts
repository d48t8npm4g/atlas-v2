import {
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
} from "class-validator";

export class AddProductionMaterialDto {
  @IsString()
  @IsNotEmpty()
  rawMaterialId!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @IsPositive()
  quantityUsed!: number;

  @IsString()
  @IsNotEmpty()
  unit!: string;
}
