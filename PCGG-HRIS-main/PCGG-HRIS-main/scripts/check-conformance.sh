#!/usr/bin/env bash
# PCGG HRIS conformance checks — AGENTS.md "Precedence and enforcement".
#
# Usage (from anywhere inside the repo, Git Bash on Windows or any POSIX shell):
#   scripts/check-conformance.sh [BASE]      e.g. scripts/check-conformance.sh origin/backup-3.4
#   npm run check:conformance -- [BASE]
#
# BASE is the commit your work started from (default: HEAD, i.e. uncommitted changes
# only). Checks marked (diff) look only at lines added since BASE — committed,
# staged, unstaged and untracked — because the legacy code has known violations
# listed in AGENTS.md. All other checks scan the whole tree.
#
# Exit codes: 0 = all checks pass, 1 = at least one check failed, 2 = usage error.
# Requires: git, perl, grep, awk, sed (all ship with Git for Windows).

set -u
cd "$(dirname "$0")/.." || exit 2

BASE="${1:-HEAD}"
if ! git rev-parse --verify -q "${BASE}^{commit}" >/dev/null; then
  echo "error: unknown base commit '$BASE'" >&2
  exit 2
fi

failed=0

# Print "path:+line" for every line added since BASE under the given pathspecs,
# including untracked files (which `git diff` does not show).
added_lines() {
  git diff --relative -U0 --no-color "$BASE" -- "$@" 2>/dev/null | awk '
    /^\+\+\+ / { f = substr($0, 7); next }
    /^\+/      { print f ":" substr($0, 2) }'
  git ls-files --others --exclude-standard -- "$@" 2>/dev/null | while IFS= read -r f; do
    [ -f "$f" ] && sed "s|^|$f:|" "$f"
  done
}

changed_files() {
  { git diff --relative --name-only "$BASE" -- "$@" 2>/dev/null
    git ls-files --others --exclude-standard -- "$@" 2>/dev/null; } | sort -u
}

report() {
  local name="$1" out="$2"
  if [ -n "$out" ]; then
    echo "FAIL  $name"
    printf '%s\n' "$out" | sed 's/^/      /'
    failed=1
  else
    echo "ok    $name"
  fi
}

# 1. Frontend never talks to the database or reads DB secrets
report "1  frontend has no database access" "$(
  git grep --untracked -nE "require\(['\"]pg['\"]\)|from ['\"]pg['\"]|DATABASE_URL" -- src/ 2>/dev/null)"

# 2. (diff) Frontend HTTP only through src/utils/api.js
report "2  (diff) frontend calls the API only via src/utils/api.js" "$(
  added_lines src/ ':!src/utils/api.js' ':!*.test.*' | grep -E '(\bfetch\(|axios)')"

# 3. (diff) No new SQL in route or util files
report "3  (diff) no SQL added to server/routes or server/utils" "$(
  added_lines server/routes server/utils | grep -E '\.query\(')"

# 4. Modules receive the pool; they never import db.js
report "4  server/modules never import db.js" "$(
  git grep --untracked -nE "require\(['\"](\.\./)+db['\"]\)" -- server/modules/ 2>/dev/null)"

# 5. (diff) Only Identity writes the users table
report "5  (diff) only modules/identity writes users" "$(
  added_lines server/ ':!server/modules/identity/' ':!server/migrations/' ':!*.test.js' \
    | grep -iE '(INSERT INTO|UPDATE|DELETE FROM) +users\b')"

# 6. No internal error text returned on 500
#    Also catches a dynamic status that can be 500, e.g.
#    `const code = err.status || 500; res.status(code).json({ error: err.message })`.
report "6  no err.message in 500 responses" "$(
  git grep --untracked -nE "status\(500\).*err(or)?\.message" -- server/ 2>/dev/null
  git grep --untracked -nE "status\((code|status|statusCode|httpStatus)\)\.json\(\{ *error: *err(or)?\.message *\}\)" -- server/ 2>/dev/null)"

# 7. Every service has a co-located test
report "7  every service has a co-located test" "$(
  git ls-files --cached --others --exclude-standard -- ':(glob)server/modules/**/*-service.js' 2>/dev/null \
    | while IFS= read -r f; do [ ! -f "$f" ] || [ -f "${f%.js}.test.js" ] || echo "missing test: $f"; done)"

