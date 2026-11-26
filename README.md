# Atlas v2

Atlas is a factory operations app with a Next.js frontend and a NestJS API backed by PostgreSQL.

## Requirements

- Node.js 20.19.0 or newer (Node.js 22 recommended)
- Docker Desktop

## Daily startup

After the first-time setup, open PowerShell in the repository folder and run:

```powershell
.\start-atlas.ps1
```

The script checks that Docker Desktop's Linux Engine is running, then starts PostgreSQL, the one-shot migration service, and the API with Docker Compose; you do not need to start Atlas containers one by one. It waits for the database-aware API health check and starts the frontend if it is not already available on port `3000`. Starting a stopped frontend requires Node.js `20.19.0` or newer and `npm.cmd` on `PATH`; the script reports this before attempting to launch it. Frontend logs are written under `%TEMP%`. To rebuild the backend image after backend code changes, run `.\start-atlas.ps1 -BuildBackend`.

## First-time setup

1. Copy `backend/.env.example` to `backend/.env`.
2. Set `POSTGRES_PASSWORD`, put the same password in `DATABASE_URL`, and set `JWT_SECRET` to a random value of at least 32 characters. Keep `backend/.env` local; it is ignored by Git.
3. Create the persistent PostgreSQL volume once, then start PostgreSQL from the repository root:

   ```powershell
   docker volume create atlas_postgres_data
   docker compose -f backend/docker-compose.yml up -d postgres
   ```

   If `ATLAS_POSTGRES_DATA_VOLUME` in `backend/.env` has a different value, create that volume name instead. Existing database volumes can be selected there to preserve their data.

4. In a terminal, install backend dependencies and apply migrations:

   ```powershell
   cd backend
   npm install
   npx prisma generate
   npx prisma migrate deploy
   ```

5. Create the first administrator. The password prompt is hidden, passwords must be 12–128 characters, and the command only works while the user table is empty:

   ```powershell
   npm run admin:create
   ```

6. In a second terminal, start the API:

   ```powershell
   cd backend
   npm run start:dev
   ```

7. In a third terminal, start the frontend:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

