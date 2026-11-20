# PCGG HRIS — Performance Architecture & Optimization Blueprint

Target: single Converge Cloud VPS running the Docker Compose stack in
[`DEPLOY-CONVERGE.md`](DEPLOY-CONVERGE.md) (NGINX → Node 20/Express → PostgreSQL 18 + Redis).
Date: 2026-10-30. Every number below was measured, not estimated, unless marked
otherwise (method in §8).

---

## 1. Executive summary

The HRIS is an **API-first, client-rendered SPA** with a small, highly relational
dataset (≈108 MB after two years at 400 employees). At that size the database
fits in RAM, so generic caching layers buy almost nothing. The real risks found
by load-testing at production volume were **query and payload shapes**, several
of which made screens **fail outright** (HTTP 413) once real data accumulates:

| Finding (production-scale test) | Before | After |
|---|---|---|
| `GET /api/employees` shipped every employee's full PDS | 4.06 MB, 30 concurrent p50 **2.15 s** | 0.33 MB, p50 **0.40 s** |
| HR & Payroll dashboards downloaded all payroll history | **413 error** after ~8 months | `GET /payroll/summary`, 12 ms |
| Attendance Log downloaded all attendance to list months | **413 error** after ~1 month | `GET /attendance/months`, 8 ms |
| Org-wide month attendance (HR, supervisors, reports) | **413 error** at >~230 staff; 39 ms seq scan | 200 OK; 6.9 ms index scan |
| Payroll Generation loaded all attendance ever | **413 error** after ~1 month | one bounded read per ≤31 days |
| Reports DTR summary: one request per employee | 400 sequential requests | 1 request |
| SPA entry bundle | 983 kB (245 kB gz), one chunk | 218 kB (68 kB gz) + 45 lazy chunks |
| Static I/O during a login burst (libuv pool starvation) | p50 393 ms | p50 126 ms |

Redis data caching, OPcache (PHP-only), query caches, Redis session storage,
PgBouncer, job queues, Brotli and HTTP/3 were evaluated and **rejected or deferred**
with reasons (§3).

---

## 2. Step 1 — Architectural analysis

### 2.1 Application architecture & rendering model

| Aspect | Evidence | Conclusion |
|---|---|---|
| Frontend | React 18 + React Router 6 + Vite 5 (`src/`), all data via `src/utils/api.js` | Client-Side Rendered SPA |
| Backend | Express 4 JSON API under `/api/*`; serves `dist/` + SPA fallback | Stateless API + static host |
| Rule | AGENTS.md §1: "the SPA never touches the DB and the API never renders HTML" | SSR is architecturally prohibited |
| Users | Authenticated internal staff (≈300–400), no anonymous/SEO traffic | SSR's main benefits (SEO, first paint for anonymous visitors) do not apply |

**Judgment — keep CSR.** SSR or hybrid rendering would add a Node rendering tier,
per-request CPU on the single VPS, PII-bearing HTML responses that are harder to
keep `no-store`, and a second rendering contract — for no SEO benefit and a
login-gated app whose expensive part is data, not markup. CSR is optimal **if**
the JavaScript is split by route and cached immutably (both implemented, §4.6, §4.7).

### 2.2 Data & query patterns

Measured against a production-scale synthetic dataset (424 employees with ~10 KB
PDS each, 209,383 attendance rows = 2 years, 19,242 payroll rows = 2 years
semi-monthly; dummy/synthetic data only, AGENTS.md §6).

| Endpoint / pattern | Consumers | Finding |
|---|---|---|
| `GET /employees` | 18 screens (pickers, dashboards) | Returned full `pds` JSONB (~9.5 KB/row) though only the HR dashboard reads 3 PDS keys. JSON serialization on the single event loop dominated latency under concurrency. |
| `GET /payroll` (no filter) | HR/Payroll dashboards, Reports | Grows ~9,600 rows/year; exceeds the 5,000-row budget → 413. Dashboards only need counts/sums. |
| `GET /attendance` (no filter) | Attendance Log (month list), Payroll Generation | Full-history download; 413 after ~1 month of CrossChex data. |
| `GET /attendance?month=` | All month views | `TO_CHAR(a.date,'YYYY-MM') = $n` is non-sargable → full scan (org-wide 39 ms) and per-employee reads of the employee's whole history (2.6 ms, grows with tenure). Org-wide month (~8,800 rows) also exceeded the 5,000 cap. |
| Reports DTR | Reports page | N+1: one sequential `GET /attendance?emp_id&month` per active employee. |
| Sessions | `middleware/auth.js` | Stateless JWT HS256 verified in-process — **no DB/Redis per request**. Nothing to cache. |
| Login | `routes/auth.js` | bcrypt(12) ≈ 250–270 ms CPU per login, gated at 4 concurrent (no queue → 503 beyond 4). |
| Audit trail, single-employee reads | various | Already paginated/indexed: 8–10 ms. No action. |

