import { afterEach, describe, expect, it } from '@jest/globals';
import { assertJwtSecret, getJwtSecret } from './jwt-secret.js';

const originalJwtSecret = process.env.JWT_SECRET;
const validTestSecret = 'AtlasTestJwtSecretWithUniqueCharacters2026';

afterEach(() => {
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});

describe('JWT secret validation', () => {
  it.each([undefined, '', 'short', 'changeme'])(
    'rejects a missing or short secret',
    (secret) => {
      if (secret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = secret;

      expect(() => getJwtSecret()).toThrow('JWT_SECRET is missing or invalid');
    },
  );

  it.each([
    'a'.repeat(32),
    'ab'.repeat(16),
    'secret'.repeat(6),
    'your-secret-here'.repeat(2),
  ])('rejects an obvious repeated secret pattern', (secret) => {
    process.env.JWT_SECRET = secret;

    expect(() => getJwtSecret()).toThrow('JWT_SECRET is missing or invalid');
  });

  it('trims and returns a sufficiently long configured secret', () => {
    process.env.JWT_SECRET = `  ${validTestSecret}  `;

    expect(getJwtSecret()).toBe(validTestSecret);
  });

  it('asserts that a valid secret exists without returning it', () => {
    process.env.JWT_SECRET = validTestSecret;

    expect(assertJwtSecret()).toBeUndefined();
  });
});