Open [http://localhost:3000](http://localhost:3000). The API listens on port `3001`. Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` if the API is hosted at another address; it must be an absolute HTTP(S) URL without credentials, query, or fragment. Production addresses must use HTTPS except for loopback development addresses. A URL path prefix is allowed. The default is `http://localhost:3001`.
In development, the API reference is available at [http://localhost:3001/api](http://localhost:3001/api); Swagger is disabled when `NODE_ENV=production`.

To enable self-service password recovery, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` in the local `backend/.env`, and set `FRONTEND_BASE_URL` to the frontend origin only, without credentials, path, query, or fragment. Keep SMTP credentials out of Git. Production must use an HTTPS frontend URL. Without SMTP configuration, password reset requests still return the same generic response, but no email is sent.

After configuring SMTP, run `npm run mail:verify` from `backend/` to check server connectivity and authentication without sending an email.
That command does not prove message delivery. To verify delivery, submit a password reset for an active account through the app and confirm the email and reset link arrive; check spam/quarantine folders if needed. Keep this gate incomplete until the recipient confirms delivery and the link completes a password reset.

## Backend deployment with Docker Compose

The deployment profile runs the API and PostgreSQL on loopback ports. Set `DATABASE_URL_DOCKER` in `backend/.env` to connect the API container to `postgres`; URL-encode any special characters in the database password. Set `CORS_ORIGINS` to comma-separated frontend origins (origin only; no credentials, path, query, or fragment). Production remote origins must use HTTPS; loopback HTTP origins are allowed for local use. Browser mutation requests must send an allowed `Origin`; login and requests with an auth cookie are rejected if it is missing. Place a TLS reverse proxy in front of the loopback API port. Configure `TRUST_PROXY` to the exact proxy hop count or trusted proxy IP/subnet so login and password-reset rate limits use the client IP; leave it at `0` for direct connections. Atlas rejects `TRUST_PROXY=true`, wildcards, and `/0` catch-all subnets because they would trust forwarded IP values from every peer. Then start the services from the repository root:

```powershell
docker compose --env-file backend/.env --profile deployment -f backend/docker-compose.yml up --build -d api
```

The one-shot migration service applies database migrations before the API starts. The API image contains only production dependencies and stores COA attachments and supplier invoice files in the named `atlas_coa_data` and `atlas_purchase_invoice_data` volumes. Back up both volumes alongside PostgreSQL data. The API and database ports are bound to `127.0.0.1` and are not directly exposed to the network.

See [ATLAS_PROGRESS.md](ATLAS_PROGRESS.md) for completed work, verification notes, and the next items to address.

After signing in as the initial admin, use **User Management** in the sidebar to create operator, viewer, or additional admin accounts, deactivate or reactivate users, and reset another user's password. A reset invalidates their active sessions and requires them to set a new password at their next sign-in; share the temporary password through a private channel.

If the initial administrator cannot sign in and SMTP password recovery is unavailable, run `npm run admin:password:reset` from `backend/`. The command only accepts an active admin account and reads the replacement password without displaying it; do not paste passwords into chat or command arguments.

## Access roles

- **ADMIN** can read and edit records, and delete records.
- **OPERATOR** can read and perform routine stock, quality, and production operations.
- **VIEWER** can read records only.

All data APIs require a signed-in user. The service status endpoint at `http://localhost:3001/` and the database-aware health endpoint at `http://localhost:3001/health` remain public.

Sign-in limits are tracked per account and per client IP. Five incorrect passwords for one account within 15 minutes lock that account for 15 minutes. Twenty incorrect attempts from one IP in the same window throttle further invalid attempts; a shared IP lock does not block a user who enters the correct password. A successful sign-in clears that account's counter while preserving the IP counter. When using a reverse proxy, configure `TRUST_PROXY` correctly so the API sees the client IP rather than the proxy address.

## Paginated API responses

Paged list endpoints accept `page` (default `1`) and `limit` (default `25`). `page` must be a positive safe integer, and `limit` must be between `1` and `100`; malformed, repeated, fractional, or exponent-form values return HTTP `400`. The recent stock-movement endpoint accepts `limit` (default `10`) with the same 1–100 range. Search terms are trimmed and limited to 100 characters; overlong or repeated search parameters return HTTP `400` instead of being silently changed. Responses include the records in `data` and page/count details in `meta`.

The navigation quick search uses `GET /raw-materials/search?q=...` and `GET /production-batches/search?q=...`. Both endpoints return at most six current matches with only the fields needed to render the search menu; queries shorter than two characters return an empty list.

JSON request fields keep their declared types: numeric values must be JSON numbers and text values must be JSON strings. The API does not silently coerce booleans or numbers to another type.

## Purchase invoice register

`/purchases` records supplier documents in the selected factory. The API stores a supplier invoice number/date, currency, invoice file (PDF, PNG, or JPEG up to 10 MB), raw-material lot lines, unit prices, tax rates, and additional costs. Additional costs are allocated proportionally to net line amounts with exact cent balancing. Posting a draft requires its attachment and atomically adds the received quantity and an immutable `IN` stock movement for every lot line. Invoice/lot supplier and unit matching is enforced by the service and database trigger; finalized invoices and their lines cannot be edited. Drafts can be edited or cancelled. A posted invoice remains a historical purchase record; a correction document/credit note workflow is still pending. This is an internal purchase-register feature and does not issue official e-invoices.

## Build

```powershell
cd backend
npm run build

cd ../frontend
npm run build
```

## Static checks

Backend lint runs without changing files; use `npm run lint:fix` from `backend/` only when you want ESLint to apply automatic fixes. Frontend checks are `npm run lint` and `npx tsc --noEmit` from `frontend/`.

## Continuous integration

The GitHub Actions workflow at `.github/workflows/ci.yml` runs on pushes, pull requests, and manual dispatch. Its backend job uses a dedicated PostgreSQL 17 `atlas_e2e` database for migrations and API E2E tests, then runs backend lint, TypeScript, unit tests, and build. The frontend job runs lint, TypeScript, and the production build.
