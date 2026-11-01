import { SetMetadata } from "@nestjs/common";
import { UserRole } from "../generated/prisma/client.js";

export const REQUIRED_ROLES_KEY = "requiredRoles";

export const Roles = (...roles: UserRole[]) =>
  SetMetadata(REQUIRED_ROLES_KEY, roles);