### 2.3 Resource footprint vs VPS constraints

| Resource | Observation | Bottleneck risk |
|---|---|---|
| **CPU — Node** | One Node process = one event loop. JSON (de)serialization of large lists and bcrypt are the CPU consumers. | **High** before fixes (4 MB lists); low after. |
| **CPU — PostgreSQL** | Seq scans used parallel workers (3 cores) for a 39 ms query. | Medium before fixes (steals CPU from Node on a 2-vCPU VPS); negligible after. |
| **Memory** | App RSS 128–182 MB under load; DB 108 MB data (fits in `shared_buffers`). | Low. Large concurrent lists caused transient heap spikes (now ÷12). |
| **Disk I/O** | Working set in RAM; writes are small OLTP rows + uploads (≤10 MB files). | Low. Uploads volume needs backup, not speed. |
| **libuv thread pool** | Default 4 threads shared by bcrypt, `fs` (static files, uploads), `dns.lookup`, zlib. Login gate = 4 bcrypt → pool saturated. | **Medium** (measured 3.1× static-I/O slowdown). |
| **Network** | Users reach the VPS over WAN; 983 kB JS before any screen. | Medium for first load after each deploy. |

**Recommended VPS size:** 2 vCPU / 4 GB RAM / 40 GB SSD (app ≈ 0.2–0.6 GB, PostgreSQL
≈ 0.7 GB with the §4.5 settings, Redis ≤ 128 MB, NGINX + OS ≈ 0.5 GB, leaving page
cache headroom). Move to 4 vCPU / 8 GB only if CrossChex sync, reports and >50
concurrent active users coincide.

---

## 3. Step 2 — Decision matrix

Legend: **Immediate** = implemented and verified in this change · **In place** =
already present from the container setup, verified · **Deferred** = worth doing,
with a trigger · **Skip** = not justified for this stack.

### 3.1 In-memory & data caching

| Technique | Decision | Rationale |
|---|---|---|
| Redis as **data** cache (employees, payroll…) | **Skip** | DB (108 MB) is already memory-resident; queries are 1–10 ms after §4.2. Responses are role-filtered PII — a cache multiplies invalidation and data-privacy risk (RA 10173) for no measurable gain. |
| Redis for **rate-limit counters** | **In place** | Mandatory in production (`middleware/rate-limits.js`); config in §4.8. |
| OPCache | **Skip (N/A)** | PHP-only. The Node equivalent (V8 code cache) is irrelevant for a long-running server process that compiles once at boot. |
| Database query-result cache | **Skip** | PostgreSQL has none; `shared_buffers` + OS cache already hold the dataset. App-level memoization of HR data is rejected for the same staleness/PII reasons. |
| Session storage (Redis/DB) | **Skip** | Stateless JWT; no server session exists to store. |
| HTTP caching of API responses | **Skip (deliberate `no-store`)** | All `/api/*` responses carry PII; NGINX forces `Cache-Control: no-store`. |
| Payload reduction (PDS projection) | **Immediate** | §4.1 — the largest single CPU win. |
| Server-side aggregates instead of client-side reductions | **Immediate** | §4.3. |

### 3.2 Web server & reverse proxy

