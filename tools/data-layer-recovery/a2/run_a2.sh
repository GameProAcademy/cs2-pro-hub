#!/usr/bin/env bash
# CS2 PRO Data Layer Recovery 1.0, A2: verified restore of a REAL export into an isolated copy.
#
# Runs on the OWNER'S trusted machine. The export never leaves it: nothing here uploads anything.
# The same script runs in CI against the synthetic laboratory archive, to prove it works.
#
# Usage:
#   DLR_SOURCE_CONTAINER=<local supabase db container>  \
#   bash tools/data-layer-recovery/a2/run_a2.sh <archive> <manifest.json> <source-inventory.json> <empty workdir>
#
#   DLR_SOURCE_CONTAINER: a container of a PRISTINE local Supabase stack (`supabase init && supabase
#   start` in an EMPTY folder), used only for its image (same PostgreSQL/pgmq build) and its role set.
#   No production data is ever loaded into it.
#
# Outputs:
#   <workdir>/protected/  LOCAL ONLY: full reports (may contain job ids). Never share.
#   <workdir>/shareable/  counts, hashes, statuses; scanned for credentials/personal data at the end.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../dlr.py"
REPO="$(cd "$HERE/../../.." && pwd)"
ARCHIVE="$(readlink -f "${1:?archive}")"; MANIFEST="$(readlink -f "${2:?manifest}")"
SOURCE_INV="$(readlink -f "${3:?source inventory}")"; WORK="${4:?empty workdir}"
SRC_CONTAINER="${DLR_SOURCE_CONTAINER:?set DLR_SOURCE_CONTAINER}"
TARGET="${DLR_TARGET_NAME:-dlr-a2-target}"

export PGPASSWORD="${PGPASSWORD:-postgres}"  # the pristine local stack's default; never a production password
[ "$PGPASSWORD" = postgres ] || { echo "refusing: PGPASSWORD must be unset (local stack default only)" >&2; exit 2; }
for v in SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL DATABASE_URL DEMO_PIPELINE_BRIDGE_URL DEMO_PIPELINE_BRIDGE_SECRET PARSER_TOKEN; do
  if [ -n "${!v:-}" ]; then echo "refusing: $v is set; unset production credentials before the drill" >&2; exit 2; fi
done
for t in docker psql pg_restore python3; do command -v "$t" > /dev/null || { echo "missing: $t" >&2; exit 2; }; done
pg_restore --version | grep -q ' 17\.' || { echo "refusing: pg_restore must be PostgreSQL 17 (production is 17.6)" >&2; exit 2; }
if docker ps -a --format '{{.Names}}' | grep -qx "$TARGET"; then echo "refusing: container $TARGET exists (remove it first)" >&2; exit 2; fi
mkdir -p "$WORK"; [ -z "$(ls -A "$WORK")" ] || { echo "refusing: $WORK is not empty" >&2; exit 2; }
WORK="$(readlink -f "$WORK")"; mkdir -p "$WORK/protected" "$WORK/shareable" "$WORK/sock"; chmod 700 "$WORK/protected"; chmod 777 "$WORK/sock"
cd "$WORK"
S="$WORK/shareable/a2-summary.json"; echo '{}' > "$S"
note() { python3 - "$S" "$1" "$2" <<'PY'
import json, sys
p, k, v = sys.argv[1:4]
d = json.load(open(p))
try:
    d[k] = json.loads(v)
except ValueError:
    d[k] = v
json.dump(d, open(p, "w"), indent=2, sort_keys=True)
PY
}
t() { date +%s.%N; }
dt() { python3 -c "print(round($2-$1,2))"; }
T_ALL=$(t)
note startedAtUtc "\"$(date -u +%Y-%m-%dT%H:%M:%SZ)\""
note clientVersion "\"$(pg_restore --version)\""

