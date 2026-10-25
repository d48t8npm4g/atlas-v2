const INSECURE_JWT_SECRETS = new Set([
  "secret",
  "changeme",
  "password",
  "jwt_secret",
  "your-secret-here",
]);

const JWT_SECRET_INVALID_MESSAGE = "JWT_SECRET is missing or invalid";

function readJwtSecretCandidate(): string | undefined {
  const raw = process.env.JWT_SECRET;
  if (raw === undefined) {
    return undefined;
  }
  return raw.trim();
}

function isJwtSecretValid(value: string): boolean {
  if (value.length < 32) {
    return false;
  }
  return !INSECURE_JWT_SECRETS.has(value.toLowerCase());
}

export function getJwtSecret(): string {
  const value = readJwtSecretCandidate();
  if (!value || !isJwtSecretValid(value)) {
    throw new Error(JWT_SECRET_INVALID_MESSAGE);
  }
  return value;
}

export function assertJwtSecret(): void {
  getJwtSecret();
}
