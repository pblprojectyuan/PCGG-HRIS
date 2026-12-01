# Deploying PCGG HRIS — Vercel (frontend) + Render (API) + Neon (Postgres)

> **Operational runbook.** This is a step-by-step guide, not the spec — where it
> conflicts with `docs/setup/AGENTS.md` (§9–§10) or `docs/product/PRODUCT.md`, the spec wins.
> Deployment rules and required env vars: `docs/setup/AGENTS.md` §10. Do not copy rules from
> here into code or docs.

Architecture:

- **Vercel** — static Vite build; calls the API via `VITE_API_BASE`
- **Render** — Express API (`server/index.js`); `render.yaml` is already configured (no Vite build, no DB)
- **Neon** — serverless PostgreSQL; connection string goes to Render as `DATABASE_URL`

Do the steps in this order: Neon → Render → Vercel → backfill env vars.

---

## Step 1 — Neon database

1. Sign up at https://neon.tech (GitHub login), create a project (region: Singapore, PG 17+).
2. Copy the **pooled** connection string from the dashboard — looks like
   `postgresql://user:pass@ep-xxx-pooler.ap-southeast-1.aws.neon.tech/pcgg_hris?sslmode=require`
3. Move your local data across (run from a terminal where pg_dump/psql are on PATH —
   they ship with your PostgreSQL install):

```bash
pg_dump --no-owner --no-privileges "postgresql://postgres:<localpass>@localhost:5432/pcgg_hris" -f pcgg_hris_dump.sql
psql "<neon-connection-string>" -f pcgg_hris_dump.sql
```

4. Apply the manual integrity migration to Neon (it's not a startup migration):

```bash
# from the project root, with DATABASE_URL pointed at Neon
node server/run-migration.js enforce-org-integrity.sql
```

Or just paste the file's contents into the Neon SQL Editor.

### Verify database contents, not only schema

Startup migrations create and update tables; they do not migrate local employee
records or login accounts. Applying only schema and QMODSIM observations leaves
authentication and HR pages without their source data.

Before transferring test data, back up the target and rehearse on an isolated
Neon branch. Preserve employee IDs, relationships, bcrypt password hashes and
sequence positions. Compare every transferred table's row counts and contents,
keep foreign keys enforced, and preserve the target's
`hris_live_refresh_identity` rather than copying the local listener identity.
Do not restore retired cost-center tables or columns into the current schema.

Check the resulting database before declaring deployment complete:

```sql
SELECT
  (SELECT count(*) FROM employees) AS employees,
  (SELECT count(*) FROM users) AS login_accounts,
  (SELECT count(*) FROM users u JOIN employees e ON e.emp_id = u.emp_id)
    AS linked_login_accounts,
  (SELECT count(*) FROM attendance) AS attendance_records,
  (SELECT count(*) FROM payroll_records) AS payroll_records;
```

Finally, sign in through the deployed Vercel frontend and verify employee,
payroll and analytics pages. A successful health check is not proof of a content
migration. Document uploads are files on disk; transferring database metadata
alone does not transfer those files.

## Step 2 — Render backend

1. Push this branch (`backup-3.2`) — `render.yaml` is already configured for server-only deploy.
2. Render dashboard → **New + → Blueprint** → pick the repo and the `backup-3.2` branch.
3. When prompted (or after first deploy, under Environment), set:
   - `DATABASE_URL` = Neon pooled connection string
   - `CORS_ORIGINS` = `https://<your-project>.vercel.app` (set after Step 3; add custom domains comma-separated)
   - `APP_URL` = same Vercel URL (used in email links)
   - `SMTP_USER` / `SMTP_PASS` if you use email verification/password reset
   - `HRDD_API_KEY` if the HRDD webhook is live
4. Verify: `https://pcgg-hris-api.onrender.com/api/health` should return `{"status":"ok"}`.

> Free Render instances sleep after ~15 min idle — first request may take ~30s to wake.
> Uploaded documents live in `server/uploads`, which is ephemeral on the free plan
> (wiped on redeploy). Uncomment the `disk:` block in `render.yaml` and switch to
> `starter` if uploads must persist.

## Step 3 — Vercel frontend

1. Import the repo at https://vercel.com/new → pick `backup-3.2` branch.
2. **Root Directory:** `PCGG-HRIS-main/PCGG-HRIS-main` (the repo has a nested project folder — this is required).
3. Framework: Vite is auto-detected; `vercel.json` sets build command, output dir (`dist`), and SPA rewrites.
4. Environment variable (Production, and Preview when testing branch URLs):
   - `VITE_API_BASE` = `https://pcgg-hris-crosschex-implementation.onrender.com/api`
   - Use the actual Render service URL. Save this in Vercel's project environment
     settings; a local environment template does not configure Vercel.
   - Redeploy after changing it: Vite embeds this value at build time. If it is
     missing, requests use `/api` on Vercel's static host, where POST requests can
     return **405 Method Not Allowed**.
   - `vercel.json` supplies the current Render API as the build default when
     `VITE_API_BASE` is unset or empty. An explicit project setting still takes
     precedence. Update that default if the Render service changes.
5. Deploy. Then go back to Render and set `CORS_ORIGINS` / `APP_URL` to the Vercel URL if you didn't already (changing env vars triggers a redeploy).

## Step 4 — Smoke test

- Open the Vercel URL → log in → check Employees, Plantilla, and Org Structure pages load.
- If the browser console shows CORS errors, the Vercel origin isn't in `CORS_ORIGINS` on Render.
- Vercel **preview** deployments get random `*-git-*.vercel.app` URLs — they're not in the
  CORS allow-list. Use the production domain for testing, or add previews explicitly.

## Local dev unchanged

`.env` + `npm run dev` still work exactly as before — `VITE_API_BASE` unset means the
Vite proxy handles `/api` locally.
