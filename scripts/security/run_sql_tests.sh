#!/usr/bin/env bash
# CS2 PRO Security Hardening — pgTAP tests of the security migrations on a disposable PostgreSQL.
# Builds the sql-harness/0*_*.sql replicas, applies every security migration (in order),
# runs every sql-harness/*.test.sql and fails on any "not ok" or SQL error. Never touches the
# managed database: it only accepts a local socket/host.
# usage: PGHOST=/tmp/pgs PGPORT=55433 PGUSER=postgres scripts/security/run_sql_tests.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-localhost}" in /*|localhost|127.0.0.1) ;; *) echo "refusing non-local host"; exit 2;; esac
DB="${SECURITY_TEST_DB:-cs2_security_tests}"
# every Security Hardening migration (timestamped 2026-12-10 12:00 or later, "_security_" in the name)
MIGRATIONS=()
for m in supabase/migrations/202612101[2-9]*_security_*.sql supabase/migrations/2026121[1-9]*_security_*.sql; do
  [ -e "$m" ] && MIGRATIONS+=("$m")
done
psql -v ON_ERROR_STOP=1 -q -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
for r in scripts/security/sql-harness/0*_*.sql; do psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$r" >/dev/null; done
for m in "${MIGRATIONS[@]}"; do psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$m" >/dev/null 2>&1 || { echo "migration failed: $m"; psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$m"; exit 1; }; done
fail=0; total=0
for t in scripts/security/sql-harness/*.test.sql; do
  out="$(psql -X -q -At -v ON_ERROR_STOP=1 -d "$DB" -f "$t" 2>&1)" || { echo "$out"; echo "ERROR in $t"; fail=1; continue; }
  ok=$(grep -c '^ok ' <<<"$out" || true); bad=$(grep -c '^not ok ' <<<"$out" || true)
  total=$((total + ok + bad)); echo "$t: $ok ok, $bad not ok"
  if [ "$bad" -gt 0 ]; then grep -A3 '^not ok ' <<<"$out"; fail=1; fi
  # pgTAP reports a wrong number of assertions only as a comment: treat it as a failure
  if grep -q '^# Looks like' <<<"$out"; then grep '^# Looks like' <<<"$out"; fail=1; fi
done
echo "pgTAP total: $total assertions"
exit $fail
