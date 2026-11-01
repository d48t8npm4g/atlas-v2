import { Matches, MaxLength, MinLength } from 'class-validator';

export class ConfirmPasswordResetDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;

  @MinLength(12)
  @MaxLength(128)
  password!: string;
}
