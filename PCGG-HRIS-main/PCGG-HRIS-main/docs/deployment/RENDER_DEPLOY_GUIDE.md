# Deploying PCGG HRIS to Render

> **Operational runbook.** This is a step-by-step guide, not the spec — where it
> conflicts with `docs/setup/AGENTS.md` (§9–§10) or `docs/product/PRODUCT.md`, the spec wins.
> Deployment rules and required env vars: `docs/setup/AGENTS.md` §10. Do not copy rules from
> here into code or docs.

This guide deploys the **whole app as one Render web service** (the Express API
serves the built React SPA on the same domain) plus a **managed PostgreSQL**
database. Everything is pre-configured — just follow the steps.

> The code changes needed for hosting are already done:
>
> - Frontend uses a relative `/api` path (works over HTTPS, no hardcoded port).
> - Server CORS accepts your live `APP_URL`.
> - The Postgres pool enables SSL when `DATABASE_SSL=true`.
> - `render.yaml` provisions the web service **and** the database automatically.

---

## What you'll end up with

- **App URL:** `https://pcgg-hris.onrender.com` (your name may differ)
- **API:** same domain, under `/api`
- **Database:** managed PostgreSQL 16 on Render

---

## Prerequisites (one-time)

1. A free **Render** account → [https://render.com](https://render.com) (sign up with GitHub).
2. A **GitHub** repo containing this project.
3. **PostgreSQL client tools** installed locally (you already have these — they
  include `pg_dump`, `pg_restore`, `psql` from your PostgreSQL 16 install,
   usually at `C:\Program Files\PostgreSQL\16\bin\`).

---

## Step 1 — Push the project to GitHub

If it isn't on GitHub yet, from the project root:

```bash
git add .
git commit -m "Add Render deploy config"
git branch -M main
git remote add origin https://github.com/<your-username>/pcgg-hris.git
git push -u origin main
```

> If your default branch isn't `main`, open `render.yaml` and change the
> `branch:` value to match.

---

## Step 2 — Create the Blueprint on Render

1. In the Render dashboard click **New +** → **Blueprint**.
2. Connect your GitHub account and select this repository.
3. Render detects `render.yaml` and shows it will create:
  - a web service **pcgg-hris**
  - a database **pcgg-hris-db**
4. Click **Apply**.

Render will now build the app. The first build takes a few minutes (it installs
deps, builds the React app, then starts the server).

---

## Step 3 — Set the `APP_URL` env var

After the service is created you'll know its URL (e.g.
`https://pcgg-hris.onrender.com`).

1. Open the **pcgg-hris** service → **Environment**.
2. Edit **APP_URL** and set it to your live URL (no trailing slash):
  `https://pcgg-hris.onrender.com`
3. Save — this triggers a redeploy. (This value drives CORS + email links.)

> `DATABASE_URL`, `DATABASE_SSL`, `JWT_SECRET`, and `FORCE_HTTPS` are already set
> automatically by the blueprint — you don't touch them.

---

## Step 4 — Load the database

The app starts fine with an empty database, but you need tables + data before you
can log in. Pick **ONE** option.

First, get the **External** connection string:
Render dashboard → **pcgg-hris-db** → **Connections** → copy the
**External Database URL** (looks like
`postgresql://user:pass@dpg-xxxx.singapore-postgres.render.com/pcgg_hris`).

### Option A — Migrate your existing local data (recommended)

This keeps all your current employees/presentation data.

1. Export your local DB (you already have a helper):
  - Run `**EXPORT-DATABASE.bat`** → produces `pcgg_hris_backup_YYYYMMDD.dump`.
2. Restore that dump into the Render database.

**PowerShell** (use a backtick ``` for line continuation, NOT `^` which is CMD-only):

```powershell
pg_restore --no-owner --no-acl --clean --if-exists `
  -d "PASTE_EXTERNAL_DATABASE_URL_HERE" `
  "pcgg_hris_backup_YYYYMMDD.dump"
```

Or just paste it all on one line (safest):

```powershell
pg_restore --no-owner --no-acl --clean --if-exists -d "PASTE_EXTERNAL_DATABASE_URL_HERE" "pcgg_hris_backup_YYYYMMDD.dump"
```

**macOS / Linux (bash):**

```bash
pg_restore --no-owner --no-acl --clean --if-exists \
  -d "PASTE_EXTERNAL_DATABASE_URL_HERE" \
  "pcgg_hris_backup_YYYYMMDD.dump"
```

### Option B — Start fresh (create tables + seed sample data)

From the project root, point the setup scripts at the Render DB and run them:

PowerShell:

```powershell
$env:DATABASE_URL="PASTE_EXTERNAL_DATABASE_URL_HERE"
$env:DATABASE_SSL="true"
npm --prefix server run setup
# optional richer demo data:
# node server/seed-presentation-data.js
```

`npm --prefix server run setup` runs `init-tables.js` (creates all tables) then
`seed.js` (inserts default accounts/data).

---

## Step 5 — Verify

1. Health check: open `https://pcgg-hris.onrender.com/api/health` → should return
  `{"status":"ok",...}`.
2. Open the app URL and log in with your seeded admin account.

Done. 🎉

---

## Important caveats on the FREE plan

The blueprint defaults to free tier so you can deploy at zero cost, but be aware:


| Limitation                            | Impact                                                                           | Fix                                        |
| ------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------ |
| **Service sleeps** after ~15 min idle | First request after idle takes ~30–60s to wake                                   | Upgrade web service to **Starter** ($7/mo) |
| **Uploads are ephemeral**             | Files uploaded to the document repository are **lost** on every restart/redeploy | See "Persisting uploads" below             |
| **Free DB expires** after ~30 days    | Database is deleted                                                              | Upgrade the database plan                  |


### Persisting uploads (when you're ready)

Uploaded documents go to `server/uploads/`, which doesn't survive on free tier.
To keep them:

1. In `render.yaml`, change the web service `plan` from `free` to `starter`.
2. Uncomment the `disk:` block at the bottom of the web service.
3. Commit + push. Render attaches a 1 GB persistent disk at the uploads path.

(No code changes needed — the upload paths already point there.)

---

## Updating the app later

Just push to your `main` branch:

```bash
git add .
git commit -m "Your change"
git push
```

Render auto-builds and redeploys (`autoDeploy: true`).

### Approved dummy-only organization cleanup

**Historical procedure, superseded by the employee plantilla reference.**
The authoritative list now requires Commission Secretariat, Press Information
Office and Message Center under the Chairperson. The legacy cleanup refuses to
remove those reference mother units. Do not run it on the aligned database.

For the fictional `pcgg_hris_demo` database only, the owner approved a one-time
retention exception to permanently remove the extra organization records:

```powershell
$env:CONFIRM_DUMMY_ORGANIZATION_REMOVAL = 'fictional-data-only'
# Set DATABASE_URL privately to the intended demo database's direct connection.
node server/seed-remove-extra-organization.js
Remove-Item Env:\CONFIRM_DUMMY_ORGANIZATION_REMOVAL
```

The script refuses other database names, unknown departments and remaining
employee/plantilla references to legacy offices. It clears sub-unit assignments
to retain their existing parent offices, preserves employee and plantilla IDs,
and rolls back if other employee/plantilla data changes. It then removes the
extra departments, their divisions and all sub-units. It is manual, idempotent,
and must never run on a database with real employee data or from startup/CI.

For the local Docker demo, rebuild the app before running the same script:

```powershell
docker compose --env-file .env -f compose.local.yaml up --build -d
docker compose --env-file .env -f compose.local.yaml run --rm --no-deps -T -e CONFIRM_DUMMY_ORGANIZATION_REMOVAL=fictional-data-only -v "${PWD}\server\seed-remove-extra-organization.js:/app/server/seed-remove-extra-organization.js:ro" app node server/seed-remove-extra-organization.js
```

The dev-only script is deliberately excluded from the runtime image; the
one-off container mounts it read-only.

For cloud, deploy the seed changes to the actual backend service branch before
cleanup; otherwise the previous backend image can recreate the removed records.
The previous cleanup verified six departments, 27 divisions, zero sub-units and
unchanged employee counts. The later plantilla alignment restores only the
three source-listed mother units. The cloud demo is on Neon's
`sample-data` branch, not its separate `production` branch.

### Align the employee plantilla reference

`Employee-Plantilla.md` contains 212 position records, not an employee roster.
Assignment is optional: do not create employees or seats merely to fill it.
The seed preserves original titles, numbers, appointment statuses and salary
grades; unique item codes distinguish repeated printed casual item numbers.
Policies and Plans belongs to RDD, and Special Projects and Investigation to
the Sequestered Assets Group.

After testing on an isolated clone, explicitly run the guarded reconciliation:

```powershell
$env:CONFIRM_DUMMY_PLANTILLA_ALIGNMENT = 'fictional-data-only'
node server/seed-align-plantilla-reference.js 'C:\path\Employee-Plantilla.md'
```

Use the intended database's direct `DATABASE_URL`, set privately. On localhost,
bind-mount this script and reference file into a one-off Compose app container
(the production image excludes manual seed scripts). The reconciliation
verifies every source row, employee IDs/seats/steps, existing item IDs and
unrelated HR records before committing; a mismatch rolls back everything. The
`align-plantilla-reference.sql` schema/reference migration runs on startup;
the 212-item seed remains manual and updates by item code without changing
item IDs or vacating occupants. Organization integrity synchronizes the seated
employee's official office, title, employment type and SG/step salary.
Unseated employees keep their independently reviewed employment information.
Application access roles are separate from position titles and are not
changed by selecting a plantilla item.

### Approved dummy employee title cleanup

Employee create/edit/import choices now come only from active plantilla titles.
Non-seated employees can select a title without occupying an item; their
independently reviewed salary and deployment remain unchanged. The API rejects
unlisted titles and resolves approved titles to their exact source spelling.
Legacy position records outside the list are deactivated, not deleted.

For the approved fictional-data replacement mapping, run the guarded
`server/seed-align-position-titles.js` with the intended direct `DATABASE_URL`
and `CONFIRM_DUMMY_POSITION_TITLES=fictional-data-only`. Bind-mount the script
into a one-off localhost Docker container, as for the reference reconciliation.
It preserves employee IDs, salary/step, seating, offices, account access roles
and all other HR records, detaching obsolete legacy title links only where
needed so they cannot override the new displayed title. Unknown titles abort
and roll back for review. Do not use this dummy mapping for actual personnel.

---

## Troubleshooting

- **Build fails on `vite: not found`** — make sure `render.yaml`'s build command
runs the root `npm install` first (it does by default).
- `**Database connection failed` in logs** — confirm `DATABASE_SSL=true` is set on
the service (the blueprint sets this) and that the DB finished provisioning.
- **CORS / login errors in the browser** — confirm `APP_URL` exactly matches your
live URL (https, no trailing slash) and that you redeployed after setting it.
- **Email features not working** — set `SMTP_USER` and `SMTP_PASS` in the service
Environment tab (optional; only needed for email verification / password reset).
- **No Shell on free tier** — that's expected; run DB setup from your local machine
against the External Database URL as shown in Step 4.