| Technique | Decision | Rationale |
|---|---|---|
| TLS termination at NGINX | **In place** | TLS 1.2/1.3, session cache, no tickets (`scripts/docker/nginx/snippets/tls.conf`). |
| HTTP/2 | **In place** | `http2 on;` — multiplexes the 45 lazy chunks over one connection. |
| Gzip (dynamic) | **In place** | Level 5 for JS/CSS/JSON ≥1 KB. JSON payloads shrank 12× at the source, so gzip CPU dropped too. |
| Immutable static-asset caching | **In place** | `/assets/*` `max-age=31536000, immutable` + NGINX `proxy_cache` (MISS→HIT verified). `index.html` `no-cache`. |
| Route-level code splitting | **Immediate** | §4.6. |
| Brotli | **Skip** | Not in the stock `nginx` image (needs a custom module build to maintain). Hashed assets download once per release; gzip already covers JSON. Typical extra saving is ~15–20 % (not measured) on a one-time 68 kB entry chunk. |
| HTTP/3 (QUIC) | **Skip / revisit** | Needs UDP/443 opened on the Converge firewall and extra NGINX config; benefit is on lossy mobile links, not office networks. Revisit if field users on mobile data complain. |
| Self-hosting the Inter web font | **Deferred** | `index.html` loads Google Fonts, which the CSP blocks (font silently falls back). Self-host (`@fontsource/inter`) when touching branding. |

### 3.3 Background processing & queues

| Technique | Decision | Rationale |
|---|---|---|
| Dedicated queue (BullMQ/Redis workers) | **Skip** | No heavy server-side jobs: reports/PDF/print are rendered in the browser (`printTemplates.js`), payroll is computed client-side and posted in batches, CrossChex sync is already a bounded background poller. |
| Email (verification / password reset) via the existing transactional outbox | **Deferred** | Mail is sent inline, so the request waits on Gmail SMTP (typically seconds; not measured here — no SMTP in the test). Low volume; move to `modules/outbox` when the auth routes are next refactored (AGENTS.md §5 known violations already require touching them). |
| Login gate bounded queue (instead of instant 503 beyond 4) | **Deferred — needs security sign-off** | At 8:00 AM peaks a 5th simultaneous login gets 503. Expected concurrency is low (~0.7 for 300 logins over 2 min), but a 1–2 s bounded queue would remove retries. Changes an availability control (AGENTS.md §5). |
| Payroll Register period selector | **Go-live gap** | Reports "Payroll Register — All Periods" still requests every payroll record and returns 413 after ~8 months (the page now degrades gracefully). Needs a period filter UI + `period` query param. |

### 3.4 Database

| Technique | Decision | Rationale |
|---|---|---|
| Sargable date predicates | **Immediate** | §4.2 — `TO_CHAR(date)` → range; 12× (per-employee) and 5.7× (org-wide) faster. |
| Partial index `attendance(date) WHERE archived_at IS NULL` | **Immediate** | §4.2 — org-wide windows, month index, bulk archive. |
| Bounded-window result budget (20,000 rows ≤31 days) | **Immediate (owner-approved)** | Org-wide month = headcount × days. Open-ended reads keep 5,000. |
| Memory / planner tuning for SSD VPS | **Immediate** | §4.5. |
| `pg_stat_statements` + slow-query log | **Immediate** | §4.5 — the monitoring basis for every future index decision. |
| Connection pooling (app) | **In place** | Bounded `pg.Pool` (10) with waiter cap and acquire timeout (`server/db.js`). |
| PgBouncer | **Skip** | One app process with 10 connections; a pooler adds a hop and breaks the session advisory lock CrossChex needs. |
| Named prepared statements | **Skip** | `pg` already uses parameterized (extended-protocol) queries — injection-safe. Plans are trivial (sub-ms planning); named statements add per-connection state for no measurable gain. |
| Additional indexes elsewhere | **Skip for now** | Existing `(emp_id, date)`, payroll, audit indexes cover measured paths; add only from `pg_stat_statements` evidence (§6.3). |
| Node clustering / multiple app replicas | **Deferred** | Not needed after §4.1. Prerequisite: prove holiday sync, outbox relay and CrossChex poller are multi-instance safe. |
| Systemic 503 mapping in routes | **Deferred** | 140 route-level `catch` blocks map pool back-pressure (503) to 500. Fixed in the routes touched here; replace with one shared error mapper later. |

---

## 4. Step 3 — Implementation blueprint

### 4.1 Employee list: project a PDS summary in SQL

