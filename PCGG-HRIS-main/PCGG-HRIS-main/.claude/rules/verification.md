---
description: Conformance checks and which verification commands to run (AGENTS.md §Conformance, §9)
---
# Verification

Run `scripts/check-conformance.sh [base]` (Git Bash) before declaring any task done. Checks marked (diff) only look at lines you added since `base`; you must not add violations or leave a touched file worse.

1. `src/` never imports `pg` / `DATABASE_URL`.
2. (diff) no new `fetch`/`axios` outside `src/utils/api.js`.
3. (diff) no `.query(` added in `server/routes/` or `server/utils/`.
4. `server/modules/` never imports `db.js`.
5. (diff) only `server/modules/identity/` writes `users`.
6. no `err.message` in any 500 response.
7. every `server/modules/**/*-service.js` has a co-located `*.test.js`.
8. every route is behind `authenticate`, `verifyHrddApiKey` or `verifyCrosschex*` (except public auth, `/api/health`, SPA fallback).
9. (diff) no `DELETE FROM`/`TRUNCATE`/`DROP`/`router.delete` added outside seed scripts.
10. (diff) no real agency email addresses, JWTs or bcrypt hashes added; only `pcgg_hris_dummy.sql`, `schema.sql`, `README.md` change under `database/`.
11. (diff) route changes accompanied by an `openapi.yaml` update.
12. spec files byte-identical to the canonical copies.

| Change | Command |
|---|---|
| Any backend file | `node --check server/<path>.js` |
| Backend services | `cd server && npm test` |
| Module boundaries | `cd server && npm test -- architecture.test.js` |
| Org / plantilla / employees | `cd server && npm test -- --runInBand org-diagnostics.test.js` (DB variant: `ORG_DIAGNOSTICS_DB=1`) |
| HTTP limits / availability | `npm run test:availability --prefix server` |
| Frontend logic | `npm test` |
| Any frontend file | `npm run build` |
| Migration | `node server/run-migration.js <file>` twice on a local DB |
| Security-relevant | smoke test login, MFA QR, print window, file download under the CSP |

State in the final message which checks ran and their result. Don't claim compliance or certification; report the scope reviewed and what still needs manual testing.
