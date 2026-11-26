import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length } from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class UpdateFactoryDto {
  @IsOptional()
  @Transform(trimText)
  @IsString()
  @Length(2, 160)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