**Why it fits:** list screens are pickers and tables; the full CS Form 212 (education,
work history, trainings…) is only needed on the employee detail page, which already
uses `GET /employees/:id`. Projecting in SQL means PostgreSQL never de-TOASTs the
large JSONB values and Node never serializes them.

**Code:** `server/modules/core-hr/employee-directory-service.js`

```js
// The list returns only the PDS keys list consumers read (HR dashboard
// demographics, name display). Full PDS: GET /employees/:id.
const PDS_SUMMARY_KEYS = ['sex', 'date_of_birth', 'civil_status', 'middle_name', 'name_extension'];
const PDS_SUMMARY_SQL = `CASE WHEN e.pds IS NULL THEN NULL ELSE jsonb_strip_nulls(jsonb_build_object(${
  PDS_SUMMARY_KEYS.map(k => `'${k}', e.pds->'${k}'`).join(', ')
})) END AS pds`;
// SELECT e.emp_id, …explicit columns…, ${PDS_SUMMARY_SQL}, u.role, … (no e.*)
```

**Contract:** `docs/api/openapi.yaml` → `GET /employees` (response `pds` = summary).
**Rule for developers:** never add `e.*` or full JSONB documents to list endpoints;
if a list screen needs a new PDS key, add it to `PDS_SUMMARY_KEYS` (and the test).

### 4.2 Attendance: sargable windows, bounded budgets, date index

**Why:** attendance is the only table that grows with headcount × days (~100k
rows/year at 400 staff; more once raw CrossChex punches are retained). Every read
is a date window, so predicates must be plain ranges an index can seek.

`server/modules/attendance/attendance-service.js`

```js
// Plain range predicates on a.date (never a function of a.date) so the
// (emp_id, date) and (date) indexes can be used.
if (month) {   // validated: /^\d{4}-(0[1-9]|1[0-2])$/  → 400 otherwise
  query += ` AND a.date >= $n::date AND a.date < ($n::date + INTERVAL '1 month')`;
  params.push(`${month}-01`);
}
if (from) {    // from+to required together, inclusive, ≤ 31 days → 400 otherwise
  query += ` AND a.date BETWEEN $n::date AND $m::date`;
}
// Result budgets: 20000 rows for a bounded window (month/date/from-to),
// 5000 for open-ended reads (ATTENDANCE_WINDOW_MAX_ROWS / ATTENDANCE_MAX_ROWS).
```

`server/migrations/add-attendance-date-index.sql` (registered in `STARTUP_MIGRATIONS`
after `add-archive-columns.sql`):

```sql
-- Partial: every reader excludes archived rows (AGENTS.md §5), so archived
-- history does not bloat the index. Idempotent; first build ~0.2 s/200k rows.
CREATE INDEX IF NOT EXISTS idx_attendance_active_date
  ON attendance (date)
  WHERE archived_at IS NULL;
```

Measured plans (production-scale data):

| Query | Before | After |
|---|---|---|
| Employee's month | Bitmap scan of whole history, 533 buffers, 2.63 ms | 25 buffers, **0.21 ms** |
| Org-wide month | Parallel Seq Scan, 3 workers, **39.4 ms** | Index Scan on `idx_attendance_active_date`, **6.9 ms** |

### 4.3 Server-side aggregates and removal of full-history downloads

| Consumer | Before | After |
|---|---|---|
| Attendance Log month picker | `GET /attendance` (everything), derive months in JS | `GET /attendance/months` — `generate_series` over month boundaries + index-backed `EXISTS` probe: **1.0 ms** SQL vs 64 ms `DISTINCT` |
| Attendance Log initial load | Fired an unfiltered read before a month was chosen | Waits for `selectedMonth` |
| HR & Payroll dashboards | `GET /payroll` (all rows), count/sum in JS | `GET /payroll/summary` → `{draft_count, released_count, released_net_total, recent[5]}` via `COUNT(*) FILTER`, 4.4 ms SQL |
| Payroll Generation | `getAttendance()` (everything) | `GET /attendance?from=&to=` per ≤31-day window (`attendanceWindows()`), identical results because the calculator only uses rows inside the period |
| Reports DTR summary | N+1 sequential requests per employee | One org-wide month read grouped client-side; payroll register loaded independently so its failure cannot blank the DTR tab |

