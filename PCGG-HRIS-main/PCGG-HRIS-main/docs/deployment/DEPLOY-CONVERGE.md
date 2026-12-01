# Deploying PCGG HRIS on Converge Cloud (Docker Compose)

Operator guide for running the HRIS on a single Converge Cloud / enterprise cloud
VM with Docker Compose. It complements `AGENTS.md` §10 (which covers both the
split Render + Vercel + Neon path and this single-origin Docker alternative) and
must be read with `AGENTS.md` §5–§6 and §11 (pre-production security checklist).
It contains no secrets.

## 0. Application stack (determined from the repository)

| Component | Technology | Source of truth |
|-----------|-----------|-----------------|
| Frontend | React 18, React Router 6, Vite 5, Chart.js (SPA) | `package.json`, `src/` |
| Backend API | Node 20 (`.node-version`), Express 4, CommonJS | `server/package.json`, `server/index.js` |
| Database | PostgreSQL 17+ (schema dump made with PG 18, uses `\restrict`) | `AGENTS.md` §1/§6, `database/schema.sql` |
| Schema changes | Idempotent SQL in `STARTUP_MIGRATIONS`, applied on every app boot | `server/db.js` |
| Rate limiting | Redis — **mandatory** when `NODE_ENV=production` | `server/middleware/rate-limits.js` |
| Auth | JWT HS256 + bcrypt + TOTP MFA | `server/middleware/auth.js` |
| Security headers | helmet (CSP, HSTS with `FORCE_HTTPS`), `trust proxy = 1` | `server/index.js` |
| File storage | Local disk `server/uploads/{announcements,credentials,documents,dtr-corrections}` | `server/routes/*.js` |
| Integrations | HRDD leave webhook, CrossChex Cloud (Anviz FaceDeep 3), Gmail SMTP | `AGENTS.md` §7.1, `.env.example` |
| Health check | `GET /api/health` (no DB / Redis access) | `server/index.js` |

Express serves the built SPA from `dist/` with an SPA fallback, so a single
container serves both the UI and `/api/*` from one origin.

### Existing Neon databases with mixed object owners

Startup migrations require the connected PostgreSQL role to own each affected
object or inherit the owning role's privileges. Neon account ownership alone
does not confer SQL object ownership. A membership with `ADMIN TRUE` but
`INHERIT FALSE` can administer membership without authorizing table or function
changes.

For the existing `production / neondb` deployment, legacy objects belong to
`pcgg_hris_app` and Render connects as `neondb_owner`. After operator approval,
the existing membership was changed with:

```sql
GRANT pcgg_hris_app TO neondb_owner WITH INHERIT TRUE;
```

This preserves object ownership and data, but allows `neondb_owner` to exercise
the legacy owner's privileges, including schema changes. All startup migrations
remain enabled; no PDS skip setting is needed. Do not apply this grant to an
unrelated database or a restricted runtime role without reviewing its access
requirements. A separately managed migration deployment should use an owner
connection while the application uses a restricted query role.
Keep actual connection credentials out of tracked example files.

## 1. What runs where

```
Internet ──443/80──▶ [Converge firewall / security group]
                              │
                     ┌────────▼────────┐  network "edge"
                     │ proxy (nginx)   │  TLS, HTTP→HTTPS, slow-client bounds,
                     └────────┬────────┘  asset cache, coarse rate limits
                              │ :3000 (not published)
                     ┌────────▼────────┐
                     │ app (Node 20)   │  Express /api/* + built React SPA
                     └───┬─────────┬───┘
       network "backend" │         │  (internal: no internet, no published ports)
                ┌────────▼──┐  ┌───▼─────┐
                │ db (PG 18)│  │ redis 7 │  shared rate-limit counters
                └───────────┘  └─────────┘
   volumes: pcgg-hris-pgdata, pcgg-hris-uploads, pcgg-hris-nginx-cache
```

