#!/bin/sh
# Railway mounts the volume as root: hand it to the unprivileged lab user, then drop root.
set -eu
mkdir -p "${LAB_DATA_DIR:-/data}/tmp"
chown -R 10001:10001 "${LAB_DATA_DIR:-/data}"
exec setpriv --reuid=10001 --regid=10001 --init-groups \
  python -m uvicorn app:app --app-dir /app/lab/parser-lab/server --host 0.0.0.0 --port "${PORT:-8080}" \
  --timeout-keep-alive 75
