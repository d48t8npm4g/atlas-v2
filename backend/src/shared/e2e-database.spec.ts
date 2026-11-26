import { afterEach, describe, expect, it } from '@jest/globals';
import {
  assertE2eDatabaseUrl,
  databaseNameFromUrl,
} from '../../test/e2e-database.js';

const originalE2eDatabaseUrl = process.env.E2E_DATABASE_URL;
const originalDatabaseUrl = process.env.DATABASE_URL;

function restoreEnvironmentVariable(
  name: 'DATABASE_URL' | 'E2E_DATABASE_URL',
  value: string | undefined,
): void {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

describe('E2E database isolation guard', () => {
  afterEach(() => {
    restoreEnvironmentVariable('E2E_DATABASE_URL', originalE2eDatabaseUrl);
    restoreEnvironmentVariable('DATABASE_URL', originalDatabaseUrl);
  });

  it('requires an E2E database URL with an explicit database name', () => {
    delete process.env.E2E_DATABASE_URL;
    expect(() => assertE2eDatabaseUrl()).toThrow(
      'E2E_DATABASE_URL is not set.',
    );

    process.env.E2E_DATABASE_URL = 'postgresql://atlas:pass@localhost:5432/';
    expect(() => assertE2eDatabaseUrl()).toThrow(
      'E2E_DATABASE_URL is missing a database name.',
    );
  });

  it('rejects the application database and all non-E2E database names', () => {
    process.env.DATABASE_URL = 'preserve-this-on-rejection';
    process.env.E2E_DATABASE_URL =
      'postgresql://atlas:pass@localhost:5432/ATLAS?schema=public';
    expect(() => assertE2eDatabaseUrl()).toThrow(
      'points at the application database atlas',
    );

    process.env.E2E_DATABASE_URL =
      'postgresql://atlas:pass@localhost:5432/atlas_other?schema=public';
    expect(() => assertE2eDatabaseUrl()).toThrow(
      'must use database name atlas_e2e',
    );
    expect(process.env.DATABASE_URL).toBe('preserve-this-on-rejection');
  });

  it('sets DATABASE_URL only after accepting the isolated atlas_e2e target', () => {
    const e2eUrl =
      'postgresql://atlas:pass@localhost:5432/atlas_e2e?schema=public';
    process.env.E2E_DATABASE_URL = e2eUrl;
    process.env.DATABASE_URL = 'preserve-this-on-rejection';

    expect(assertE2eDatabaseUrl()).toBe('atlas_e2e');
    expect(process.env.DATABASE_URL).toBe(e2eUrl);
  });

  it('extracts URL-encoded database names without including query data', () => {
    expect(
      databaseNameFromUrl(
        'postgresql://atlas:pass@localhost:5432/%61tlas_e2e?schema=public',
      ),
    ).toBe('atlas_e2e');
    expect(() => databaseNameFromUrl('postgresql://localhost:5432/')).toThrow(
      'E2E_DATABASE_URL is missing a database name.',
    );
  });
});
