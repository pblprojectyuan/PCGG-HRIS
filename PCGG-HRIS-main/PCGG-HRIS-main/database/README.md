# Database — Dummy / Seed Data

This folder contains a ready-to-use PostgreSQL dump pre-loaded with sample data for local development and testing.

> **Dummy data only.** Every person, email and password in this dump is fictional and
> sanitised. The future production database for real PCGG employees is built
> separately from schema + reference data — never from this file. See `AGENTS.md`
> §6 "Data environments" for the rules.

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
