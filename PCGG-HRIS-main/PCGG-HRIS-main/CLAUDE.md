# PCGG HRIS 3.5

Human Resource Information System for the Presidential Commission on Good Government.
React 18 + Vite SPA (`src/`) → Express 4 API (`server/`) → PostgreSQL 17+.

**Authoritative rulebook:** [docs/setup/AGENTS.md](docs/setup/AGENTS.md) (how to build).
**End-user requirements:** [docs/product/PRODUCT.md](docs/product/PRODUCT.md) (what users need).
**This checkout's state/gaps:** [docs/system/CURRENT-STATE.md](docs/system/CURRENT-STATE.md).
**API contract:** [docs/api/openapi.yaml](docs/api/openapi.yaml) + generated [docs/api/endpoints.md](docs/api/endpoints.md).
Detailed, topic-scoped rules are in `.claude/rules/`. Where this summary and AGENTS.md differ, AGENTS.md wins. Third-party skills in `.claude/skills/` (UI/UX, copywriting, TDD, debugging, planning) are advice and rank below all of these: `.claude/rules/third-party-skills.md`.

## Precedence
- `AGENTS.md`, `PRODUCT.md` and `openapi.yaml` are the spec, byte-identical across checkouts. If code disagrees, the code is wrong. Never edit the spec to match the code, and never put checkout-specific facts in it. Changing a rule needs the project owner's approval.
- If two rules conflict, stop and ask. If a conformance check can't pass without changing a rule, stop and ask.

## Non-negotiables
- SQL and business rules live in `server/modules/<context>/*-service.js` (factory functions taking `pool`). No SQL in `server/routes/` or `server/utils/`. Modules never `require` `db.js`.
- Only the owning context writes its tables (only `modules/identity` writes `users`). Cross-context side effects use domain events (outbox).
- Every endpoint is JSON under `/api/*` and behind `authenticate` (or `verifyHrddApiKey` / `verifyCrosschexWebhook`). Frontend calls only via `src/utils/api.js`.
- Never return `err.message` on a 500; use `'An internal server error occurred.'`.
- Bound `$n` SQL parameters only; escape user data in print/email templates with `esc()`.
- Schema changes = idempotent migration registered in `STARTUP_MIGRATIONS` (`server/db.js`).
- **Never** hard-delete, truncate or purge HR records, and never add deletion jobs. Archive instead (RA 9470 / NAP rules).
- **Never** commit, open or restore real employee data (RA 10173). Seed/reset scripts and the dummy dump are dev-only.
- Never connect to a production database from an agent session unless asked, and then read-only.
- Update `openapi.yaml` *before* changing an endpoint; regenerate `endpoints.md`, never hand-edit it.
- Every new/changed service gets a co-located `*.test.js`.
- Don't add dependencies without checking `package.json` / `server/package.json`; prefer versions older than a week.

## Commands (run from this folder, the one containing `package.json`, `server/`, `src/`)
| Purpose | Command |
|---|---|
| Install | `npm install` and `npm install --prefix server` |
| Run API (:3001) | `node server/index.js` (or `START-SERVER-DEV.bat`) |
| Run SPA (:3000) | `npm run dev` |
| Frontend tests | `npm test` (Vitest) |
| Backend tests | `cd server && npm test` (Jest) |
| Module boundaries | `cd server && npm test -- architecture.test.js` |
| Org diagnostics | `cd server && npm test -- --runInBand org-diagnostics.test.js` |
| Availability controls | `npm run test:availability --prefix server` |
| Frontend build | `npm run build` |
| Syntax check backend file | `node --check server/<path>.js` |
| Migration check | `node server/run-migration.js <file>` (run twice on a local DB) |
| **Conformance (every task)** | `scripts/check-conformance.sh [base]` / `npm run check:conformance` |
| Spec sync / endpoint catalogue | `npm run spec:sync` / `npm run build:endpoints` |

## Definition of done
1. `scripts/check-conformance.sh` passes for everything you touched.
2. The verification commands that match your change (table above; see `.claude/rules/verification.md`) pass.
3. `PRODUCT.md` §5 met: role tasks covered, usability/accessibility (§2), print forms match official templates (§4), page guide `src/data/guideContent.json` updated.
4. Final message states which checks ran and their result, plus security, accessibility and usability notes and anything unverified.

## Working agreements
- Read the relevant service and its test before editing a route; mirror existing factory, parameterised-SQL, audit-trail and error-mapping patterns.
- Keep `.env.example`, `AGENTS.md` and `docs/security/SECURITY-AUDIT-*.md` in sync with env var, route, role or security-control changes.
- No new top-level folders without updating AGENTS.md §2.
- Don't run DROP/TRUNCATE/unscoped DELETE or `clean-and-reseed.js` against any database you didn't just create without explicit approval.
- Local dev uses only the fictional dump `database/pcgg_hris_dummy.sql`. Never use `database/full-backup.sql` (real data).
