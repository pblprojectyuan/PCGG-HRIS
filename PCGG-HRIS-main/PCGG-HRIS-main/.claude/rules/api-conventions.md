---
description: API-first conventions and the openapi contract (AGENTS.md §4)
paths:
  - "server/routes/**"
  - "docs/api/**"
  - "src/utils/api.js"
---
# API conventions

- Base `/api`; plural kebab-case nouns (`/api/pass-slips`); sub-resources nest (`/api/departments/:id/employees`).
- `GET` read/list, `POST` create, `PUT` update, `DELETE` archive/deactivate (soft delete for HR records). Workflow transitions are `PUT /:id/<action>` (`/approve`).
- Status codes: 200/201, 400 validation, 401 unauthenticated, 403 unauthorised, 404, 409 conflict, 500 generic.
- Errors: `{ error, code }` with stable `UPPER_SNAKE` `code`; older endpoints return only `{ error }` until touched. 500 is always `{ error: 'An internal server error occurred.', code: 'INTERNAL' }`. `console.error` the real error. Services throw `createError(message, status)`; routes forward `.status` only when < 500.
- Lists accept `page` (default 1), `per_page` (default 25, max 200), `sort` (allow-listed), filters; return `{ data, page, per_page, total, total_pages }`. Never return an unbounded list.
- Retried writes must not double-apply: dedupe CrossChex punches on `device_serial + workno + check_time + checktype`; `POST`s a client may retry accept `Idempotency-Key`.
- External contracts (HRDD, CrossChex) are frozen: breaking changes ship as a new path (`/api/integrations/hrdd/v2/...`), never in place. Internal changes must update every consumer in `src/` in the same commit.
- **Update `docs/api/openapi.yaml` before implementing** (path, method, `operationId`, `x-context`, auth, role sets, schemas, every error status, `x-external` where relevant). Then run `npm run build:endpoints`; never hand-edit `endpoints.md`.
- Every route needs `authenticate` (+ `requireRole(...)` and record-level checks), or `verifyHrddApiKey` / `verifyCrosschexWebhook`. Only the auth endpoints, `/api/health` and the SPA fallback are public. Document any new public or service-to-service endpoint in AGENTS.md and `docs/security/SECURITY-AUDIT-*.md`.
- Each endpoint declares body/file/row limits, execution budget, auth boundary and rate class. Reject over-budget input explicitly; never silently truncate.
- Frontend: all HTTP through `src/utils/api.js` (`apiGet/apiPost/apiPut/apiDelete`, `api` for FormData). No `fetch`/axios. Token lives in `sessionStorage` (`hris_token`) only.

Route skeleton: `authenticate` → role check → validate → service call in try/catch → `res.status(err.status || 500).json({ error })`. See AGENTS.md §4 for the full template.
