import { UserRole } from '@prisma/client';

export type AuthUserResponse = {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
};
