import { IsBoolean, IsEnum, ValidateIf } from 'class-validator';
import { UserRole } from '../../generated/prisma/client.js';

export class UpdateFactoryMembershipDto {
  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(UserRole)
  role?: UserRole;

  @ValidateIf((_object, value) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;
}
