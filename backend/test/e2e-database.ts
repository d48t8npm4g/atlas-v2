const APPLICATION_DATABASE = "atlas";
const E2E_DATABASE = "atlas_e2e";

export function databaseNameFromUrl(connectionUrl: string): string {
  const withoutQuery = connectionUrl.trim().split("?")[0];
  const slash = withoutQuery.lastIndexOf("/");
  if (slash === -1 || slash === withoutQuery.length - 1) {
    throw new Error("E2E_DATABASE_URL is missing a database name.");
  }
  return decodeURIComponent(withoutQuery.slice(slash + 1));
}

export function assertE2eDatabaseUrl(): string {
  const connectionUrl = process.env.E2E_DATABASE_URL?.trim();
  if (!connectionUrl) {
    throw new Error(
      "E2E_DATABASE_URL is not set. Create PostgreSQL database atlas_e2e, apply migrations to that database only, then set E2E_DATABASE_URL (not the application atlas database).",
    );
  }

  const databaseName = databaseNameFromUrl(connectionUrl);
  if (databaseName.toLowerCase() === APPLICATION_DATABASE) {
    throw new Error(
      "E2E_DATABASE_URL points at the application database atlas. Refusing to start E2E tests.",
    );
  }
  if (databaseName !== E2E_DATABASE) {
    throw new Error(
      "E2E_DATABASE_URL must use database name atlas_e2e.",
    );
  }

  process.env.DATABASE_URL = connectionUrl;
  return databaseName;
}
