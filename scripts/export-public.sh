#!/usr/bin/env bash
# Build a clean, publishable copy of the committed tree in OUT (default /tmp/nexus-checker-public).
# Leaves out docs/private/ and node_modules. Never touches git remotes; it does not push.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-/tmp/nexus-checker-public}"
rm -rf "$OUT" && mkdir -p "$OUT"
cd "$ROOT"
git archive --format=tar HEAD | tar -x -C "$OUT"
rm -rf "$OUT/docs/private" "$OUT/tests/e2e/node_modules"
if [ -e "$OUT/docs/private" ]; then echo "docs/private still present" >&2; exit 1; fi
# Publish from a fresh repo initialised in OUT, so private files are not in its history either.
echo "Clean export at $OUT ($(find "$OUT" -type f | wc -l) files, docs/private excluded)"
