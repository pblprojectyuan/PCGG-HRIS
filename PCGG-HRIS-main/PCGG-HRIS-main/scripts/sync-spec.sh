#!/usr/bin/env bash
# Sync the canonical spec files into this checkout.
#
# The spec is a fixed set of files, byte-identical in every checkout
# (AGENTS.md rule 1):
#   docs/setup/AGENTS.md, docs/product/PRODUCT.md, docs/api/openapi.yaml
# The canonical copy lives in the checkout that contains a `.spec-canonical`
# file at its root (today: the 3.2 working tree). Per-checkout facts belong in
# docs/system/CURRENT-STATE.md — never in the spec files.
#
# Usage (from the project root or anywhere inside the repo):
#   scripts/sync-spec.sh [path-to-canonical-checkout]
#   SPEC_MASTER=/path/to/checkout scripts/sync-spec.sh

set -u
cd "$(dirname "$0")/.." || exit 2

if [ -f ".spec-canonical" ]; then
  echo "This checkout IS the canonical home of the spec — edit the files here,"
  echo "then run this script in the OTHER checkouts."
  exit 0
fi

MASTER=""
for c in ${1:-} ${SPEC_MASTER:-} \
         "../../../PCGG-HRIS-3.2/PCGG-HRIS-REVISED-/PCGG-HRIS-main/PCGG-HRIS-main" \
         ../../../*/*/*/PCGG-HRIS-main; do
  [ -n "$c" ] && [ -f "$c/.spec-canonical" ] && { MASTER="$c"; break; }
done

if [ -z "$MASTER" ]; then
  echo "error: canonical checkout not found (no .spec-canonical marker)." >&2
  echo "       Pass its path: scripts/sync-spec.sh /path/to/checkout" >&2
  exit 2
fi

rc=0
for f in docs/setup/AGENTS.md docs/product/PRODUCT.md docs/api/openapi.yaml; do
  if [ ! -f "$MASTER/$f" ]; then
    echo "error: canonical is missing $f" >&2; rc=1; continue
  fi
  if cmp -s "$f" "$MASTER/$f"; then
    echo "up-to-date  $f"
  else
    cp "$MASTER/$f" "$f" && echo "synced      $f"
  fi
done
exit $rc
