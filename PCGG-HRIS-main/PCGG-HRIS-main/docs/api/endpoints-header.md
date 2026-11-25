# PCGG HRIS — API endpoint catalogue

Human-readable inventory of every endpoint. Companion to
[`openapi.yaml`](openapi.yaml) — that file is the contract of record for
**new or changed** endpoints (write it first); this catalogue is the answering
point for "does endpoint X exist?" and "who may call it?".

Keep both files in sync. When you add or change a route: update `openapi.yaml`
first (AGENTS.md §4), implement, then update the matching table here.
Conformance check 11 fails a change that touches routes without touching
`openapi.yaml`.

## How to read the tables

- **Path** is relative to the mount prefix in the section heading.
- **Auth** values: `bearer` = `authenticate` JWT; `bearer+<SET>` = additionally
  `requireRole(...<SET>)` (sets are defined in `server/middleware/access.js`);
  `hrddApiKey` / `crosschexSecret` = service-to-service verifiers;
  `public?` = no JWT — **only** the login/MFA/reset/verify endpoints in
  `/api/auth` and `/api/health` may be public. Anything else showing `public?`
  is a violation of AGENTS.md §4.
- Record-level endpoints (`/:id`, `/employee/:emp_id`, `/download`, `/upload`)
  additionally enforce `canAccessEmployee` or an equivalent ownership check
  inside the handler — see AGENTS.md §5 "Authorisation".

## Service-to-service and external contracts (frozen — never edit in place)

Current (3.3) → target (3.5, AGENTS.md §7.1):

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/integrations/hrdd/leave-record` | `hrddApiKey` | HRDD pushes a leave filing |
| POST | `/api/integrations/hrdd/leave-balance` | `hrddApiKey` | HRDD pushes balance changes |
| POST | `/api/integrations/hrdd/cto-balance` | `hrddApiKey` | HRDD pushes CTO balance changes |
| GET | `/api/integrations/hrdd/leave-records` | `bearer` | HRIS reads synced leave records |
| POST | `/api/integrations/crosschex/webhook` | `crosschexSecret` (shipped; accepts `?secret=`/`secret` body — drop both in the §7.1 migration) → `verifyCrosschexWebhook` | FaceDeep 3 punch push; currently mounted **after** the global limiter/parser — move per §7.1 "Mounting order" |
| GET | `/api/integrations/crosschex/status` | `bearer+HR_ROLES` | Sync health, devices, last runs |
| POST | `/api/integrations/crosschex/sync` | `bearer+HR_ROLES` | Bounded manual pull; target adds `rebuild` option |
| GET | `/api/integrations/crosschex/unmapped` | `bearer+HR_ROLES` | → `/unmatched` in 3.5 (old path kept as alias) |
| POST | `/api/integrations/crosschex/unmapped/:workno/resolve` | `bearer+HR_ROLES` | → `/unmatched/:workno/resolve` in 3.5 |

## Internal endpoints (JWT)