echo "== 1. verify the archive against its manifest (size, SHA-256, format, table of contents)"
T0=$(t); python3 "$TOOL" verify-archive --archive "$ARCHIVE" --manifest "$MANIFEST" > shareable/verify-archive.json; T1=$(t)
note verifySeconds "$(dt "$T0" "$T1")"
note archive "$(python3 -c "import json;m=json.load(open('$MANIFEST'));v=json.load(open('shareable/verify-archive.json'));print(json.dumps({'label':m['label'],'format':m.get('format'),'bytes':m['archive']['bytes'],'sha256':m['archive']['sha256'],'header':m.get('header'),'tocEntries':(m.get('toc') or {}).get('entries'),'tableDataBySchema':(m.get('toc') or {}).get('tableDataBySchema'),'verify':v}))")"
MINID=$(python3 -c "
import json,sys
d=json.load(open('$SOURCE_INV'))
seq=(d['summary'].get('pgmqSequences') or {})
if not seq: sys.exit('source inventory has no pgmqSequences: take a fresh inventory with the current dlr.py')
print(max(int(v) for v in seq.values() if v is not None))")
note sourceInventory "$(python3 -c "import json;d=json.load(open('$SOURCE_INV'));s=d['summary'];print(json.dumps({'label':d['label'],'takenAt':d['takenAt'],'readAt':s.get('readAt'),'serverVersion':s['serverVersion'],'pgmq':s['extensions'].get('pgmq'),'pgmqSequences':s.get('pgmqSequences'),'objects':len(d['objects']),'rowcountTables':len(d.get('rowcounts') or {})}))")"

echo "== 2. isolated target: same image as the pristine local stack, --network none, Unix socket only"
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$SRC_CONTAINER")
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$SRC_CONTAINER" | grep -E '^(POSTGRES_|PG|JWT_SECRET|JWT_EXP)' > protected/target.env || true
T0=$(t)
docker run -d --name "$TARGET" --network none --env-file protected/target.env \
  -v "$WORK/sock:/var/run/postgresql" "$IMAGE" postgres -c listen_addresses='' -c unix_socket_directories=/var/run/postgresql > /dev/null
for i in $(seq 1 240); do docker logs "$TARGET" 2>&1 | grep -q "init process complete" && break; sleep 1; done
ok=0; for i in $(seq 1 180); do
  if psql -X -Atq -h "$WORK/sock" -U supabase_admin -d postgres -c 'select 1' > /dev/null 2>&1; then ok=$((ok+1)); else ok=0; fi
  [ "$ok" -ge 3 ] && break; sleep 1; done
[ "$ok" -ge 3 ] || { echo "target did not start" >&2; exit 1; }
T1=$(t); note targetStartSeconds "$(dt "$T0" "$T1")"
note target "{\"image\": \"$IMAGE\", \"network\": \"$(docker inspect -f '{{.HostConfig.NetworkMode}}' "$TARGET")\", \"server\": \"$(psql -X -Atq -h "$WORK/sock" -U supabase_admin -d postgres -c 'show server_version')\", \"pgmqAvailable\": \"$(psql -X -Atq -h "$WORK/sock" -U supabase_admin -d postgres -c "select default_version from pg_available_extensions where name='pgmq'")\"}"
docker exec -e PGPASSWORD=postgres "$SRC_CONTAINER" pg_dumpall -U supabase_admin -h 127.0.0.1 --roles-only --no-role-passwords > protected/roles.sql
psql -X -q -h "$WORK/sock" -U supabase_admin -d postgres -f protected/roles.sql > protected/roles.log 2>&1 || true
tpsql() { psql -X -Atq -v ON_ERROR_STOP=1 -h "$WORK/sock" -U supabase_admin -d "$1" -c "$2"; }
for db in recovery recovery_probe; do tpsql postgres "create database $db"; done
# Database settings are not in an export. Production keys (2026-12-12): app.settings.jwt_exp,
# idle_in_transaction_session_timeout. LOCAL values only; the real values are reapplied only in a
# real recovery (DATABASE_RESTORE_RUNBOOK.md §4.1).
for db in recovery recovery_probe; do
  tpsql postgres "alter database $db set app.settings.jwt_exp = '3600'"
  tpsql postgres "alter database $db set idle_in_transaction_session_timeout = '60s'"
done
DSN="postgresql://supabase_admin@/recovery?host=$WORK/sock"
DSN_PROBE="postgresql://supabase_admin@/recovery_probe?host=$WORK/sock"

echo "== 3. restore (pg_cron jobs and pg_net queues are never loaded; every error is classified)"
T0=$(t)
set +e; python3 "$TOOL" restore --archive "$ARCHIVE" --manifest "$MANIFEST" --target-dsn "$DSN" --workdir protected/restore-main > /dev/null; RC=$?; set -e
T1=$(t); note restoreSeconds "$(dt "$T0" "$T1")"
cp protected/restore-main/restore-report.json shareable/restore-report.json
note restore "$(python3 -c "import json;r=json.load(open('shareable/restore-report.json'));print(json.dumps({k:r[k] for k in ('result','pgRestoreExitCode','errorCount','errorsByClass','blockingErrorCount','excludedData','timings')}))")"
if [ "$RC" -ne 0 ]; then
  echo "RESTORE FAILED: blocking errors are listed in shareable/restore-report.json (redacted). Stopping." >&2
  note verdict '"FAIL: restore has blocking errors"'; exit 1
fi

echo "== 4. post-restore safety (no pg_cron job, no pg_net queue, separate database, session check)"
tpsql postgres "alter role authenticator set pgrst.db_pre_request = 'public.pgrst_check_request'"  # value from migration 20261210120000; not a secret
python3 "$TOOL" post-restore-check --dsn "$DSN" --require-pre-request --out shareable/post-restore-check.json > /dev/null || true
note postRestore "$(python3 -c "import json;r=json.load(open('shareable/post-restore-check.json'));print(json.dumps({'result':r['result'],'problems':r['problems'],'notes':r['notes'],'state':{k:r['state'][k] for k in ('pgCronInstalled','cronJobRows','pgNetQueuedRequests','authenticatorPreRequest','preRequestFunctionPresent','databaseSettingKeys','schedulerSecretRows','vaultSecretRows')}}))")"

echo "== 5. PGMQ: state after the plain restore, then the repair (sequence above $MINID)"
note queueBeforeRepair "$(tpsql recovery "select json_build_object('q', (select count(*) from pgmq.q_demo_parse), 'a', (select count(*) from pgmq.a_demo_parse), 'maxId', greatest((select max(msg_id) from pgmq.q_demo_parse), (select max(msg_id) from pgmq.a_demo_parse)), 'registered', (select count(*) from pgmq.meta where queue_name = 'demo_parse'))")"
T0=$(t)
python3 "$TOOL" pgmq-repair --dsn "$DSN" --queue demo_parse --min-next-id "$MINID" --apply --out shareable/pgmq-repair.json > /dev/null
T1=$(t); note pgmqRepairSeconds "$(dt "$T0" "$T1")"
note pgmqRepair "$(python3 -c "import json;r=json.load(open('shareable/pgmq-repair.json'));print(json.dumps({k:r[k] for k in ('before','after','steps','highestUsedId','nextId')}))")"
NEXT=$(tpsql recovery "begin; select pgmq.send('demo_parse', '{\"a2_probe\": true}'::jsonb); rollback;" | head -1)
ARCH=$(tpsql recovery "begin; select pgmq.archive('demo_parse', pgmq.send('demo_parse', '{\"a2_probe\": true}'::jsonb)); rollback;" | head -1)
note queueAfterRepair "{\"nextSentId\": ${NEXT:-null}, \"sendArchiveRolledBack\": \"${ARCH:-failed}\", \"noCollision\": $([ -n "$NEXT" ] && [ "$NEXT" -gt "$MINID" ] && echo true || echo false)}"

echo "== 6. structure and row counts: restored copy vs the production inventory"
T0=$(t)
python3 "$TOOL" inventory --dsn "$DSN" --label a2-restored --out protected/inv-restored.json --rowcounts > /dev/null
python3 "$TOOL" compare --source "$SOURCE_INV" --target protected/inv-restored.json --rowcounts --out shareable/compare.json > /dev/null || true
T1=$(t); note compareSeconds "$(dt "$T0" "$T1")"
note compare "$(python3 -c "
import json; r=json.load(open('shareable/compare.json'))
print(json.dumps({'result':r['result'],'objects':r['objects'],'strict':{k:len(v) for k,v in r['strictDifferences'].items()},
 'strictKeys':r['strictDifferences'],'platform':{k:len(v) for k,v in r['platformDifferences'].items()},
 'equivalentAfterNormalisation':len(r.get('equivalentAfterNormalisation',[])),'extensionDifferences':r['extensionDifferences'],
 'searchPath':r.get('searchPath'),'rowDifferences':r['rowcounts']['differences'],'rowTables':r['rowcounts']['tables']}))")"

echo "== 7. reconciliation (full report stays in protected/; counts are shareable)"
T0=$(t)
python3 "$TOOL" reconcile --dsn "$DSN" --out protected/reconcile.json --sanitized-out shareable/reconcile-sanitized.json > /dev/null || true
T1=$(t); note reconcileSeconds "$(dt "$T0" "$T1")"
note reconcile "$(python3 -c "import json;r=json.load(open('shareable/reconcile-sanitized.json'));print(json.dumps({k:r[k] for k in ('result','findings','counts','proposedActionCounts')}))")"

echo "== 8. official queue probes on a SECOND restored copy (they create synthetic rows; the main copy stays untouched)"
T0=$(t)
python3 "$TOOL" restore --archive "$ARCHIVE" --manifest "$MANIFEST" --target-dsn "$DSN_PROBE" --workdir protected/restore-probe > /dev/null
python3 "$TOOL" pgmq-repair --dsn "$DSN_PROBE" --queue demo_parse --min-next-id "$MINID" --apply > /dev/null
export QUEUE_PROBE_PGHOST="$WORK/sock" QUEUE_PROBE_PGPORT=5432 QUEUE_PROBE_PGUSER=supabase_admin QUEUE_PROBE_PGDATABASE=recovery_probe
set +e
python3 "$REPO/scripts/queue/queue_semantics_probe.py" > protected/probe-queue-semantics.json 2> protected/probe-queue-semantics.err; QS=$?
python3 "$REPO/scripts/queue/recovery_protocol_probe.py" > protected/probe-recovery-protocol.json 2> protected/probe-recovery-protocol.err; RP=$?
set -e
T1=$(t); note probesSeconds "$(dt "$T0" "$T1")"
note probes "$(python3 - "$QS" "$RP" <<'PY'
import json, sys
def brief(path, code):
    try:
        d = json.load(open(path))
    except Exception as exc:  # noqa: BLE001
        return {"exit": code, "status": "UNREADABLE", "detail": str(exc)[:120]}
    sc = d.get("scenarios") or []
    return {"exit": code, "status": d.get("status"), "scenarios": len(sc),
            "passed": sum(1 for s in sc if s.get("status") == "PASS"),
            "notPassed": [s.get("scenario") for s in sc if s.get("status") != "PASS"]}
print(json.dumps({"queueSemantics": brief("protected/probe-queue-semantics.json", int(sys.argv[1])),
                  "recoveryProtocol": brief("protected/probe-recovery-protocol.json", int(sys.argv[2]))}))
PY
)"

