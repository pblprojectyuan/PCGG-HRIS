---
description: CrossChex Cloud (Anviz FaceDeep 3) and HRDD integration rules (AGENTS.md §7.1)
paths:
  - "server/modules/integrations/**"
  - "server/routes/integrations-*.js"
  - "server/middleware/hrdd-integration.js"
---
# Integrations

Full spec: AGENTS.md §7.1 (device/cloud facts, env parameters, DB additions, processing rules, API surface, mounting order, security, data protection, testing). Read it before changing anything here.

- CrossChex Cloud is the primary record for punches; HRIS keeps a copy and can rebuild by re-pulling a window. CrossChex retains records 6 years (notice at 5); afterwards HRIS is the only copy and must be kept until NAP authorises disposal.
- Never write HR data (employees, names, schedules) back to CrossChex. Device enrolment is an HR operational step; `workno` = `employees.biometric_id`.
- Dedupe punches on `device_serial + workno + check_time + checktype`. Keep the webhook mounted before the global limiter and 20 MB JSON parser (a >256 kB body must give 413).
- `CROSSCHEX_API_KEY/SECRET` never leave the server and are never returned by any endpoint. Webhook secret absent = 503.
- HRDD (`/api/integrations/hrdd/*`) is guarded by `HRDD_API_KEY` (timing-safe compare). HRDD and CrossChex contracts are frozen; breaking changes go to a new path.
- Approved DTR corrections exist only in PostgreSQL; preserve them on any attendance rebuild.
