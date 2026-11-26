export type UserRole =
  | "ADMIN"
  | "RESPONSIBLE_MANAGER"
  | "QUALITY"
  | "PRODUCTION"
  | "WAREHOUSE"
  | "OPERATOR"
  | "VIEWER";

export interface AuthSession {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
}

const USER_ROLES = new Set<UserRole>([
  "ADMIN",
  "RESPONSIBLE_MANAGER",
  "QUALITY",
  "PRODUCTION",
  "WAREHOUSE",
  "OPERATOR",
  "VIEWER",
]);

export function isUserRole(value: unknown): value is UserRole {
  return typeof value === "string" && USER_ROLES.has(value as UserRole);
}

export function isAuthSession(value: unknown): value is AuthSession {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const session = value as Partial<AuthSession>;
  return (
    typeof session.id === "string" &&
    session.id.trim().length > 0 &&
    typeof session.email === "string" &&
    session.email.trim().length > 0 &&
    (typeof session.name === "string" || session.name === null) &&
    isUserRole(session.role) &&
    typeof session.isActive === "boolean" &&
    session.isActive &&
    typeof session.mustChangePassword === "boolean"
  );
}
