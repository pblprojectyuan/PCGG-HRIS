# PCGG HRIS

Human Resource Information System — Presidential Commission on Good Government.

The project documentation is organized under `docs/`:

- **[Agent instructions](../setup/AGENTS.md)** — how the system is built and structured: architecture,
  modules, API conventions, security, database rules, deployment, verification.
- **[Product requirements](../product/PRODUCT.md)** — what end users need: roles and tasks,
  usability, performance, official forms.
- **[Current system state](CURRENT-STATE.md)** — this checkout's paths, what
  is implemented vs the spec, and known gaps.
- **[API contract](../api/openapi.yaml)** + **[endpoint catalogue](../api/endpoints.md)** —
  the API contract and endpoint catalogue.
- [Render](../deployment/RENDER_DEPLOY_GUIDE.md) and
  [Vercel/Render/Neon](../deployment/VERCEL_DEPLOY_GUIDE.md) — step-by-step split-host
  deployment runbooks (operational; AGENTS.md wins on any conflict).
- [Converge deployment](../deployment/DEPLOY-CONVERGE.md) — production Docker Compose
  deployment runbook (single-origin app, PostgreSQL, Redis and NGINX).
- [Demo database setup](../setup/DATABASE-DEMO-DATA.md) — the dummy database.
- [Full-system audit, 2026-12-19](2026-12-19_SYSTEM_AUDIT.md) — security, database,
  backend, frontend, Docker and architecture findings with a prioritized fix plan
  (pass 1; §9 lists what pass 2 still has to cover).

This README used to be a handover guide; it described retired pages and the old
single-service deploy and has been reduced to this index. Do not add content
here — put it in the right documentation file above.

Quick start: `npm install && npm install --prefix server`, copy `.env.example` to
`.env`, import `database/pcgg_hris_dummy.sql` with a PostgreSQL 18 `psql`, then
`node server/index.js` and `npm run dev`. Details: AGENTS.md §9.
