#!/usr/bin/env bash
# =============================================================================
# PCGG HRIS — deployment helper for the Docker Compose stack (Converge Cloud VM)
#
# Usage:  scripts/deploy.sh <command> [options]
#
#   init             First-time host setup: create .env.production with generated
#                    secrets, TLS/backup directories, temporary self-signed cert.
#   deploy           (default) Preflight checks, git pull --ff-only, build image,
#                    start/upgrade the stack, wait for health, smoke test.
#                    Rolls back automatically if the new app is unhealthy.
#                    Options: --no-pull   deploy the working tree as-is
#   rollback         Re-deploy the previously running app image.
#   issue-cert       Obtain a Let's Encrypt certificate for APP_DOMAIN (HTTP-01).
#   renew-cert       Renew certificates if due and reload NGINX (run from cron).
#   backup           pg_dump (custom format) + uploads archive into BACKUP_DIR.
#   seed-plantilla   One-time: load the official 212-item plantilla (asks to confirm).
#   status           Show container state and health.
#   logs [service]   Follow logs (default: all services).
#   stop             Stop containers. Volumes (database, uploads) are kept.
#
# Environment: ENV_FILE (default: <project>/.env.production)
#
# Safety: this script never runs `docker compose down -v`, never deletes
# volumes or backups, and never loads dummy/seed data into the database.
# =============================================================================
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# `pwd -W` (Git Bash on Windows only) yields C:/... paths that docker.exe understands.
PROJECT_DIR="$(cd -- "$SCRIPT_DIR/.." && { pwd -W 2>/dev/null || pwd; })"
# Git Bash: stop MSYS rewriting arguments such as openssl -subj "/CN=..." into paths.
export MSYS_NO_PATHCONV=1
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
ENV_TEMPLATE="$PROJECT_DIR/.env.production.example"
COMPOSE_FILE="$PROJECT_DIR/docker-compose.yml"
HEALTH_TIMEOUT_SECONDS="${HEALTH_TIMEOUT_SECONDS:-300}"

cd "$PROJECT_DIR"

# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
log()  { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m[  ok  ]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[ warn ]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[error ]\033[0m %s\n' "$*" >&2; exit 1; }

compose() {
  docker compose --project-directory "$PROJECT_DIR" -f "$COMPOSE_FILE" \
    --env-file "$ENV_FILE" "$@"
}

# Read KEY from the env file without sourcing it (values may contain spaces).
env_get() {
  local key="$1" default="${2:-}" value
  value="$(awk -v k="$key" 'index($0, k "=") == 1 { print substr($0, length(k) + 2); exit }' "$ENV_FILE" 2>/dev/null || true)"
  value="${value%\"}"; value="${value#\"}"
  printf '%s' "${value:-$default}"
}

require_cmd() { command -v "$1" >/dev/null 2>&1 || die "'$1' is required but not installed."; }

require_env_file() {
  [[ -f "$ENV_FILE" ]] || die "$ENV_FILE not found. Run: scripts/deploy.sh init"
}

app_image()  { printf '%s' "$(env_get APP_IMAGE pcgg-hris-app)"; }
app_tag()    { printf '%s' "$(env_get APP_TAG latest)"; }
tls_dir()    { printf '%s' "$(env_get TLS_DIR /opt/pcgg-hris/tls)"; }
backup_dir() { printf '%s' "$(env_get BACKUP_DIR /opt/pcgg-hris/backups)"; }

file_mode() { stat -c '%a' "$1" 2>/dev/null || stat -f '%Lp' "$1"; }

ensure_dir() {
  local dir="$1"
  mkdir -p "$dir" 2>/dev/null || die "Cannot create $dir. Run once: sudo mkdir -p '$dir' && sudo chown \"\$USER\" '$dir'"
}

# ---------------------------------------------------------------------------
# init
# ---------------------------------------------------------------------------
generate_secret() { openssl rand -hex "${1:-32}"; }

cmd_init() {
  require_cmd docker
  require_cmd openssl
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 plugin is required (docker compose ...)."

  if [[ -f "$ENV_FILE" ]]; then
    log "$ENV_FILE already exists — leaving secrets untouched."
  else
    [[ -f "$ENV_TEMPLATE" ]] || die "Template $ENV_TEMPLATE is missing."
    if grep -Eq '^(POSTGRES_SUPERUSER_PASSWORD|POSTGRES_APP_PASSWORD|REDIS_PASSWORD|JWT_SECRET)=' "$ENV_TEMPLATE"; then
      die "Remove generated secret entries from $ENV_TEMPLATE before initialization."
    fi
    log "Creating $ENV_FILE with freshly generated secrets"
    (
      umask 077
      superuser_password="$(generate_secret 32)"
      app_password="$(generate_secret 32)"
      redis_password="$(generate_secret 32)"
      jwt_secret="$(generate_secret 48)"
      {
        cat "$ENV_TEMPLATE"
        printf '\n# Generated secrets\nPOSTGRES_SUPERUSER_PASSWORD=%s\nPOSTGRES_APP_PASSWORD=%s\nREDIS_PASSWORD=%s\nJWT_SECRET=%s\n' \
          "$superuser_password" "$app_password" "$redis_password" "$jwt_secret"
      } > "$ENV_FILE"
    )
    ok "Secrets generated. Now edit APP_DOMAIN, LETSENCRYPT_EMAIL, SMTP_* (and integrations) in $ENV_FILE"
  fi
  chmod 600 "$ENV_FILE"

  local tls bkp
  tls="$(tls_dir)"; bkp="$(backup_dir)"
  ensure_dir "$tls/live"; ensure_dir "$tls/acme"; ensure_dir "$tls/letsencrypt"
  ensure_dir "$bkp"; chmod 700 "$bkp"
  ensure_tls
  ok "Host prepared. Next: review $ENV_FILE, then run: scripts/deploy.sh deploy"
}

# Temporary self-signed certificate so NGINX can start before Let's Encrypt
# (or the agency's commercial certificate) is installed.
ensure_tls() {
  local tls domain
  tls="$(tls_dir)"; domain="$(env_get APP_DOMAIN localhost)"
  ensure_dir "$tls/live"; ensure_dir "$tls/acme"
  if [[ -s "$tls/live/fullchain.pem" && -s "$tls/live/privkey.pem" ]]; then
    return 0
  fi
  require_cmd openssl
  # Ignore a stale OPENSSL_CONF (e.g. left by other installers) that openssl cannot read.
  if [[ -n "${OPENSSL_CONF:-}" && ! -r "$OPENSSL_CONF" ]]; then unset OPENSSL_CONF; fi
  warn "No certificate in $tls/live — generating a TEMPORARY self-signed cert for $domain"
  ( umask 077
    openssl req -x509 -nodes -quiet -newkey rsa:2048 -days 30 \
      -subj "/CN=$domain" -addext "subjectAltName=DNS:$domain" \
      -keyout "$tls/live/privkey.pem" -out "$tls/live/fullchain.pem" 2>&1 >/dev/null ) \
    || die "openssl could not create the temporary certificate (see message above)."
  chmod 644 "$tls/live/fullchain.pem"
  warn "Replace it: scripts/deploy.sh issue-cert  (or copy your CA-issued fullchain.pem/privkey.pem there)"
}

# ---------------------------------------------------------------------------
# preflight
# ---------------------------------------------------------------------------
preflight() {
  require_cmd docker
  require_cmd git
  docker compose version >/dev/null 2>&1 || die "Docker Compose v2 plugin is required."
  require_env_file

  local mode; mode="$(file_mode "$ENV_FILE")"
  if [[ "$mode" != "600" && "$mode" != "400" ]]; then
    warn "$ENV_FILE has mode $mode — tightening to 600"
    chmod 600 "$ENV_FILE"
  fi

  grep -q '=CHANGE_ME$' "$ENV_FILE" && die "$ENV_FILE still contains CHANGE_ME placeholders."

  local domain; domain="$(env_get APP_DOMAIN)"
  [[ -n "$domain" ]] || die "APP_DOMAIN is empty."
  [[ "$domain" == *example* ]] && die "APP_DOMAIN is still the example value ($domain)."

  local key value
  for key in POSTGRES_SUPERUSER_PASSWORD POSTGRES_APP_PASSWORD REDIS_PASSWORD; do
    value="$(env_get "$key")"
    (( ${#value} >= 24 )) || die "$key must be at least 24 characters."
    [[ "$value" =~ ^[A-Za-z0-9._~-]+$ ]] || die "$key must be URL-safe (use: openssl rand -hex 32)."
  done
  value="$(env_get JWT_SECRET)"
  (( ${#value} >= 64 )) || die "JWT_SECRET must be at least 64 characters (openssl rand -hex 48)."

  if [[ "$(env_get CROSSCHEX_ENABLED false)" == "true" ]]; then
    [[ -n "$(env_get CROSSCHEX_DEVICE_SERIALS)" ]] || die "CROSSCHEX_ENABLED=true requires CROSSCHEX_DEVICE_SERIALS in production."
    [[ -n "$(env_get CROSSCHEX_API_KEY)" && -n "$(env_get CROSSCHEX_API_SECRET)" ]] || die "CrossChex API key/secret are required when enabled."
  fi
  [[ -n "$(env_get SMTP_USER)" ]] || warn "SMTP_USER is empty — email verification/password reset emails will not be sent."

  [[ -s "$PROJECT_DIR/database/schema.sql" ]] || die "database/schema.sql is missing (needed for first-boot DB init)."

  compose config --quiet || die "docker-compose.yml failed validation."
  ensure_tls
  ok "Preflight checks passed"
}

wait_for_app() {
  local cid status waited=0
  cid="$(compose ps -q app)"
  [[ -n "$cid" ]] || return 1
  while (( waited < HEALTH_TIMEOUT_SECONDS )); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$cid" 2>/dev/null || echo missing)"
    case "$status" in
      healthy) return 0 ;;
      unhealthy|exited|dead|missing) return 1 ;;
    esac
    sleep 5; waited=$(( waited + 5 ))
  done
  return 1
}

reload_proxy() {
  # Re-resolves the "app" upstream after the container was recreated.
  if [[ -n "$(compose ps -q proxy)" ]]; then
    compose exec -T proxy nginx -t >/dev/null 2>&1 || die "NGINX config test failed: compose exec proxy nginx -t"
    compose exec -T proxy nginx -s reload >/dev/null
  fi
}

smoke_test() {
  local domain; domain="$(env_get APP_DOMAIN)"
  if command -v curl >/dev/null 2>&1; then
    if curl -fsS -k --max-time 10 --resolve "$domain:443:127.0.0.1" "https://$domain/api/health" >/dev/null; then
      ok "Smoke test: https://$domain/api/health responded through NGINX"
    else
      warn "Smoke test through NGINX failed — check: scripts/deploy.sh logs proxy"
    fi
  fi
}

# ---------------------------------------------------------------------------
# deploy / rollback
# ---------------------------------------------------------------------------
cmd_deploy() {
  local pull=true
  for arg in "$@"; do
    case "$arg" in
      --no-pull) pull=false ;;
      *) die "Unknown option for deploy: $arg" ;;
    esac
  done

  preflight

  if $pull; then
    if git -C "$PROJECT_DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
      log "Pulling latest code (fast-forward only)"
      git -C "$PROJECT_DIR" pull --ff-only
    else
      warn "Not a git checkout — deploying files as they are."
    fi
  fi
  local revision; revision="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"

  local image tag; image="$(app_image)"; tag="$(app_tag)"
  if docker image inspect "$image:$tag" >/dev/null 2>&1; then
    docker tag "$image:$tag" "$image:previous"
    log "Current image saved as $image:previous (rollback target)"
  fi

  log "Building $image:$tag at revision $revision"
  compose build --pull app
  [[ "$revision" != unknown ]] && docker tag "$image:$tag" "$image:$revision"

  log "Starting / upgrading the stack"
  compose pull --quiet proxy db redis
  if ! compose up -d --remove-orphans; then
    warn "docker compose up reported an error"
  fi

  log "Waiting for the app to become healthy (timeout ${HEALTH_TIMEOUT_SECONDS}s)"
  if ! wait_for_app; then
    compose logs --tail=80 app >&2 || true
    if docker image inspect "$image:previous" >/dev/null 2>&1; then
      warn "New release is unhealthy — rolling back to $image:previous"
      cmd_rollback
      die "Deployment of $revision failed and was rolled back."
    fi
    die "App is unhealthy and no previous image exists to roll back to."
  fi

  # Make sure the proxy is up (first deploy) and points at the new container.
  compose up -d proxy
  reload_proxy
  smoke_test
  docker image prune -f >/dev/null || true
  ok "Deployed revision $revision"
  compose ps
}

cmd_rollback() {
  require_env_file
  local image tag; image="$(app_image)"; tag="$(app_tag)"
  docker image inspect "$image:previous" >/dev/null 2>&1 || die "No $image:previous image to roll back to."
  log "Rolling back app to $image:previous"
  docker tag "$image:previous" "$image:$tag"
  compose up -d --no-build --no-deps app
  wait_for_app || die "Rolled-back app is not healthy either — inspect: scripts/deploy.sh logs app"
  reload_proxy
  ok "Rollback complete"
}

# ---------------------------------------------------------------------------
# TLS certificates (Let's Encrypt, HTTP-01 webroot)
# ---------------------------------------------------------------------------
certbot_run() {
  local tls; tls="$(tls_dir)"
  docker run --rm \
    -v "$tls/letsencrypt:/etc/letsencrypt" \
    -v "$tls/acme:/var/www/acme" \
    -v "$tls/live:/tls-live" \
    "$@"
}

install_le_cert() {
  local domain; domain="$(env_get APP_DOMAIN)"
  # Copy (dereferencing symlinks) inside a container: /etc/letsencrypt is root-owned.
  certbot_run --entrypoint sh certbot/certbot -c "
    set -e
    cp -L /etc/letsencrypt/live/$domain/fullchain.pem /tls-live/fullchain.pem
    cp -L /etc/letsencrypt/live/$domain/privkey.pem   /tls-live/privkey.pem
    chmod 644 /tls-live/fullchain.pem
    chmod 600 /tls-live/privkey.pem"
}

cmd_issue_cert() {
  preflight
  local domain email; domain="$(env_get APP_DOMAIN)"; email="$(env_get LETSENCRYPT_EMAIL)"
  [[ -n "$email" && "$email" != *example* ]] || die "Set LETSENCRYPT_EMAIL in $ENV_FILE."
  [[ -n "$(compose ps -q proxy)" ]] || die "Start the stack first (scripts/deploy.sh deploy) so NGINX can answer the ACME challenge."
  log "Requesting Let's Encrypt certificate for $domain (port 80 must be reachable from the internet)"
  certbot_run certbot/certbot certonly --webroot -w /var/www/acme \
    -d "$domain" --email "$email" --agree-tos --no-eff-email \
    --non-interactive --keep-until-expiring
  install_le_cert
  reload_proxy
  ok "Certificate installed for $domain"
}

cmd_renew_cert() {
  require_env_file
  local domain; domain="$(env_get APP_DOMAIN)"
  if [[ ! -f "$(tls_dir)/letsencrypt/renewal/$domain.conf" ]]; then
    log "No Let's Encrypt certificate is managed for $domain — nothing to renew."
    return 0
  fi
  certbot_run certbot/certbot renew --non-interactive --quiet
  install_le_cert
  reload_proxy
  ok "Certificate renewal check complete"
}

# ---------------------------------------------------------------------------
# backup
# ---------------------------------------------------------------------------
cmd_backup() {
  require_env_file
  local bkp ts image tag dump uploads
  bkp="$(backup_dir)"; ensure_dir "$bkp"; chmod 700 "$bkp"
  ts="$(date +%Y%m%d-%H%M%S)"
  dump="$bkp/pcgg_hris_${ts}.dump"
  uploads="$bkp/uploads_${ts}.tar.gz"
  umask 077

  log "Dumping database to $dump"
  # shellcheck disable=SC2016  # expanded inside the db container
  compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --compress=6' > "$dump"
  compose exec -T db pg_restore --list < "$dump" >/dev/null || die "Backup verification failed: $dump is not a valid archive."

  log "Archiving uploads volume to $uploads"
  image="$(app_image)"; tag="$(app_tag)"
  docker run --rm --network none -v pcgg-hris-uploads:/data:ro --entrypoint tar \
    "$image:$tag" -czf - -C /data . > "$uploads"

  ok "Backup complete ($(du -h "$dump" | cut -f1) database, $(du -h "$uploads" | cut -f1) uploads)"
  warn "Copy backups off this VM (Converge object storage / snapshot). They are never pruned automatically: HR records may only be disposed of with NAP authority (AGENTS.md §5)."
}

# ---------------------------------------------------------------------------
# one-time data provisioning
# ---------------------------------------------------------------------------
cmd_seed_plantilla() {
  require_env_file
  local db; db="$(env_get POSTGRES_DB pcgg_hris)"
  warn "This loads server/migrations/seed-official-plantilla.sql (official 212-item plantilla)."
  warn "Run it once, after departments/divisions/sub-units reference data exists."
  read -r -p "Type the database name ($db) to continue: " answer
  [[ "$answer" == "$db" ]] || die "Aborted."
  compose exec -T app node server/run-migration.js seed-official-plantilla.sql
  ok "Plantilla seed applied"
}

# ---------------------------------------------------------------------------
# misc
# ---------------------------------------------------------------------------
cmd_status() { require_env_file; compose ps; }
cmd_logs()   { require_env_file; compose logs -f --tail=200 "$@"; }
cmd_stop()   { require_env_file; compose stop; ok "Stopped. Data volumes are preserved."; }

usage() { sed -n '2,27p' "$0" | sed 's/^# \{0,1\}//'; }

main() {
  local cmd="${1:-deploy}"; shift || true
  case "$cmd" in
    init)            cmd_init "$@" ;;
    deploy)          cmd_deploy "$@" ;;
    rollback)        cmd_rollback "$@" ;;
    issue-cert)      cmd_issue_cert "$@" ;;
    renew-cert)      cmd_renew_cert "$@" ;;
    backup)          cmd_backup "$@" ;;
    seed-plantilla)  cmd_seed_plantilla "$@" ;;
    status)          cmd_status "$@" ;;
    logs)            cmd_logs "$@" ;;
    stop)            cmd_stop "$@" ;;
    -h|--help|help)  usage ;;
    *) usage; die "Unknown command: $cmd" ;;
  esac
}

main "$@"
