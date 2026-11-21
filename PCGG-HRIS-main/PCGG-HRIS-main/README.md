# PCGG HRIS

Human Resource Information System — Presidential Commission on Good Government.

The documentation for this project lives in the spec, not in this file:

- **[AGENTS.md](AGENTS.md)** — how the system is built and structured: architecture,
  modules, API conventions, security, database rules, deployment, verification.
- **[docs/PRODUCT.md](docs/PRODUCT.md)** — what end users need: roles and tasks,
  usability, performance, official forms.
- **[docs/CURRENT-STATE.md](docs/CURRENT-STATE.md)** — this checkout's paths, what
  is implemented vs the spec, and known gaps.
- **[docs/api/openapi.yaml](docs/api/openapi.yaml)** + **[docs/api/endpoints.md](docs/api/endpoints.md)** —
  the API contract and endpoint catalogue.
- `RENDER_DEPLOY_GUIDE.md`, `VERCEL_DEPLOY_GUIDE.md` — step-by-step split-host
  deployment runbooks (operational; AGENTS.md wins on any conflict).
- [`docs/DEPLOY-CONVERGE.md`](docs/DEPLOY-CONVERGE.md) — production Docker Compose
  deployment runbook (single-origin app, PostgreSQL, Redis and NGINX).
- `database/README.md` — the dummy database.

This README used to be a handover guide; it described retired pages and the old
single-service deploy and has been reduced to this index. Do not add content
here — put it in the right file above.

Quick start: `npm install && npm install --prefix server`, copy `.env.example` to
`.env`, import `database/pcgg_hris_dummy.sql` with a PostgreSQL 18 `psql`, then
`node server/index.js` and `npm run dev`. Details: AGENTS.md §9.
