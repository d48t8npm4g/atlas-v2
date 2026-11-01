import { UserRole } from '../generated/prisma/client.js';

export type AuthUserResponse = {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
};
