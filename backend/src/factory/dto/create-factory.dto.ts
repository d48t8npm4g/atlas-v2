import { Transform } from 'class-transformer';
import { IsString, Length, Matches } from 'class-validator';
import { trimText } from '../../shared/trim-text.js';

export class CreateFactoryDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(2, 40)
  @Matches(/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/)
  code!: string;

  @Transform(trimText)
  @IsString()
  @Length(2, 160)
  name!: string;
}
