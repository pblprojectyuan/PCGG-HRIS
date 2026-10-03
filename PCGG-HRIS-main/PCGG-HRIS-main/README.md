# PCGG HRIS — Developer Handover Guide

> **Presidential Commission on Good Government (PCGG)**  
> Human Resource Information System · Version 2.0

---

## Table of Contents

1. [Project Overview](#1-project-overview)
2. [Tech Stack](#2-tech-stack)
3. [Prerequisites](#3-prerequisites)
4. [Quick Start](#4-quick-start)
5. [Project Structure](#5-project-structure)
6. [Environment Variables](#6-environment-variables)
7. [Database Setup](#7-database-setup)
8. [Available Scripts](#8-available-scripts)
9. [Key Features / Modules](#9-key-features--modules)
10. [API Overview](#10-api-overview)
11. [Deployment (Render)](#11-deployment-render)
12. [Common Issues & Troubleshooting](#12-common-issues--troubleshooting)

---

## 1. Project Overview

PCGG HRIS is a full-stack web application for managing the complete HR lifecycle of PCGG-CDO employees. It handles:

- Employee records and personal data sheets (PDS)
- Attendance tracking (including biometric import from ZKTeco devices)
- Leave, overtime, CTO, and pass-slip management
- Payroll computation with salary grade system
- DTR corrections, shift management, and WFH tracking
- Documents, SALN (Statement of Assets, Liabilities and Net Worth), licenses
- Promotions, training, and employment history
- Admin tools: audit trail, announcements, role-based access control
- MFA (TOTP authenticator), email verification, password reset

---

## 2. Tech Stack

| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18, React Router v6, Chart.js, Vite 5 |
| **Backend** | Node.js 20, Express.js 4 |
| **Database** | PostgreSQL 15 / 17 |
| **Auth** | JWT (jsonwebtoken) + bcrypt + TOTP MFA (speakeasy) |
| **Email** | Nodemailer (SMTP) |
| **File uploads** | Multer |
| **Security** | Helmet, express-rate-limit, CORS |
| **Deployment** | Render (Blueprint via `render.yaml`) |

---

## 3. Prerequisites

Before you start, make sure you have the following installed:

| Tool | Version | Notes |
|------|---------|-------|
| **Node.js** | 20.x | Use the version in `.node-version` |
| **npm** | 10.x | Comes with Node.js 20 |
| **PostgreSQL** | 15 or 17 | Local server must be running |
| **Git** | Any recent | For cloning the repo |

> **Recommended:** Use [nvm-windows](https://github.com/coreybutler/nvm-windows) or [fnm](https://github.com/Schniz/fnm) to manage Node versions.

---

## 4. Quick Start

Follow these steps in order to get the app running locally in under 10 minutes.

### Step 1 — Clone the repository

```bash
git clone https://github.com/ZEELAPA/PCGG-HRIS.git
cd PCGG-HRIS
```

### Step 2 — Install root dependencies (frontend)

```bash
npm install
```

### Step 3 — Install server dependencies

```bash
npm install --prefix server
```

### Step 4 — Configure environment variables

```bash
# Copy the example file and fill in your values
copy .env.example .env
```

Open `.env` and set at minimum:

```env
DATABASE_URL=postgresql://postgres:yourpassword@localhost:5432/pcgg_hris
JWT_SECRET=<generate a random 64-char hex string>
PORT=3000
APP_URL=http://localhost:3000
```

> See [Section 6](#6-environment-variables) for the full list.

### Step 5 — Set up the database

```bash
# Create the database
psql -U postgres -c "CREATE DATABASE pcgg_hris;"

# Import the dummy data
psql -U postgres -d pcgg_hris -f database/pcgg_hris_dummy.sql
```

> See [Section 7](#7-database-setup) for more options.

### Step 6 — Run the development servers

Open **two terminal windows**:

**Terminal 1 — Backend API:**
```bash
node server/index.js
# Runs on http://localhost:3000
```

**Terminal 2 — Frontend (Vite):**
```bash
npm run dev
# Runs on http://localhost:5173
```

Open your browser at **http://localhost:5173**

**Default login:**
| Role | Username | Password |
|------|----------|----------|
| Admin | `admin` | `Admin@1234` |

---

## 5. Project Structure

```
PCGG-HRIS/
│
├── .env.example              # Template for environment variables
├── .gitignore
├── index.html                # Vite HTML entry point
├── package.json              # Frontend dependencies (React, Vite)
├── vite.config.js            # Vite config — dev proxy to :3000, host 0.0.0.0
├── render.yaml               # Render Blueprint for one-click cloud deploy
│
├── database/
│   ├── pcgg_hris_dummy.sql   # ✅ Ready-to-import demo database
│   └── README.md             # Import instructions
│
├── public/                   # Static assets (served by Vite)
│   ├── pcgg-logo.png
│   ├── building.jpg
│   └── zkteco_sample_export.xlsx   # Sample biometric export file
│
├── src/                      # React frontend source
│   ├── main.jsx              # App entry point
│   ├── App.jsx               # Router configuration + protected routes
│   ├── index.css             # Global styles + design system
│   ├── components/           # Reusable UI components
│   │   ├── Sidebar.jsx       # Navigation sidebar
│   │   ├── Layout.jsx        # Page wrapper with sidebar
│   │   ├── Pagination.jsx    # Reusable paginator
│   │   ├── Icons.jsx         # Icon library (SVG)
│   │   ├── PageGuide.jsx     # In-app help/guide overlay
│   │   ├── AppModals.jsx     # Global modal system
│   │   ├── EmployeeSelect.jsx
│   │   └── WhatsNewNotification.jsx
│   ├── context/
│   │   ├── AuthContext.jsx   # JWT auth state (login, logout, user info)
│   │   └── DataContext.jsx   # Shared data cache
│   ├── data/
│   │   ├── db.json           # Static reference data (positions, etc.)
│   │   └── guideContent.json # Page guide content
│   ├── utils/
│   │   ├── api.js            # Axios wrapper with auth headers
│   │   ├── payrollEngine.js  # Client-side payroll computation logic
│   │   ├── printTemplates.js # Print/export HTML templates
│   │   ├── guideContent.json # Guide content data
│   │   └── guideStorage.js   # Guide state persistence
│   └── pages/                # One folder per module (see Section 9)
│
├── server/                   # Express backend
│   ├── index.js              # ✅ Server entry point
│   ├── db.js                 # PostgreSQL connection pool (pg)
│   ├── package.json          # Backend dependencies
│   ├── init-tables.js        # Creates all DB tables from scratch
│   ├── seed.js               # Basic seed data
│   ├── seed-salary-grade.js  # Salary grade table seeder
│   ├── seed-presentation-data.js  # Rich demo data seeder
│   ├── clean-and-reseed.js   # Wipe + reseed everything
│   ├── run-migration.js      # Migration runner
│   ├── apply-mfa-migration.js
│   ├── middleware/
│   │   ├── auth.js           # JWT verify middleware
│   │   ├── access.js         # Role-based access control
│   │   └── validate.js       # Request validation helpers
│   ├── routes/               # One file per API resource (see Section 10)
│   ├── migrations/           # Incremental SQL migration files
│   └── utils/
│       ├── auth-helpers.js
│       ├── email.js          # Nodemailer email sender
│       ├── mfa.js            # TOTP helpers
│       ├── payroll-validation-setup.js
│       ├── generate-rollback-report.js
│       ├── seed-employment-history.js
│       ├── system-audit.js
│       ├── wfh-attendance.js
│       └── generate-biometric-sample.js
│
└── docs/
    └── Three-Layer-Network-Architecture-Guide.md
```

---

## 6. Environment Variables

All variables go in the `.env` file at the project root. **Never commit `.env`** — it's excluded by `.gitignore`.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DATABASE_URL` | ✅ | — | Full PostgreSQL connection string |
| `DATABASE_SSL` | — | `false` | Set to `true` for managed DBs (Render/Neon/Supabase) |
| `JWT_SECRET` | ✅ | — | Random 64+ char string. Generate: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `PORT` | — | `3000` | API server port (Render sets this automatically) |
| `APP_URL` | ✅ | `http://localhost:3000` | Public URL of the app; used for CORS + email links |
| `FORCE_HTTPS` | — | `false` | Set to `true` in production to redirect HTTP→HTTPS |
| `CORS_ORIGINS` | — | — | Extra origins allowed by CORS (comma-separated) |
| `MFA_ISSUER` | — | `PCGG HRIS` | Label shown in authenticator apps |
| `SMTP_USER` | — | — | Gmail address for sending emails |
| `SMTP_PASS` | — | — | Gmail App Password (not your normal password) |
| `VITE_API_BASE` | — | — | Only needed if API is on a different origin than the SPA |

### Generating a Gmail App Password for SMTP

1. Enable 2-Step Verification on the Gmail account
2. Go to **Google Account → Security → App passwords**
3. Create an App Password for "Mail"
4. Use that 16-char password as `SMTP_PASS`

---

## 7. Database Setup

### Option A — Import the Dummy Database (Recommended for new devs)

```bash
psql -U postgres -c "CREATE DATABASE pcgg_hris;"
psql -U postgres -d pcgg_hris -f database/pcgg_hris_dummy.sql
```

This gives you a fully populated database with demo employees, payroll records, shifts, leaves, etc.

### Option B — Fresh Database with Seed Data

```bash
psql -U postgres -c "CREATE DATABASE pcgg_hris;"
# Initialize all tables:
node server/init-tables.js
# Seed salary grades (required first):
node server/seed-salary-grade.js
# Basic employee seed:
node server/seed.js
```

### Option C — Full Reset

```bash
node server/clean-and-reseed.js
```

This drops and recreates everything from scratch.

### Running Migrations

If the database schema needs to be updated:

```bash
node server/run-migration.js
```

Migration SQL files live in `server/migrations/` and are applied in order.

---

## 8. Available Scripts

### Root (Frontend)

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Vite dev server on port 5173 with hot reload |
| `npm run build` | Build React SPA into `dist/` for production |
| `npm run preview` | Preview the production build locally |

### Server (Backend) — run from `server/` or use `--prefix server`

| Command | Description |
|---------|-------------|
| `npm start` | Start the API server |
| `npm run dev` | Start with `--watch` (auto-restart on file change) |
| `npm run init-db` | Create all database tables |
| `npm run seed` | Run basic seed data |
| `npm run setup` | Init tables + seed (combined) |
| `npm run migrate` | Run pending SQL migrations |

### Batch Scripts (Windows convenience wrappers)

| File | Description |
|------|-------------|
| `START-SERVER.bat` | Start the Express API server |
| `START-SERVER-DEV.bat` | Start the API server in dev (watch) mode |
| `EXPORT-DATABASE.bat` | Dump the local DB to a `.sql` file |
| `IMPORT-DATABASE.bat` | Import a `.sql` dump into the local DB |
| `SEED-PRESENTATION-DATA.bat` | Seed rich demo/presentation data |

---

## 9. Key Features / Modules

| Module | Location | Description |
|--------|----------|-------------|
| **Dashboard** | `src/pages/Dashboard.jsx` | KPI charts, employee stats, quick links |
| **Employees** | `src/pages/employees/` | Employee list, profiles, PDS (CS Form 212) |
| **Attendance** | `src/pages/attendance/` | DTR, biometric import (ZKTeco XLSX), WFH |
| **Leave** | `src/pages/leave/` | Leave applications, approval workflow, balances |
| **Overtime** | `src/pages/overtime/` | OT requests and approvals |
| **CTO** | `src/pages/cto/` | Compensatory Time-Off management |
| **Pass Slips** | `src/pages/pass-slips/` | Official/Personal pass-slip requests |
| **Shifts** | `src/pages/shifts/` | Shift definitions + employee assignments, flexi |
| **Payroll** | `src/pages/payroll/` | Payroll computation with salary grade system |
| **Deductions** | `src/pages/deductions/` | GSIS, PhilHealth, Pag-IBIG, BIR deductions |
| **Earnings** | `src/pages/earnings/` | Allowances and additional earnings |
| **Salary Grades** | `src/pages/settings/` | PH Gov salary grade table management |
| **Tax** | `src/pages/tax/` | Tax distributions and BIR reporting |
| **SALN** | `src/pages/saln/` | Statement of Assets, Liabilities, Net Worth |
| **Documents** | `src/pages/documents/` | File upload/download per employee |
| **Licenses** | `src/pages/licenses/` | PRC and other professional licenses |
| **Promotions** | `src/pages/promotions/` | Promotion analytics and tracking |
| **Training** | `src/pages/training/` | Training records and certifications |
| **Cases** | `src/pages/cases/` | Administrative cases |
| **Communications** | `src/pages/communications/` | Announcements and bulletin board |
| **Audit Trail** | `src/pages/AuditTrail.jsx` | Full action log for all data changes |
| **Reports** | `src/pages/reports/` | Exportable HR reports |
| **Onboarding** | `src/pages/onboarding/` | New employee onboarding checklist |
| **Account Security** | `src/pages/AccountSecurity.jsx` | MFA setup, password change |

---

## 10. API Overview

All API endpoints are prefixed with `/api`. The server serves the built React SPA from `dist/` in production.

| Route File | Base Path | Description |
|-----------|-----------|-------------|
| `auth.js` | `/api/auth` | Login, logout, register, JWT refresh |
| `auth-mfa.js` | `/api/auth/mfa` | MFA enable/disable, TOTP verify |
| `employees.js` | `/api/employees` | CRUD for employee records, PDS |
| `attendance.js` | `/api/attendance` | DTR entries, biometric import |
| `leaves.js` | `/api/leaves` | Leave requests, approvals, balances |
| `overtime.js` | `/api/overtime` | Overtime requests and approvals |
| `cto.js` | `/api/cto` | Compensatory Time-Off |
| `pass-slips.js` | `/api/pass-slips` | Pass-slip requests |
| `shifts.js` | `/api/shifts` | Shift definitions and schedules |
| `shift-changes.js` | `/api/shift-changes` | Shift change requests |
| `payroll.js` | `/api/payroll` | Payroll runs and computation |
| `salary-grades.js` | `/api/salary-grades` | Salary grade table (Omnibus) |
| `deductions.js` | `/api/deductions` | Gov deductions (GSIS, PhilHealth, etc.) |
| `earnings.js` | `/api/earnings` | Additional earnings/allowances |
| `tax-distributions.js` | `/api/tax-distributions` | BIR tax data |
| `payroll-adjustments.js` | `/api/payroll-adjustments` | One-time payroll adjustments |
| `saln.js` | `/api/saln` | SALN records |
| `documents.js` | `/api/documents` | File upload/download |
| `licenses.js` | `/api/licenses` | Professional license records |
| `promotions.js` | `/api/promotions` | Promotion tracking |
| `training.js` | `/api/training` | Training records |
| `administrative-cases.js` | `/api/administrative-cases` | Case management |
| `dtr-corrections.js` | `/api/dtr-corrections` | DTR correction requests |
| `departments.js` | `/api/departments` | Department list |
| `positions.js` | `/api/positions` | Position/job title management |
| `holidays.js` | `/api/holidays` | Official holiday calendar |
| `announcements.js` | `/api/announcements` | Bulletin board |
| `reports.js` | `/api/reports` | Report generation endpoints |
| `audit-trail.js` | `/api/audit-trail` | Audit log query |
| `employment-history.js` | `/api/employment-history` | Employment history per employee |
| `biometric-import.js` | `/api/biometric-import` | ZKTeco XLSX import |
| `migration.js` | `/api/migration` | DB migration management |

### Authentication

All protected routes require the `Authorization: Bearer <token>` header. The JWT is obtained from `POST /api/auth/login`.

---

## 10a. CrossChex Cloud / Anviz FaceDeep 3 Attendance Integration

Attendance punches captured by the **Anviz FaceDeep 3** face-recognition terminal sync to **CrossChex Cloud**, then reach HRIS two ways (hybrid — use both):

| Path | Mechanism | Requirement |
|------|-----------|-------------|
| **Push** | CrossChex webhook → `POST /api/integrations/crosschex/webhook` | Public HTTPS URL + `CROSSCHEX_WEBHOOK_SECRET` |
| **Pull** | Scheduled poll of the `attendance.record/getrecord` API | `CROSSCHEX_ENABLED=true` + `CROSSCHEX_API_KEY`/`CROSSCHEX_API_SECRET` |

Raw punches are stored in `biometric_punches` (deduplicated on device SN + work number + timestamp), resolved to employees via **`employees.biometric_id` = CrossChex work number**, and rolled into the `attendance` table: earliest punch → `time_in`, latest punch → `time_out`, Asia/Manila date, shift-aware status. Rows appear with `source = 'CrossChex FaceDeep 3'` and feed payroll through the existing recalculation queue.

### Setup

1. **Link employees** — set each employee's *Biometric ID* (Employee Profile) to the work number enrolled on the FaceDeep 3 / CrossChex.
2. **CrossChex account** — enable *Settings → Developer mode* to get `api_key`/`api_secret`; confirm your regional API host (`api.ap.` expected for PH).
3. **Configure `.env`** — see the CrossChex block in `.env.example`.
4. **Webhook** — in CrossChex, point the webhook at `https://<your-app>/api/integrations/crosschex/webhook?secret=<CROSSCHEX_WEBHOOK_SECRET>`.
5. **Verify** — `GET /api/integrations/crosschex/status` shows poll/webhook health.

### Admin endpoints (HR roles)

| Endpoint | Purpose |
|----------|---------|
| `POST /api/integrations/crosschex/sync` | Manual fetch/backfill `{begin_time, end_time}` |
| `GET /api/integrations/crosschex/status` | Sync state, failures, punches today, unmapped count |
| `GET /api/integrations/crosschex/unmapped` | Work numbers with punches but no employee match |
| `POST /api/integrations/crosschex/unmapped/:workno/resolve` | `{emp_id}` — links workno, backfills attendance |

Unmapped punches are stored (not lost) and appear in `/unmapped` until resolved. Every webhook body is captured in `crosschex_webhook_log` for payload verification. If a CrossChex punch lands on a day already recorded by another source (manual, WFH, ZKTeco), only missing fields are merged and a `CROSSCHEX_SOURCE_CONFLICT` entry is written to the audit trail for HR review via DTR Corrections.

---

## 11. Deployment (Render)

The app is pre-configured for deployment on [Render](https://render.com) using the Blueprint in `render.yaml`.

### One-Click Deploy

1. Push this repo to GitHub
2. Go to [Render Dashboard](https://dashboard.render.com)
3. Click **New +** → **Blueprint**
4. Connect your GitHub repo
5. Render reads `render.yaml` and provisions:
   - A **Web Service** (Node.js — builds React + runs Express)
   - A **PostgreSQL database** (free tier)

### Post-Deploy Configuration

After the first deploy, set these environment variables in the Render dashboard:

| Variable | Value |
|----------|-------|
| `APP_URL` | Your live URL, e.g. `https://pcgg-hris.onrender.com` |
| `SMTP_USER` | Gmail address for email features |
| `SMTP_PASS` | Gmail App Password |

### Important Notes

- **Free PostgreSQL** on Render expires after ~30 days — upgrade to a paid plan for production
- **File uploads** (documents, credentials) are stored in `server/uploads/`. On Render's free tier, these are lost on redeploy. Add a **Disk** (paid plan) and mount it at `/opt/render/project/src/server/uploads` — see commented block in `render.yaml`
- The build command installs devDependencies to make Vite available during build: `npm install --include=dev && npm run build && npm install --prefix server`

---

## 12. Common Issues & Troubleshooting

### `ECONNREFUSED` — Cannot connect to database

- Make sure PostgreSQL is running: `Get-Service postgresql*` (Windows) or `sudo systemctl status postgresql` (Linux)
- Verify your `DATABASE_URL` in `.env` matches your local Postgres credentials
- Default PostgreSQL port is `5432`

### `JWT_SECRET is not defined`

- Make sure `.env` exists at the **project root** (not inside `server/`)
- The server loads it from `../.env` relative to `server/index.js`

### Frontend shows API errors in development

- Make sure the **backend server is running** on port 3000
- Vite proxies `/api` requests to `localhost:3000` (configured in `vite.config.js`)
- If you changed the PORT, update it in both `.env` and `vite.config.js`

### Biometric import fails

- Use the ZKTeco XLSX export format. A sample file is in `public/zkteco_sample_export.xlsx`
- Dates must be in `YYYY-MM-DD` format; times in `HH:MM:SS`

### Email features not working (password reset, verification)

- Requires `SMTP_USER` and `SMTP_PASS` to be set in `.env`
- Gmail requires a 16-character **App Password** (see Section 6)
- If not configured, email features silently fail but other app features work fine

### Port 3000 already in use

```bash
# Find and kill the process using port 3000
netstat -ano | findstr :3000
taskkill /PID <pid> /F
```

### `node_modules` issues

```bash
# Clean install
Remove-Item -Recurse -Force node_modules
Remove-Item -Recurse -Force server/node_modules
npm install
npm install --prefix server
```

---

## Contact / Handover

This project was developed for the **Presidential Commission on Good Government (PCGG)**.

For questions about the codebase or architecture, refer to:
- [`docs/Three-Layer-Network-Architecture-Guide.md`](docs/Three-Layer-Network-Architecture-Guide.md) — Network deployment architecture
- [`render.yaml`](render.yaml) — Cloud deployment configuration
- [`server/migrations/`](server/migrations/) — Full history of database schema changes

---

*Last updated: August 2026*
