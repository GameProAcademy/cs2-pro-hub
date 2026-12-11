#!/usr/bin/env bash
# P2 laboratory batch: N sequential runs of one variant/demo. Runs are strictly serial
# (never two Chrome instances at once) so they share the same CPU and RAM conditions.
# Usage: run-batch.sh <variant-label> <demo.dem> <baseUrl> <parse|steps> <runs> [cancelAfterMs]
set -euo pipefail
label="$1"; demo="$2"; base="$3"; mode="$4"; runs="$5"; cancel="${6:-}"
here="$(cd "$(dirname "$0")" && pwd)"
for i in $(seq 1 "$runs"); do
  timeout 1800 node "$here/driver.mjs" "$demo" "${label}_r${i}" "$base" "$mode" $cancel 2>&1 \
    | grep -v '^\[agent-proxy\]\|^- \|^If you need\|^Allowed domains\|^Use the Read' || true
  sleep 3
done