| File | Purpose |
|------|---------|
| `Dockerfile` | 3-stage build: Vite SPA → backend prod deps → slim non-root runtime with `tini` |
| `.dockerignore` | Keeps `.env*`, `database/`, uploads, seed/reset scripts and tests out of the image |
| `docker-compose.yml` | proxy + app + db + redis, isolated networks, named volumes, health checks |
| `.env.production.example` | Non-secret Compose defaults; `init` generates secrets in `.env.production` |
| `scripts/docker/db-init/01-init-database.sh` | First-boot DB role + schema + reference data |
| `scripts/docker/reference-data/` | Where reviewed reference-data `*.sql` goes (see its README) |
| `scripts/docker/nginx/` | `nginx.conf`, site template, TLS/proxy/header snippets |
| `scripts/deploy.sh` | init, deploy (+auto-rollback), rollback, certs, backup, status, logs |
| [`PERFORMANCE-ARCHITECTURE.md`](../architecture/PERFORMANCE-ARCHITECTURE.md) | Performance analysis, optimization decision matrix, tuning rationale, cache/monitoring runbook |

Design decisions taken from the codebase:

- **Single origin.** Express already serves `dist/` with an SPA fallback, so the SPA
  is built with `VITE_API_BASE` unset and calls the relative `/api`.
- **PostgreSQL 18 image.** `database/schema.sql` is a PG 18 `pg_dump` using
  `\restrict`; the spec requires PG 17+.
- **Redis is mandatory**: with `NODE_ENV=production` the API refuses to start
  without `RATE_LIMIT_REDIS_URL`.
- **`FORCE_HTTPS=true`** with NGINX setting `X-Forwarded-Proto`; Express has
  `trust proxy = 1`, and NGINX overwrites `X-Forwarded-For` so client IPs in rate
  limits and the audit trail cannot be spoofed.
- **No new top-level folders** (AGENTS.md §2): tooling lives in `scripts/`, docs in `docs/`.

## 2. Converge Cloud network and firewall configuration

Configure these in the Converge cloud panel (security group / virtual firewall)
**and** keep the VM's host firewall consistent.

### Inbound

| Port | Proto | Source | Purpose |
|------|-------|--------|---------|
| 443 | TCP | `0.0.0.0/0` (or PCGG office/VPN ranges if HRIS is internal-only) | HTTPS — application, HRDD webhook, CrossChex webhook |
| 80 | TCP | `0.0.0.0/0` | Let's Encrypt HTTP-01 + redirect to HTTPS. May be closed if you use a CA-issued certificate and don't need the redirect |
| 22 | TCP | **Admin/VPN IPs only** | SSH. Key-only auth, no root login. Never open to the world |

**Do not open** 3000 (Node), 5432 (PostgreSQL) or 6379 (Redis). The stack never
publishes them; keep them closed in the panel anyway as defence in depth.

If HRIS should be internal-only, restrict 443 to PCGG's public NAT/VPN ranges — but
then add the **HRDD** system's egress IPs and, if the CrossChex webhook is used,
**Anviz CrossChex Cloud's** egress IPs (ask Anviz), or rely on CrossChex *pull* sync.

### Outbound (egress) from the VM

| Destination | Port | Purpose |
|-------------|------|---------|
| `api.<region>.crosschexcloud.com` | 443 | CrossChex pull sync (if enabled) |
| `smtp.gmail.com` | 465/587 | Verification / password-reset email (`server/utils/email.js` uses Gmail) |
| Docker Hub, `registry.npmjs.org`, `deb.debian.org`, GitHub | 443 | Image pulls and builds, `git pull` |
| `acme-v02.api.letsencrypt.org` | 443 | Certificate issuance/renewal |
| NTP | 123/UDP | Clock sync (JWT expiry, TOTP MFA, attendance) |

### Docker and host firewalls

Docker inserts its own iptables rules: **published ports bypass UFW/firewalld**.
That is why only the proxy publishes ports and the database/Redis are on an
`internal` network. Treat the **Converge panel** firewall as the authoritative
perimeter control. Setting `HTTP_BIND_ADDR`/`HTTPS_BIND_ADDR` to a private IP limits
exposure to one interface when a Converge load balancer fronts the VM.

### Behind a Converge load balancer

If a Converge L7 load balancer terminates TLS in front of the VM, NGINX sees the
LB's IP. Add to `scripts/docker/nginx/nginx.conf` (http block):

