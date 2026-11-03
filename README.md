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

The script starts the API and PostgreSQL with Docker Compose, waits for the database-aware API health check, and starts the frontend if it is not already available on port `3000`. Frontend logs are written under `%TEMP%`. To rebuild the backend image after backend code changes, run `.\start-atlas.ps1 -BuildBackend`.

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

5. Create the first administrator. The password prompt is hidden, and the command only works while the user table is empty:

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

Open [http://localhost:3000](http://localhost:3000). The API listens on port `3001`. Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` if the API is hosted at another address; the default is `http://localhost:3001`.

To enable self-service password recovery, set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM` in the local `backend/.env`, and set `FRONTEND_BASE_URL` to the frontend origin. Keep SMTP credentials out of Git. Production must use an HTTPS frontend URL. Without SMTP configuration, password reset requests still return the same generic response, but no email is sent.

## Backend deployment with Docker Compose

The deployment profile runs the API and PostgreSQL on loopback ports. Set `DATABASE_URL_DOCKER` in `backend/.env` to connect the API container to `postgres`; URL-encode any special characters in the database password. Set `CORS_ORIGINS` to the public HTTPS origin serving the frontend. Place a TLS reverse proxy in front of the loopback API port, then start the services from the repository root:

```powershell
docker compose --env-file backend/.env --profile deployment -f backend/docker-compose.yml up --build -d api
```

The one-shot migration service applies database migrations before the API starts. The API image contains only production dependencies and stores COA attachments in the named `atlas_coa_data` volume. Back up that volume alongside PostgreSQL data. The API and database ports are bound to `127.0.0.1` and are not directly exposed to the network.

See [ATLAS_PROGRESS.md](ATLAS_PROGRESS.md) for completed work, verification notes, and the next items to address.

After signing in as the initial admin, use **User Management** in the sidebar to create operator, viewer, or additional admin accounts, deactivate or reactivate users, and reset another user's password. A reset invalidates their active sessions and requires them to set a new password at their next sign-in; share the temporary password through a private channel.

If the initial administrator cannot sign in and SMTP password recovery is unavailable, run `npm run admin:password:reset` from `backend/`. The command only accepts an active admin account and reads the replacement password without displaying it; do not paste passwords into chat or command arguments.

## Access roles

- **ADMIN** can read and edit records, and delete records.
- **OPERATOR** can read and perform routine stock, quality, and production operations.
- **VIEWER** can read records only.

All data APIs require a signed-in user. The service status endpoint at `http://localhost:3001/` and the database-aware health endpoint at `http://localhost:3001/health` remain public.

## Build

```powershell
cd backend
npm run build

cd ../frontend
npm run build
```