Role scoping of the new endpoints matches the list endpoints exactly (tests:
`attendance-service.test.js`, `payroll-record-service.test.js`).

### 4.4 Node runtime

`docker-compose.yml` (app service) / `.env.production`:

```yaml
# libuv pool (default 4) runs bcrypt, fs, dns.lookup and zlib. The login
# gate allows 4 concurrent bcrypt(12) hashes, which alone would occupy
# all 4 threads during a morning login burst and stall static-file and
# upload I/O; 8 keeps headroom on a 2-4 vCPU VPS.
UV_THREADPOOL_SIZE: ${UV_THREADPOOL_SIZE:-8}
# Cap the V8 heap below the container limit (APP_MEMORY_LIMIT, 1g) so V8
# garbage-collects before the kernel OOM-kills the container.
NODE_OPTIONS: ${NODE_OPTIONS:---max-old-space-size=640}
```

A/B result (12 simultaneous logins + 20 concurrent `index.html` fetches):
`index.html` p50 **393 ms → 126 ms**. Keep `NODE_OPTIONS` heap ≈ 60–65 % of
`APP_MEMORY_LIMIT` if you change the limit.

### 4.5 PostgreSQL (4 GB VPS profile)

`docker-compose.yml` (db service `command`), overridable via `PG_*` in `.env.production`:

| Setting | Value | Why |
|---|---|---|
| `max_connections` | 50 | Pool 10 + migration 1 + CrossChex lock 1 + backups/operators; fewer slots reserve less memory. |
| `shared_buffers` | 512MB | ~12–25 % RAM; the whole DB (108 MB at 2 yrs) stays resident. |
| `effective_cache_size` | 2GB | Planner hint (~50 % RAM); no allocation. |
| `work_mem` | 8MB | Per sort/hash node; dashboard/report aggregates sort in memory. |
| `maintenance_work_mem` | 128MB | Faster index builds/VACUUM. |
| `random_page_cost` | 1.1 | SSD block storage: favours index scans for date windows. |
| `effective_io_concurrency` | 200 | SSD prefetch depth for bitmap scans. |
| `shared_preload_libraries` | `pg_stat_statements` | Query statistics (extension created by `db-init`). |
| `track_io_timing` | on | I/O time in `pg_stat_statements`/`EXPLAIN (BUFFERS)`. |
| `log_min_duration_statement` | 500 ms | HR UI budget ≈ 1 s/page; anything slower is logged. |

Scaling rule: for 8 GB RAM use `PG_SHARED_BUFFERS=1GB`, `PG_EFFECTIVE_CACHE_SIZE=4GB`.
Changing these needs `docker compose up -d db` (restart); `shared_preload_libraries`
on an **existing** database also needs, once, as the superuser:
`CREATE EXTENSION IF NOT EXISTS pg_stat_statements;`.

### 4.6 Frontend delivery

* `src/App.jsx`: 37 pages are `lazy(() => import('./pages/…'))`; Login, password
  reset, email verification and the Layout shell stay in the entry chunk.
* `src/components/Layout.jsx`: `<Suspense>` around `<Outlet/>` keeps the sidebar
  rendered while a page chunk downloads.
* `src/main.jsx`: on `vite:preloadError` (a tab opened before a deploy requests a
  chunk that no longer exists) the page reloads once per minute at most — the
  token survives in `sessionStorage`.
* `Dockerfile`: `RUN NODE_ENV=production npm run build`. **Found:** the checked-in
  local `.env` sets `NODE_ENV=development`, which makes local `npm run build` emit
  React's development build (2.37 MB, 22 dev-only markers). The container build was
  unaffected (`.env` is excluded) but the Windows on-prem path (`START-SERVER.bat`
  serving a local `dist/`) was. Build locally with `NODE_ENV=production`.

Result: entry chunk **983 kB → 218 kB** (245 → 68 kB gzip); Chart.js only ships in
the 197 kB Dashboard chunk.

### 4.7 NGINX (in place — verified)

`scripts/docker/nginx/templates/hris.conf.template`:

```nginx
# Vite build output: content-hashed file names => immutable
location ^~ /assets/ {
    proxy_cache            hris_assets;     # keys_zone in nginx.conf, 256 MB, 30 d
    proxy_cache_valid      200 30d;
    proxy_cache_lock       on;              # one upstream fetch per asset on a cold cache
    proxy_cache_use_stale  error timeout updating http_502 http_503 http_504;
    add_header Cache-Control "public, max-age=31536000, immutable" always;
}
# SPA shell: always revalidate so a deploy is picked up immediately
location / { add_header Cache-Control "no-cache" always; }
# API: PII — never cached anywhere
location ^~ /api/ { add_header Cache-Control "no-store" always; }
```

Also: `gzip_comp_level 5`, `http2 on`, TLS session cache, `limit_req` zones,
`client_body_timeout 30s`, request buffering (slow-client shield). The 30-day asset
cache doubles as protection for stale tabs: old chunk names remain fetchable after
a deploy until they age out.

### 4.8 Redis (rate limiting only)

```yaml
redis-server --requirepass "$REDISCLI_AUTH"
  --save "" --appendonly no         # counters are ephemeral: no disk I/O
  --maxmemory 128mb
  --maxmemory-policy noeviction     # fail closed (503) instead of silently dropping limits
  --rename-command FLUSHALL "" --rename-command FLUSHDB "" --rename-command CONFIG ""
```

Redis is deliberately **not** a data cache (§3.1). Its only job is shared request
budgets so limits survive restarts and would hold across replicas.

### 4.9 Back-pressure surfaced correctly

`GET /employees`, `GET /attendance`, `GET /attendance/months` and
`GET /payroll/summary` now return **503 + `Retry-After: 5` + `code: UNAVAILABLE`**
when the bounded pool sheds load, instead of a generic 500 (observed at 30
simultaneous org-wide month reads). Documented in `openapi.yaml`.

---

## 5. Results (before → after, same data, same container limits: 2 CPU / 1 GB)

| Measurement | Before | After |
|---|---|---|
| `/api/employees` size | 4,056,754 B | **334,814 B** (−92 %) |
| `/api/employees` p50 / 30-concurrent p50 | 110 ms / 2,149 ms | **53 ms / 401 ms** |
| HR & Payroll dashboard payroll data | 413 | **200, 12 ms, 815 B** |
| Org-wide month attendance | 413 | **200, 58 ms (8,800 rows)** |
| Attendance month list | 413 (full download) | **200, 8 ms, 241 B** |
| Payroll Generation attendance | 413 | **200, 1 request, 4,400 rows** (421-employee preview rendered) |
| Reports DTR requests per page load | 400 sequential | **1** |
| SPA entry chunk | 983 kB / 245 kB gz | **218 kB / 68 kB gz** |
| `index.html` p50 during login burst | 393 ms | **126 ms** |
| App memory under test | 182 MB | 128–136 MB |

Regression checks: backend Jest 63/63 suites (855 passed, 20 opt-in skipped);
frontend Vitest 14 files / 114 tests; production build; conformance 11/11
(check 12 skipped — canonical checkout unreachable); browser smoke test of login,
HR dashboard, Attendance Log, Reports and Payroll Generation preview.

---

## 6. Operations guide — maintain, monitor, purge

### 6.1 What is cached where, and how to purge it