echo "== 9. verdict and scan of everything shareable"
T_END=$(t); note totalSeconds "$(dt "$T_ALL" "$T_END")"
python3 - "$S" <<'PY'
import json, sys
s = json.load(open(sys.argv[1]))
checks = {
    "archiveVerified": s["archive"]["verify"].get("ok") is True,
    "restoreNoBlockingErrors": s["restore"]["result"] == "PASS",
    "postRestoreSafe": s["postRestore"]["result"] == "PASS",
    "pgmqRepaired": s["pgmqRepair"]["after"] == {"identity": "a", "registered": True, "metaOwner": "postgres"},
    "queueNoIdCollision": s["queueAfterRepair"]["noCollision"] is True,
    "structureAndRowsEqual": s["compare"]["result"] == "PASS",
    "reconcileConsistent": s["reconcile"]["result"] == "CONSISTENT",
    "probesPass": all(p.get("status") == "PASS" for p in s["probes"].values()),
}
s["checks"] = checks
s["verdict"] = "PASS" if all(checks.values()) else "NOT PASS: see failed checks"
s["failedChecks"] = [k for k, v in checks.items() if not v]
json.dump(s, open(sys.argv[1], "w"), indent=2, sort_keys=True)
print(json.dumps({"verdict": s["verdict"], "failedChecks": s["failedChecks"]}))
PY
python3 "$TOOL" scan-reports shareable/*.json > protected/scan.json || true
cat protected/scan.json
python3 -c "import json;import sys;sys.exit(0 if json.load(open('protected/scan.json'))['result']=='PASS' else 1)" \
  || echo "DO NOT SHARE: the scan found credential-like or personal-data patterns (see protected/scan.json)" >&2
echo
echo "Shareable reports: $WORK/shareable  (share only after the scan above says PASS)"
echo "The restored copies contain PERSONAL DATA and the production scheduler secret."
echo "When you are done:  docker rm -f $TARGET  &&  rm -rf $WORK/protected $WORK/sock"
