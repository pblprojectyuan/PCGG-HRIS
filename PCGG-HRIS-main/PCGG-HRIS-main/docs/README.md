# PCGG HRIS

This repository contains the HRIS application under `PCGG-HRIS-main/PCGG-HRIS-main`.

## Documentation

Documentation is grouped by topic under this folder:

- [System overview and current state](system/README.md)
- [Deployment guides](deployment/)
- [Security reviews](security/)
- [Product requirements](product/)
- [Architecture documentation](architecture/) — start with [the DDD modular monolith design and roadmap](architecture/DDD-MODULAR-MONOLITH.md)
- [Technical guides](guides/)
- [Setup references and agent instructions](setup/)
- [API documentation](api/)

## Run locally on Windows

Use only the fictional demo database for local development. Never use
`database/full-backup.sql`; it contains real employee data.

### Prerequisites

- Node.js 20+
- PostgreSQL 17+ and a PostgreSQL 18 `psql` client

### 1. Install the application dependencies

Open PowerShell at the repository root:

```powershell
Set-Location .\PCGG-HRIS-main\PCGG-HRIS-main
npm ci
npm ci --prefix server
```

### 2. Create and load a local demo database

Start the local PostgreSQL service, then run these commands from the application
directory. Change `postgres` if your local PostgreSQL account differs.

```powershell
psql -U postgres -c "CREATE DATABASE pcgg_hris;"
psql -U postgres -d pcgg_hris -f .\database\pcgg_hris_dummy.sql
```

Create `PCGG-HRIS-main\PCGG-HRIS-main\.env` with local-only values:

```dotenv
DATABASE_URL=postgresql://postgres:YOUR_LOCAL_PASSWORD@localhost:5432/pcgg_hris
JWT_SECRET=replace-with-a-long-random-local-development-secret
APP_URL=http://localhost:3000
PORT=3001
NODE_ENV=development
```

The backend applies its idempotent startup migrations when it connects. The
database dump and its login accounts are for local demo use only.

### 3. Start the backend and frontend

In the first PowerShell window, still in the application directory:

```powershell
npm run dev --prefix server
```

In a second PowerShell window, from the same directory:

```powershell
npm run dev -- --host 127.0.0.1
```

Open [http://localhost:3000](http://localhost:3000). The Vite development
server proxies `/api` requests to the backend at `http://localhost:3001`.
Sign in with one of the fictional accounts listed in
[the demo database guide](setup/DATABASE-DEMO-DATA.md).
