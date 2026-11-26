const INSECURE_JWT_SECRETS = new Set([
  'secret',
  'changeme',
  'password',
  'jwt_secret',
  'your-secret-here',
]);

const JWT_SECRET_INVALID_MESSAGE = 'JWT_SECRET is missing or invalid';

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

  const normalized = value.toLowerCase();
  if (INSECURE_JWT_SECRETS.has(normalized)) {
    return false;
  }

  for (let periodLength = 1; periodLength <= 8; periodLength += 1) {
    if (
      normalized.length % periodLength === 0 &&
      normalized
        .slice(0, periodLength)
        .repeat(normalized.length / periodLength) === normalized
    ) {
      return false;
    }
  }

  return ![...INSECURE_JWT_SECRETS].some(
    (knownWeakValue) =>
      normalized.length >= knownWeakValue.length * 2 &&
      knownWeakValue
        .repeat(Math.ceil(normalized.length / knownWeakValue.length))
        .slice(0, normalized.length) === normalized,
  );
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
