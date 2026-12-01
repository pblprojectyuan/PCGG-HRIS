# Database — Dummy / Seed Data

This folder contains a ready-to-use PostgreSQL dump pre-loaded with sample data for local development and testing.

> **Dummy data only.** Every person, email and password in this dump is fictional and
> sanitised. The future production database for real PCGG employees is built
> separately from schema + reference data — never from this file. See `AGENTS.md`
> §6 "Data environments" for the rules.

## Run locally with Docker

Install and start Docker Desktop. In a terminal at the application root (the
directory containing `compose.local.yaml`), run:

```powershell
docker compose -f compose.local.yaml up --build -d
```

Open [http://localhost:3000](http://localhost:3000). The first start builds the
app and imports the dummy dump into a separate Docker volume; it may take a few
minutes. Sign in with one of the dummy accounts below. To check startup or errors:

```powershell
docker compose -f compose.local.yaml ps
docker compose -f compose.local.yaml logs -f app db
```

Stop the stack with `docker compose -f compose.local.yaml down`. The local
database and uploads remain in Docker volumes for the next start. To pick up
code changes, run the `up --build -d` command again. If port 3000 is occupied,
set `$env:LOCAL_PORT = "3001"` in PowerShell before starting and use
`http://localhost:3001`; use the same setting for subsequent Compose commands.

This is a **local demo only**: the app is bound to localhost, uses development
credentials and fictional data, and does not connect to the deployed database.
CrossChex sync is disabled and email is not configured by default. Do not use this stack for real
employee data or production. The dump is imported only when the local database
volume is first created.

### Align the dummy organization with the official list

After startup has provisioned the official offices, explicitly run:

```powershell
docker compose --env-file .env -f compose.local.yaml exec -T app node server/run-migration.js reconcile-dummy-organization.sql
```

This demo-only migration maps legacy Administration/Administrative, Finance,
Human Resources, Executive Office, Legal, and IT/Information Technology employees
to the corresponding official departments and divisions. It preserves employee
IDs and HR records, archives extra departments/divisions, and deactivates sub-units
absent from the supplied organization list. It rejects unmapped offices and seated
employees rather than guessing. Only `pcgg_hris_demo` and disposable test databases
are permitted; this is not a production migration and does not run on startup.
Refresh the browser after applying it. Archived offices stay archived on restart.

The department list names `SAG-SPD` **Special Projects Division**. The
plantilla source calls the same division **Special Projects & Investigation
Division**; reference validation recognizes both names as the same office.

For the owner-approved permanent removal of fictional extra offices on localhost
and the cloud demo, see the guarded manual
[organization cleanup procedure](../deployment/RENDER_DEPLOY_GUIDE.md#approved-dummy-only-organization-cleanup).
This is separate from reassignment and must never run on real employee data.

### Email via Google Apps Script

The existing Apps Script mail transport sends real email over HTTPS (port 443).
It supports email verification and password-related codes, **not login 2FA**.

1. Ensure a `.env` exists in the application root (restore it from the team's
   privately stored copy if missing).
2. Privately set `EMAIL_TRANSPORT=apps-script` and fill in `APPS_SCRIPT_MAIL_URL`
   with the deployed Apps Script web app's
   `https://script.google.com/macros/s/.../exec` URL, and
   `APPS_SCRIPT_MAIL_SECRET` with its matching `MAIL_SECRET` script property.
   The file is git-ignored; never commit or share the secret.
3. Recreate the local app with:

   ```powershell
   docker compose --env-file .env -f compose.local.yaml up -d
   ```

Use the same `--env-file .env` on subsequent Compose commands.
The web app must implement the mail contract described in
[SYSTEM-DOCUMENTATION.md](../system/SYSTEM-DOCUMENTATION.md#93-email); a publicly
reachable endpoint with a shared secret is intended for a controlled demo, not
production. Real email will be sent and Google quotas apply. Test with an
address you control and fictional employee information only; the bundled demo
addresses cannot receive mail. Verification links point to `localhost` and
must be opened on this computer using the configured local port.

| File | Description |
|------|-------------|
| `pcgg_hris_dummy.sql` | Full schema + demo employees, payroll data, shifts, leaves, etc. (sanitised, fictional) |
| `schema.sql` | Schema only, no rows — starting point for a fresh/production database |
| `full-backup.sql` | **Real employee data from the live database. Do not use, copy or restore.** Pending removal from git history — see `AGENTS.md` §6. |

---

## Prerequisites

- **PostgreSQL 17+** server installed and running locally
- `psql` from **PostgreSQL 18** on your PATH (the dump uses the `\restrict` meta-command, which older clients reject)

---

## Import Instructions

### 1. Create the database

```bash
psql -U postgres -c "CREATE DATABASE pcgg_hris;"
```

### 2. Import the dump

```bash
psql -U postgres -d pcgg_hris -f database/pcgg_hris_dummy.sql
```

> **Windows users:** Run the above commands in **PowerShell** or **Command Prompt** from the project root, or use **pgAdmin** → *Restore* → select the file.

### 3. Verify

```bash
psql -U postgres -d pcgg_hris -c "\dt"
```

You should see the full list of HRIS tables.

---

## Default Credentials (Dummy Data)

After importing, use these to log in to the app:

Log in with the **Employee ID** and the shared dev-only password `Demo@1234`:

| Role | Employee ID | Password |
|------|-------------|----------|
| Super Administrator | `PCGG-2024-000` | `Demo@1234` |
| HR Administrator | `PCGG-2024-002` | `Demo@1234` |
| Payroll Officer | `PCGG-2024-003` | `Demo@1234` |
| Department Supervisor | `PCGG-2024-004` | `Demo@1234` |
| Finance / Auditor | `PCGG-2024-006` | `Demo@1234` |
| Regular Employee | e.g. `PCGG-2024-001` | `Demo@1234` |

> This password exists only in the dummy dump. Never reuse it, and never load this
> dump into any shared or production environment.

---

## Re-seeding

### Add varied attendance without resetting the demo

`server/seed-dummy-attendance.js` adds synthetic attendance for November 1–20,
2026 to `pcgg_hris_demo` only. It uses the shift effective on each date, or the
standard 8 AM–5 PM schedule when unassigned. Most records are normal workdays,
with occasional late arrivals, early departures and explicit absences.
Weekends, recorded non-working holidays, suspensions, approved leave and dates
before hiring are excluded. Existing employee/date attendance, including
archived records, is never overwritten; repeat runs add no duplicates.
Early departures retain `Present` status and carry a synthetic remark.
No leave balances, payroll records, shifts, accounts or employment details are
changed. The standard attendance trigger queues derived attendance statistics
for recalculation; it is not disabled for synthetic data.

The runtime image excludes manual seed scripts, so run it with an explicit
read-only mount from the application root:

```powershell
$seed = Join-Path $PWD 'server\seed-dummy-attendance.js'
docker compose --env-file .env -f compose.local.yaml run --rm --no-deps -e CONFIRM_DUMMY_ATTENDANCE=fictional-data-only -v "${seed}:/app/server/seed-dummy-attendance.js:ro" app node server/seed-dummy-attendance.js
```

The same guarded script may be applied to the explicitly approved cloud
`sample-data` branch with its connection supplied privately as `DATABASE_URL`.
Never run it against the separate real production database.

### Destructive legacy reset scripts

If you want to reset to a clean state without reimporting the full dump, you can run the seed scripts.
**These wipe employee, user, payroll and attendance tables — local dev databases only.**
Seeded accounts use a different password (`pcgg1234`).

```bash
# From the server/ directory:
npm run seed
```

Or to reset + reseed everything:

```bash
node server/clean-and-reseed.js
```
