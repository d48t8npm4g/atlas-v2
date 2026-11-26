import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class UpdateProfileDto {
  @Transform(trimText)
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;
}
