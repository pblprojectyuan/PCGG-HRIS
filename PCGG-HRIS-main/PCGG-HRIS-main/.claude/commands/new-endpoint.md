---
description: Add an API endpoint contract-first
argument-hint: <METHOD /api/path and purpose>
---

Add: $ARGUMENTS. Order: (1) update `docs/api/openapi.yaml`; (2) service function in the owning `server/modules/<context>/` plus a co-located test; (3) thin route with `authenticate`, role and record-level checks; (4) mount in `server/index.js` if new; (5) consumer in `src/` via `src/utils/api.js`; (6) `npm run build:endpoints`; (7) run verification (`.claude/rules/verification.md`). Follow `.claude/rules/api-conventions.md`.