# 8. Every route is guarded (multi-line aware). Only routes/auth.js and
#    routes/auth-mfa.js may hold public endpoints; /api/health and the SPA
#    fallback ('*') are exempt.
report "8  every route has authenticate or a service verifier" "$(
  git ls-files --cached --others --exclude-standard -- server/routes server/index.js \
    | grep -vE 'routes/auth(-mfa)?\.js$' | while IFS= read -r f; do [ -f "$f" ] && echo "$f"; done \
    | xargs -r perl -0777 -ne '
        while (/\b(router|app)\.(get|post|put|patch|delete)\(\s*([^,]+?),(.{0,400}?)(?:async\s*)?\(\s*req\b/sg) {
          my ($m, $p, $mw) = ($2, $3, $4);
          next if $p =~ /^\s*["\x27]\*["\x27]\s*$/ || $p =~ /api\/health/;
          print "$ARGV: unguarded " . uc($m) . " $p\n"
            unless $mw =~ /authenticate|verifyHrddApiKey|verifyCrosschex\w*/;
        }')"

# 9. (diff) No hard deletes or destructive SQL (AGENTS.md §5 "Records retention")
report "9  (diff) no hard deletes / destructive SQL" "$(
  added_lines server/ ':!server/seed*.js' ':!server/clean-and-reseed.js' ':!*.test.js' \
    | grep -iE '(DELETE FROM|TRUNCATE|DROP (TABLE|COLUMN)|router\.delete\()')"

# 10. (diff) No real data, tokens or password hashes; only known files in database/
report "10 (diff) no real data, tokens or password hashes" "$(
  added_lines . ':!database/pcgg_hris_dummy.sql' ':!AGENTS.md' ':!docs/' ':!scripts/check-conformance.sh' \
    | grep -E '(@pcgg\.gov\.ph|eyJhbGci|\$2[aby]\$[0-9]{2}\$)'
  changed_files database/ | grep -vE '(pcgg_hris_dummy|schema)\.sql$|README\.md$')"

# 11. (diff) API contract first: route changes must update docs/api/openapi.yaml
api_changed="$(added_lines server/routes server/index.js \
  | grep -E "\b(router|app)\.(get|post|put|patch|delete|use)\(['\"\`]")"
spec_changed="$(changed_files docs/api/openapi.yaml)"
report "11 (diff) route changes are reflected in docs/api/openapi.yaml" "$(
  [ -n "$api_changed" ] && [ -z "$spec_changed" ] && {
    echo "routes added/changed but docs/api/openapi.yaml was not updated:"
    printf '%s\n' "$api_changed"; })"

# 12. Spec files are byte-identical to the canonical copies (AGENTS.md rule 1).
# The canonical checkout is marked by a `.spec-canonical` file at its root;
# SPEC_MASTER overrides where to look. Skipped (not failed) when unreachable.
spec_drift=""
if [ -f ".spec-canonical" ]; then
  echo "ok    12 spec files byte-identical to canonical (this checkout IS canonical)"
else
  MASTER=""
  for c in ${SPEC_MASTER:-} \
           "../../../PCGG-HRIS-3.2/PCGG-HRIS-REVISED-/PCGG-HRIS-main/PCGG-HRIS-main" \
           ../../../*/*/*/PCGG-HRIS-main; do
    [ -n "$c" ] && [ -f "$c/.spec-canonical" ] && { MASTER="$c"; break; }
  done
  if [ -n "$MASTER" ]; then
    for f in docs/setup/AGENTS.md docs/product/PRODUCT.md docs/api/openapi.yaml; do
      cmp -s "$f" "$MASTER/$f" 2>/dev/null \
        || spec_drift="${spec_drift}$f differs from canonical — run scripts/sync-spec.sh
"
    done
    report "12 spec files byte-identical to canonical" "$spec_drift"
  else
    echo "skip  12 spec files byte-identical to canonical (canonical checkout not reachable)"
  fi
fi

echo
if [ "$failed" -ne 0 ]; then
  echo "Conformance: FAILED (see AGENTS.md \"Precedence and enforcement\")."
  exit 1
fi
echo "Conformance: passed."