```nginx
set_real_ip_from <LB private subnet>;   # e.g. 10.0.0.0/24
real_ip_header   X-Forwarded-For;
real_ip_recursive on;
```

and keep TLS between the LB and NGINX (or bind :80/:443 to the private IP only).

## 3. One-time server preparation

Ubuntu 22.04/24.04 LTS VM, 2 vCPU / 4 GB RAM / 40 GB SSD minimum; a separate data
disk mounted at `/var/lib/docker` (or `/opt/pcgg-hris`) is recommended.

```bash
# OS updates + unattended security upgrades
sudo apt-get update && sudo apt-get -y upgrade
sudo apt-get install -y ca-certificates curl git openssl unattended-upgrades
sudo timedatectl set-timezone Asia/Manila

# Docker Engine + Compose v2 (official repository)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER" && newgrp docker

# Dedicated directories outside the repo (certificates, backups)
sudo mkdir -p /opt/pcgg-hris && sudo chown "$USER" /opt/pcgg-hris

# SSH hardening (after confirming key login works)
sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
sudo systemctl restart ssh
```

Docker daemon log rotation is set per container in `docker-compose.yml`.

## 4. First deployment

```bash
git clone https://github.com/Deras212/PCGG-HRIS-CROSSCHEX-IMPLEMENTATION.git /opt/pcgg-hris/src
cd /opt/pcgg-hris/src/PCGG-HRIS-main/PCGG-HRIS-main

scripts/deploy.sh init          # creates .env.production (600) with generated secrets,
                                # TLS + backup dirs, temporary self-signed certificate
nano .env.production            # set APP_DOMAIN, LETSENCRYPT_EMAIL, SMTP_*, integrations

# Optional but required before go-live: reviewed reference data
#   cp reference-data.sql scripts/docker/reference-data/10-reference-data.sql

scripts/deploy.sh deploy        # build, start, wait for health, smoke test
scripts/deploy.sh issue-cert    # once DNS A record -> VM public IP is live
```

Add `APP_DOMAIN` and `LETSENCRYPT_EMAIL` to `.env.production`; they are not
included in the non-secret defaults template. Add optional SMTP and integration
credentials privately as needed. Render uses its own dashboard environment
settings, not this Compose template.

Point the DNS **A record** for `APP_DOMAIN` at the VM's public IP (Converge
elastic/floating IP) before `issue-cert`. To use a CA-issued government
certificate instead, place `fullchain.pem` (certificate + intermediates) and
`privkey.pem` in `$TLS_DIR/live/` and run `docker compose --env-file .env.production exec proxy nginx -s reload`.

### Database initialization (first spin-up only)

When the `pcgg-hris-pgdata` volume is empty, the PostgreSQL image runs
`scripts/docker/db-init/01-init-database.sh`, which:

1. creates the **application role** (`POSTGRES_APP_USER`): `LOGIN`, no superuser,
   no `CREATEDB`/`CREATEROLE`, and makes it owner of the HRIS database so the
   app's idempotent startup migrations can `ALTER` its own tables;
2. revokes `CONNECT`/`CREATE` from `PUBLIC`;
3. loads `database/schema.sql` (schema only, no rows) **as the application role**;
4. loads every `*.sql` in `REFERENCE_DATA_DIR` (alphabetical, one transaction each).

Then, on every app boot, `server/db.js` applies `STARTUP_MIGRATIONS` (idempotent;
`seed-*` files are skipped). The dummy dump and `full-backup.sql` are **never**
mounted into any container.

Remaining one-time provisioning steps (AGENTS.md §6 "Preparing the production database"):

```bash
scripts/deploy.sh seed-plantilla   # official plantilla, after org reference data exists
```

> **First administrator — open gap.** AGENTS.md §6 step 4 requires a one-time
> provisioning script that creates the first administrator with a random temporary
> password and forced change on first login. It does not exist in this checkout
> yet (`docs/system/CURRENT-STATE.md`). Build it in `server/modules/identity/` before go-live;
> do not insert users with raw SQL and do not use seed scripts.

