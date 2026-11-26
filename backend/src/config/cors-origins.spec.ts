import { parseAllowedOrigins } from './cors-origins.js';

describe('parseAllowedOrigins', () => {
  it('defaults to the local frontend outside production', () => {
    expect(parseAllowedOrigins(undefined, 'development')).toEqual(
      new Set(['http://localhost:3000']),
    );
  });

  it('requires an explicit allowlist in production', () => {
    expect(() => parseAllowedOrigins(undefined, 'production')).toThrow(
      'CORS_ORIGINS must be configured in production.',
    );
    expect(() => parseAllowedOrigins('  ', 'production')).toThrow(
      'CORS_ORIGINS must be configured in production.',
    );
  });

  it('trims entries, normalizes origins, and removes duplicates', () => {
    expect(
      parseAllowedOrigins(
        ' https://atlas.example.test/ ,https://atlas.example.test:443 ',
        'production',
      ),
    ).toEqual(new Set(['https://atlas.example.test']));
  });

  it.each([
    'https://user:pass@atlas.example.test',
    'https://atlas.example.test/app',
    'https://atlas.example.test?mode=1',
    'https://atlas.example.test#section',
    'ftp://atlas.example.test',
    'http://atlas.example.test',
  ])('rejects an invalid or unsafe production origin: %s', (origin) => {
    expect(() => parseAllowedOrigins(origin, 'production')).toThrow(
      'CORS_ORIGINS entries must be valid HTTP(S) origins without credentials, paths, queries, or fragments.',
    );
  });

  it('rejects empty entries in an origin list', () => {
    expect(() =>
      parseAllowedOrigins(',https://atlas.example.test', 'production'),
    ).toThrow('CORS_ORIGINS must not contain empty entries.');
  });

  it('allows HTTP only for production loopback origins', () => {
    expect(parseAllowedOrigins('http://localhost:3000', 'production')).toEqual(
      new Set(['http://localhost:3000']),
    );
    expect(parseAllowedOrigins('http://127.0.0.1:3000', 'production')).toEqual(
      new Set(['http://127.0.0.1:3000']),
    );
  });
});
