# Database — Dummy / Seed Data

This folder contains a ready-to-use PostgreSQL dump pre-loaded with sample data for local development and testing.

| File | Description |
|------|-------------|
| `pcgg_hris_dummy.sql` | Full schema + demo employees, payroll data, shifts, leaves, etc. |

---

## Prerequisites

- **PostgreSQL 15 or 17** installed and running locally
- `psql` available on your PATH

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

| Role | Username | Password |
|------|----------|----------|
| Admin | `admin` | `Admin@1234` |

> Change these immediately in any non-local environment.

---

## Re-seeding

If you want to reset to a clean state without reimporting the full dump, you can run the seed scripts:

```bash
# From the server/ directory:
npm run seed
```

Or to reset + reseed everything:

```bash
node server/clean-and-reseed.js
```