Re-running `init-database.sh` requires an empty volume. **Never** run
`docker compose down -v` or `docker volume rm pcgg-hris-pgdata` on a server that
holds real data.

## 5. Routine operations

| Task | Command |
|------|---------|
| Deploy latest `git` revision | `scripts/deploy.sh deploy` |
| Deploy working tree without pulling | `scripts/deploy.sh deploy --no-pull` |
| Roll back to the previous image | `scripts/deploy.sh rollback` |
| Status / health | `scripts/deploy.sh status` |
| Logs | `scripts/deploy.sh logs app` |
| Backup DB + uploads | `scripts/deploy.sh backup` |
| Renew certificate | `scripts/deploy.sh renew-cert` |

`deploy` keeps the running image as `pcgg-hris-app:previous`, tags each build
with the git revision, and automatically rolls back if the new app is not healthy
within `HEALTH_TIMEOUT_SECONDS` (default 300). Schema changes are forward-only
idempotent migrations, so an app rollback does not roll back the database.

Suggested crontab (`crontab -e` as the deploy user):

```cron
30 1 * * *  cd /opt/pcgg-hris/src/PCGG-HRIS-main/PCGG-HRIS-main && scripts/deploy.sh backup     >> /opt/pcgg-hris/backup.log 2>&1
15 3 * * 1  cd /opt/pcgg-hris/src/PCGG-HRIS-main/PCGG-HRIS-main && scripts/deploy.sh renew-cert >> /opt/pcgg-hris/cert.log   2>&1
```

Backups: copy `BACKUP_DIR` off the VM (Converge object storage / volume snapshots,
encrypted, inside the hosting provider — AGENTS.md §6 step 7). Nothing is pruned
automatically: disposal of HR records needs NAP authority (AGENTS.md §5).
Test a restore into a **throwaway** stack regularly:
`pg_restore --no-owner --role=<app role> -d <db> <file>.dump`.

## 6. Security hardening summary

Already enforced by this stack:

- **Containers**: app runs as `node` (non-root), read-only root filesystem
  (writable: uploads volume + `/tmp` tmpfs), `cap_drop: ALL`,
  `no-new-privileges`, memory limit; Redis runs as `redis`; code inside the image
  is root-owned and not writable by the app user.
- **Image content**: no `.env`, no database dumps, no uploads, no seed/reset
  scripts (destructive seeds cannot be run in production), no tests.
- **Secrets**: only in `.env.production` (mode 600, git-ignored), generated with
  `openssl rand`; the app container receives an explicit allow-list of variables,
  so the DB superuser and Redis credentials never enter it.
- **Database**: not published, internal network with no internet egress,
  SCRAM-SHA-256 auth, data checksums, least-privilege app role.
- **Debug mode off**: `NODE_ENV=production` (stack traces never reach clients — the
  global error handler returns generic 500s), no source maps in the Vite build,
  `server_tokens off`, `X-Powered-By` removed.
- **Sessions**: JWT bearer tokens signed with a ≥64-char `JWT_SECRET`; HTTPS-only
  with HSTS (`FORCE_HTTPS=true`); `Cache-Control: no-store` on every `/api/*`
  response; TOTP MFA available; login/reset endpoints rate limited at NGINX and in
  the app (Redis-backed).
- **TLS**: TLS 1.2/1.3 only, Mozilla intermediate ciphers, no session tickets,
  TLS refused for unknown hostnames/direct-IP scans.
- **Headers**: helmet CSP/XFO/nosniff/Referrer-Policy from the app;
  Permissions-Policy added at the edge.
- **Logs**: NGINX logs the path without query string (legacy `?secret=`).

Operator checklist before real employee data (in addition to AGENTS.md §11):

- [ ] Rotate every secret generated during testing; `JWT_SECRET` rotation logs everyone out.
- [ ] Converge panel: only 443 (+80) public, 22 restricted; 3000/5432/6379 closed.
- [ ] Real certificate installed (`issue-cert` or CA-issued); SSL Labs grade A.
- [ ] `SMTP_*` set, verification/reset emails tested.
- [ ] `CROSSCHEX_DEVICE_SERIALS` set if CrossChex is enabled.
- [ ] Reference data reviewed and loaded; first administrator created (gap above).
- [ ] Nightly backup + off-VM copy + one restore drill done.
- [ ] VM disk encryption / Converge volume encryption enabled; OS auto-updates on.
- [ ] Replace the shared `pcgg1234` default employee password (AGENTS.md §11).