| Layer | Contents | Invalidation on deploy | Manual purge |
|---|---|---|---|
| Browser | Hashed `/assets/*` (1 year, immutable); `index.html` revalidated every load | Automatic: new hashes; `index.html` is `no-cache` | Not needed. Users never need "hard refresh". |
| NGINX `proxy_cache` | Copies of hashed assets only (never API) | Not needed (new names) | `docker compose --env-file .env.production exec proxy sh -c 'rm -rf /var/cache/nginx/hris_assets/*'` then `… exec proxy nginx -s reload`. Only if a bad asset was served. |
| PostgreSQL buffers | Table/index pages | Automatic | Never purge; restart only for config changes. |
| Redis | Rate-limit counters (TTL'd) | Survive deploys by design | Prefer waiting for the window to expire (≤15 min). If an office is blocked now, list the scope's keys with `docker compose --env-file .env.production exec redis redis-cli --scan --pattern '<RATE_LIMIT_NAMESPACE>:<scope>:*'` (keys are `namespace:scope:subject`; subjects may be hashed) and `DEL` only the affected key. `FLUSHALL`/`FLUSHDB` are disabled on purpose. |
| Server-side data cache | none | — | — |

### 6.2 Routine monitoring

```bash
# Container CPU / memory (app should idle < 200 MB; DB < 1 GB)
docker stats --no-stream

# Slow statements (> 500 ms) in the PostgreSQL log
scripts/deploy.sh logs db | grep 'duration:'

# Top statements by total time (run as the superuser)
docker compose --env-file .env.production exec db sh -c \
 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "
  SELECT round(total_exec_time) AS total_ms, calls, round(mean_exec_time,1) AS mean_ms,
         rows, left(query, 120) AS query
  FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 15;"'

# Reset statistics after a deploy to measure the new release cleanly
…  -c "SELECT pg_stat_statements_reset();"

# 413 / 503 trends = data outgrowing a screen, or capacity pressure
scripts/deploy.sh logs app | grep -E 'exceeds .* rows|capacity is temporarily exhausted'

# Asset cache hit ratio (expect HIT after the first request per release)
curl -sI https://$APP_DOMAIN/assets/<file>.js | grep -i x-cache-status
```

Alert thresholds worth wiring into the Converge monitoring panel: host CPU > 80 %
for 10 min, memory > 85 %, disk > 80 %, any app container restart.

### 6.3 Rules for future changes (keep the gains)

1. **Never** filter with a function of an indexed column (`TO_CHAR(date)`,
   `date::text LIKE`, `EXTRACT(...) =`). Use half-open ranges.
2. Every list read is **bounded by a window or a filter** before it is shipped; dashboards
   use **aggregate endpoints**, never full lists.
3. List endpoints return **summaries**; documents (PDS, SALN) only on detail endpoints.
4. No per-row request loops from the browser (N+1); add a filtered or batch endpoint.
5. Add an index only with evidence: a `pg_stat_statements` top entry plus
   `EXPLAIN (ANALYZE, BUFFERS)` showing a scan; ship it as an idempotent
   `add-*-index.sql` in `STARTUP_MIGRATIONS`.
6. New page = `lazy()` import in `App.jsx`; new heavy library = imported only by the page that needs it.
7. Map `err.status === 503` to `503 + Retry-After` in any route you touch.

---

## 7. Deferred items & go-live gaps (owners to schedule)

| Item | Type | Trigger / note |
|---|---|---|
| Payroll Register period selector | **Go-live gap** | Register returns 413 after ~8 months of payroll. |
| Login gate bounded queue | Security-reviewed change | If users report "service unavailable" at sign-in peaks. |
| Shared route error mapper (503) | Refactor | 140 hand-written 500 handlers. |
| Email via outbox | Refactor | When auth routes are moved into `modules/identity`. |
| Self-hosted Inter font | UX/CSP | Google Fonts is CSP-blocked today. |
| Multi-replica app | Scale-out | Only if CPU-bound after the above; verify background jobs first. |
| `add-sub-units-rename.sql` re-run failure | Bug (pre-existing) | Fails on every boot after the first; see DEPLOY-CONVERGE.md §8. |

---

## 8. Method & reproducibility

* Throwaway containers on Docker Desktop 29.8.1: `postgres:18-alpine` loaded with
  `database/pcgg_hris_dummy.sql` (sanitised), scaled with synthetic rows: 400
  employees (`PERF-xxxx`, `@example.test`, synthetic ~10 KB PDS), 208,400 attendance
  rows (Nov 2024 – Oct 2026 weekdays), 19,200 payroll rows. No real data was used.
* App image built from this repo, run with `--cpus 2 --memory 1g`, Redis-backed limits.
* Latency: 15 sequential requests per endpoint (p50/p95) + 30 concurrent requests,
  authenticated as the dummy HR Administrator; `EXPLAIN (ANALYZE, BUFFERS)` for SQL.
* All containers, volumes and images were removed afterwards.
* Not measured: real WAN latency to Converge, real PDS compressibility (synthetic
  JSON compresses better than real data, so real gzip sizes will be larger), CrossChex
  sync load, and multi-hour soak behaviour.
