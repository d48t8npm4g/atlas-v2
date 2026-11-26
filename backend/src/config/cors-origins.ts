const DEFAULT_CORS_ORIGINS = 'http://localhost:3000';
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function isAllowedOrigin(
  origin: string,
  allowedOrigins: Set<string>,
): boolean {
  try {
    const parsed = new URL(origin);
    return origin === parsed.origin && allowedOrigins.has(parsed.origin);
  } catch {
    return false;
  }
}

export function parseAllowedOrigins(
  configuredOrigins: string | undefined,
  nodeEnv: string | undefined,
): Set<string> {
  const configured = configuredOrigins?.trim();

  if (nodeEnv === 'production' && !configured) {
    throw new Error('CORS_ORIGINS must be configured in production.');
  }

  const entries = (configured || DEFAULT_CORS_ORIGINS)
    .split(',')
    .map((origin) => origin.trim());

  if (entries.some((origin) => !origin)) {
    throw new Error('CORS_ORIGINS must not contain empty entries.');
  }

  const origins = new Set<string>();
  for (const entry of entries) {
    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(
        'CORS_ORIGINS entries must be valid HTTP(S) origins without credentials, paths, queries, or fragments.',
      );
    }

    const schemeSeparator = entry.indexOf('://');
    if (schemeSeparator < 0) {
      throw new Error(
        'CORS_ORIGINS entries must be valid HTTP(S) origins without credentials, paths, queries, or fragments.',
      );
    }
    const authority = entry.slice(schemeSeparator + 3).split(/[/?#]/, 1)[0];

    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      (nodeEnv === 'production' &&
        parsed.protocol !== 'https:' &&
        !LOOPBACK_HOSTS.has(parsed.hostname)) ||
      authority.includes('@') ||
      parsed.username ||
      parsed.password ||
      (parsed.pathname !== '' && parsed.pathname !== '/') ||
      entry.includes('?') ||
      entry.includes('#')
    ) {
      throw new Error(
        'CORS_ORIGINS entries must be valid HTTP(S) origins without credentials, paths, queries, or fragments.',
      );
    }

    origins.add(parsed.origin);
  }

  if (origins.size === 0) {
    throw new Error('CORS_ORIGINS must contain at least one valid origin.');
  }

  return origins;
}