## 7. Verification performed (2026-10-30)

Run locally on Docker Desktop 29.8.1 (Windows, Git Bash) with throwaway secrets,
a self-signed certificate for `hris.localtest.me` and ports bound to 127.0.0.1,
using `scripts/deploy.sh` itself. The test stack, volumes, images and secrets were
removed afterwards. Not yet performed on a Converge VM.

| Area | Check | Result |
|------|-------|--------|
| Image | Multi-stage build | Pass — 402 MB runtime image |
| Image | No `.env`, seed/reset scripts, tests or dumps inside | Pass |
| Image | Runs as uid 1000 (`node`), code not writable | Pass |
| Deploy script | `init` (dirs + temporary certificate), `deploy`, redeploy, `rollback`, `backup`, `status` | Pass |
| Database init | App role created (non-superuser, no CREATEDB/CREATEROLE); schema loaded as app role; all tables owned by it; 0 user rows | Pass |
| Database | SCRAM-SHA-256, data checksums on, no host port published, no internet egress | Pass |
| Migrations | All `STARTUP_MIGRATIONS` verified on first boot as the app role; 48 PH holidays generated | Pass |
| Migrations | Second boot | At the time, `add-sub-units-rename.sql` failed with a duplicate key; the migration has since been corrected. |
| Redis | Password required; `FLUSHALL` disabled; runs as non-root | Pass |
| App container | Read-only root FS, uploads writable, all capabilities dropped, no DB-superuser/Redis secrets in env | Pass |
| NGINX | HTTP → HTTPS 301; HSTS, CSP, XFO, nosniff, Referrer/Permissions-Policy present | Pass |
| NGINX | SPA deep link returns `index.html`; hashed assets `immutable` and cached (MISS → HIT) | Pass |
| NGINX | `/api/*` returns `Cache-Control: no-store`; unauthenticated → 401; bad login → 401 | Pass |
| NGINX | TLS to unknown host/IP refused; `/.env` → 404; 21 MB API body → 413; 300 kB CrossChex webhook → 413 | Pass |
| Backup | `pg_dump` custom format verified with `pg_restore --list`; uploads archived | Pass |

Not tested: automatic rollback after a *failed* health check, Let's Encrypt
issuance (needs public DNS), SMTP delivery, CrossChex/HRDD integrations, load.

## 8. Known issues and go-live gaps

1. **No first-administrator provisioning script** (AGENTS.md §6 step 4).
2. **No reviewed reference data file** (salary grades, departments, holidays…;
   AGENTS.md §6 step 3).
3. **Executable bits**: commit the scripts with
   `git add --chmod=+x scripts/deploy.sh scripts/docker/db-init/01-init-database.sh`
   (a Windows checkout does not record them).

## 9. Troubleshooting

| Symptom | Check |
|---------|-------|
| `app` restarts with `RATE_LIMIT_REDIS_URL is required` | `REDIS_PASSWORD` set; `redis` healthy |
| `Database connection failed` | `db` healthy; first-boot init errors in `scripts/deploy.sh logs db` |
| Init failed half-way on first boot | Volume holds a partial DB: on a **new, empty** server only, `docker compose --env-file .env.production down` then `docker volume rm pcgg-hris-pgdata` and redeploy |
| 413 on uploads | Body > 20 MB (`/api/*`) or > 256 kB (CrossChex webhook) — by design |
| 429 from NGINX for a whole office | Office shares one NAT IP: raise `hris_api`/`hris_auth` rates in `nginx.conf` |
| Browser shows old UI after deploy | `index.html` is `no-cache`; hard-refresh once. Assets are content-hashed |
| CrossChex webhook rejected | Header secret matches `CROSSCHEX_WEBHOOK_SECRET`; device serial is listed |
