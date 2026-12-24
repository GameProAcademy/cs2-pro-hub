#!/usr/bin/env bash
# Rebuilds the five lab databases. usage: PGHOST=<socket dir> PGPORT=<port> PGUSER=<superuser> build_lab.sh
# The cluster must be disposable: databases named eq_*/lab_* are dropped.
set -euo pipefail
cd "$(dirname "$0")"
case "${PGHOST:?}" in /*) ;; *) echo "local socket only"; exit 1 ;; esac
MIG=../../../../supabase/migrations
P="psql -X -q -v ON_ERROR_STOP=1"
build() { # name shots
  $P -d postgres -c "drop database if exists $1" -c "create database $1"
  if [ "$($P -d postgres -Atc "select count(*) from pg_roles where rolname='authenticated'")" = 1 ]; then
    sed '/^CREATE ROLE/d' 00_schema.sql | $P -d "$1"; else $P -d "$1" -f 00_schema.sql; fi
  { echo 'SET ROLE postgres;'; cat $MIG/20261129140000_vgl6_arsenal_reads.sql $MIG/20261129160000_match_result_inputs.sql \
      | sed '/^CREATE INDEX/,/;/d'; } | $P -d "$1"
  $P -d "$1" -v shots="$2" -f 01_seed.sql > /dev/null
}
clone() { $P -d postgres -c "drop database if exists $2" -c "create database $2 template $1"; PGUSER=postgres $P -d "$2" -f "$3"; }
build eq_old 320;   clone eq_old eq_new ../01_apply.sql
build lab_old 3198; clone lab_old lab_new ../01_apply.sql; clone lab_old lab_wrap 02_variant_wrapped.sql
for d in eq_old eq_new lab_old lab_new lab_wrap; do $P -d $d -c "vacuum analyze"; done
