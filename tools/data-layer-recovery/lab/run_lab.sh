#!/usr/bin/env bash
# CS2 PRO Data Layer Recovery 1.0 — isolated recovery laboratory (CI or a developer machine).
#
# Source: the local Supabase stack built ONLY from supabase/migrations (`supabase db reset`),
#         plus synthetic in-flight pipeline state (lab/seed_inflight.py). No production data.
# Target: a SEPARATE PostgreSQL container from the same image, started with `--network none`
#         (no network at all: pg_net / pg_cron cannot reach anything), reached through a Unix
#         socket. Restores go into fresh, empty databases there.
#
# Never connects to Lovable Cloud, production Railway or production Storage. Refuses to run if
# production-looking connection variables are present.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../dlr.py"
REPO="$(cd "$HERE/../../.." && pwd)"
WORK="${DLR_LAB_WORK:?set DLR_LAB_WORK to an empty directory}"
SRC_CONTAINER="${DLR_SOURCE_CONTAINER:?set DLR_SOURCE_CONTAINER (the local supabase db container)}"
SRC_HOST=127.0.0.1 SRC_PORT=54322
export PGPASSWORD=postgres PGCONNECT_TIMEOUT=10

for v in SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL DATABASE_URL DEMO_PIPELINE_BRIDGE_URL DEMO_PIPELINE_BRIDGE_SECRET PARSER_TOKEN; do
  if [ -n "${!v:-}" ]; then echo "refusing: $v is set; the lab never uses production credentials" >&2; exit 2; fi
done
mkdir -p "$WORK"; [ -z "$(ls -A "$WORK")" ] || { echo "refusing: $WORK is not empty" >&2; exit 2; }
cd "$WORK"
SUMMARY="$WORK/lab-summary.json"; echo '{}' > "$SUMMARY"
note() { python3 - "$SUMMARY" "$1" "$2" <<'PY'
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
SRC_DSN="postgresql://postgres@${SRC_HOST}:${SRC_PORT}/postgres"
spsql() { psql -X -Atq -v ON_ERROR_STOP=1 -d "$SRC_DSN" -c "$1"; }

echo "== 0. versions"
note sourceServer "\"$(spsql 'show server_version')\""
note pgmqVersion "\"$(spsql "select extversion from pg_extension where extname='pgmq'")\""
note clientVersion "\"$(pg_restore --version)\""

echo "== 1. inventory of the schema built from the repository migrations"
# Platform services (storage-api, auth) may still be migrating their own schemas after start:
# wait until the structural fingerprint is stable for 3 consecutive reads (max 120 s).
python3 - "$TOOL" "$SRC_DSN" <<'PY'
import json, subprocess, sys, time
tool, dsn = sys.argv[1:3]
sql = subprocess.run(["python3", tool, "compose", "summary"], capture_output=True, text=True, check=True).stdout
prev, stable = None, 0
for _ in range(60):
    out = subprocess.run(["psql", "-X", "-Atq", "-d", dsn, "-c", sql], capture_output=True, text=True)
    cur = json.dumps(json.loads(out.stdout)["categories"], sort_keys=True) if out.returncode == 0 else None
    stable = stable + 1 if cur is not None and cur == prev else 0
    prev = cur
    if stable >= 2:
        print("schema stable"); break
    time.sleep(2)
else:
    print("schema did not settle in 120 s"); sys.exit(1)
PY
python3 "$TOOL" inventory --dsn "$SRC_DSN" --label lab-migrations-built --out inv-migrations.json
python3 - <<'PY'
import json
d = json.load(open("inv-migrations.json"))
print("MIGRATIONS_BUILT_CATEGORIES " + json.dumps(d["summary"]["categories"], sort_keys=True))
# Compact per-object list (key=first 12 hex) for structural comparison with production.
for k, v in sorted(d["objects"].items()):
    print("OBJ " + k + " " + v[:12])
PY

echo "== 2. synthetic in-flight state"
python3 "$HERE/seed_inflight.py" --host "$SRC_HOST" --port "$SRC_PORT" --objects-dir "$WORK/objects" --out seed.json | tee seed.out
note pgmqMembership "$(python3 -c "import json;print(json.dumps(json.load(open('seed.json'))['_pgmqMembership']))")"
python3 "$TOOL" inventory --dsn "$SRC_DSN" --label lab-source --out inv-source.json --rowcounts
python3 "$TOOL" reconcile --dsn "$SRC_DSN" --out reconcile-source.json > /dev/null || true

echo "== 3. backup: pg_dump custom format inside the source container (same major as the server)"
T0=$(t)
docker exec "$SRC_CONTAINER" sh -c 'rm -f /tmp/lab.dump && pg_dump -U supabase_admin -h 127.0.0.1 -d postgres -Fc -Z 6 -f /tmp/lab.dump' \
  || docker exec -e PGPASSWORD=postgres "$SRC_CONTAINER" sh -c 'rm -f /tmp/lab.dump && pg_dump -U postgres -h 127.0.0.1 -d postgres -Fc -Z 6 -f /tmp/lab.dump'
docker cp "$SRC_CONTAINER:/tmp/lab.dump" "$WORK/lab.dump"
T1=$(t); note dumpSeconds "$(dt "$T0" "$T1")"
python3 "$TOOL" archive-manifest --archive lab.dump --out lab.manifest.json --label lab-source --source-inventory inv-source.json > /dev/null
python3 "$TOOL" verify-archive --archive lab.dump --manifest lab.manifest.json
note archive "$(python3 -c "import json;m=json.load(open('lab.manifest.json'));print(json.dumps({'bytes':m['archive']['bytes'],'sha256':m['archive']['sha256'],'toc':m['toc'],'header':m['header']}))")"
# Storage copy (Option B simulation, synthetic files only): tar + per-file SHA-256 manifest.
T0=$(t)
( cd objects && find . -type f -print0 | sort -z | xargs -0 sha256sum ) > objects.sha256
tar -C objects -cf objects.tar .
sha256sum objects.tar > objects.tar.sha256
T1=$(t); note storageBackupSeconds "$(dt "$T0" "$T1")"

echo "== 4. negative archive tests"
cp lab.dump corrupt.dump; printf '\xff' | dd of=corrupt.dump bs=1 seek=4096 conv=notrunc status=none
head -c $(( $(stat -c %s lab.dump) / 2 )) lab.dump > truncated.dump
neg=$(python3 - "$TOOL" <<'PY'
import json, subprocess, sys
res = {}
for name in ("corrupt.dump", "truncated.dump"):
    out = subprocess.run(["python3", sys.argv[1], "verify-archive", "--archive", name, "--manifest", "lab.manifest.json"],
                         capture_output=True, text=True)
    res[name] = {"exit": out.returncode, "error": json.loads(out.stdout).get("error")}
print(json.dumps(res))
PY
)
echo "$neg"; note negativeArchiveTests "$neg"
python3 -c "import json,sys; d=json.loads(sys.argv[1]); sys.exit(0 if all(v['exit']==1 for v in d.values()) else 1)" "$neg"

echo "== 5. isolated target container (same image, no network)"
IMAGE=$(docker inspect -f '{{.Config.Image}}' "$SRC_CONTAINER")
docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$SRC_CONTAINER" | grep -E '^(POSTGRES_|PG|JWT_SECRET|JWT_EXP)' > target.env || true
mkdir -p "$WORK/sock"; chmod 777 "$WORK/sock"
T0=$(t)
docker run -d --name dlr-target --network none --env-file target.env \
  -v "$WORK/sock:/var/run/postgresql" "$IMAGE" postgres -c listen_addresses='' -c unix_socket_directories=/var/run/postgresql > /dev/null
# The image initialises with a temporary server first; wait for the init to finish, then for
# three consecutive successful connections to the final server.
for i in $(seq 1 180); do
  docker logs dlr-target 2>&1 | grep -q "init process complete" && break
  sleep 1
done
ok=0
for i in $(seq 1 120); do
  if psql -X -Atq -h "$WORK/sock" -U supabase_admin -d postgres -c 'select 1' > /dev/null 2>&1; then ok=$((ok+1)); else ok=0; fi
  [ "$ok" -ge 3 ] && break
  sleep 1
done
[ "$ok" -ge 3 ] || { docker logs dlr-target 2>&1 | tail -20; echo "target did not start" >&2; exit 1; }
# Platform roles: a Lovable export does not carry roles; a Supabase target has them. The lab target
# gets the source stack's role set (no passwords) so ownership and grants restore as they are.
docker exec "$SRC_CONTAINER" pg_dumpall -U supabase_admin -h 127.0.0.1 --roles-only --no-role-passwords > roles.sql 2>/dev/null \
  || docker exec -e PGPASSWORD=postgres "$SRC_CONTAINER" pg_dumpall -U postgres -h 127.0.0.1 --roles-only --no-role-passwords > roles.sql
psql -X -q -h "$WORK/sock" -U supabase_admin -d postgres -f roles.sql > roles.log 2>&1 || true
note targetRolesAdded "$(grep -c '^CREATE ROLE' roles.sql) roles in source; $(grep -c 'already exists' roles.log) already present in target"
T1=$(t); note targetStartSeconds "$(dt "$T0" "$T1")"
note targetNetwork "\"$(docker inspect -f '{{.HostConfig.NetworkMode}}' dlr-target)\""
note targetServer "\"$(psql -X -Atq -h "$WORK/sock" -U supabase_admin -d postgres -c 'show server_version')\""
tpsql() { psql -X -Atq -v ON_ERROR_STOP=1 -h "$WORK/sock" -U supabase_admin -d "$1" -c "$2"; }
DBSET=$(spsql "select coalesce(string_agg(quote_literal(x), ','), '') from pg_db_role_setting s, unnest(s.setconfig) x where s.setrole = 0 and s.setdatabase = (select oid from pg_database where datname = current_database())")
note sourceDatabaseSettingKeys "$(spsql "select coalesce(json_agg(split_part(x, '=', 1)), '[]') from pg_db_role_setting s, unnest(s.setconfig) x where s.setrole = 0 and s.setdatabase = (select oid from pg_database where datname = current_database())")"
apply_db_settings() {  # pg_dump archives do not contain ALTER DATABASE ... SET; reapply the source's
  python3 - "$1" "$DBSET" <<'PY' > dbset.sql
import sys
db, items = sys.argv[1], sys.argv[2]
for item in [x.strip("'") for x in items.split("','")] if items else []:
    k, v = item.split("=", 1)
    value = v if k == "search_path" else "'" + v.replace("'", "''") + "'"
    print(f'ALTER DATABASE "{db}" SET {k} = {value};')
PY
  psql -X -q -v ON_ERROR_STOP=1 -h "$WORK/sock" -U supabase_admin -d postgres -f dbset.sql
}
tpsql postgres "create database recovery"
apply_db_settings recovery
TGT_DSN="postgresql://supabase_admin@/recovery?host=$WORK/sock"
ALLOW=(--allow-error 'pg_cron|cron\.|schema "cron"|extension "pg_cron"|EXTENSION pg_cron'
       --allow-error 'already exists')

echo "== 6. verified restore into the empty database"
T0=$(t)
python3 "$TOOL" restore --archive lab.dump --manifest lab.manifest.json --target-dsn "$TGT_DSN" --workdir restore1 "${ALLOW[@]}" > restore1.out || true
T1=$(t); note restoreSeconds "$(dt "$T0" "$T1")"
cat restore1.out | head -c 4000; echo
note restore "$(python3 -c "import json;r=json.load(open('restore1/restore-report.json'));print(json.dumps({k:r[k] for k in ('result','errorCount','unexpectedErrorCount','excludedData','pgRestoreExitCode','timings')}))")"

echo "== 7. validation: structure and row counts, source vs restored"
T0=$(t)
python3 "$TOOL" inventory --dsn "$TGT_DSN" --label lab-restored --out inv-restored.json --rowcounts
python3 "$TOOL" compare --source inv-source.json --target inv-restored.json --rowcounts --out compare-restored.json > /dev/null || true
T1=$(t); note validationSeconds "$(dt "$T0" "$T1")"
note compare "$(python3 -c "import json;r=json.load(open('compare-restored.json'));print(json.dumps({'result':r['result'],'objects':r['objects'],'strict':{k:len(v) for k,v in r['strictDifferences'].items()},'strictSample':{k:v[:10] for k,v in r['strictDifferences'].items()},'platform':{k:len(v) for k,v in r['platformDifferences'].items()},'extensionDifferences':r['extensionDifferences'],'rowDiff':r['rowcounts']['differences'],'rowsSource':r['rowcounts']['sourceTotal'],'rowsTarget':r['rowcounts']['targetTotal']}))")"
note cronInRestored "\"$(tpsql recovery "select coalesce((select extversion from pg_extension where extname='pg_cron'),'absent')")\""
if [ "$(tpsql recovery "select to_regclass('net.http_request_queue') is not null")" = t ]; then
  note netQueuedInRestored "$(tpsql recovery 'select count(*) from net.http_request_queue')"; else note netQueuedInRestored '"absent"'; fi

python3 - "$SRC_DSN" "$TGT_DSN" <<'PY' > compare-diagnostics.txt || true
import json, subprocess, sys
src, tgt = sys.argv[1:3]
r = json.load(open("compare-restored.json"))
for key in r["strictDifferences"]["changed"][:4]:
    cat, name = key.split(" ", 1)
    if cat != "constraint":
        continue
    schema, table, con = name.split(".", 2)
    q = (f"select pg_get_constraintdef(c.oid) from pg_constraint c join pg_namespace n on n.oid = c.connamespace "
         f"where n.nspname = '{schema}' and c.conname = '{con}'")
    for label, dsn in (("source", src), ("restored", tgt)):
        out = subprocess.run(["psql", "-X", "-Atq", "-d", dsn, "-c", q], capture_output=True, text=True).stdout.strip()
        print(f"{label} {key}: {out}")
for key in [k for k in r["strictDifferences"]["changed"] if k.startswith("grant ")][:4]:
    rel = key.split(" ", 1)[1]
    for label, dsn in (("source", src), ("restored", tgt)):
        out = subprocess.run(["psql", "-X", "-Atq", "-d", dsn, "-c", f"select relacl from pg_class where oid = '{rel}'::regclass"],
                             capture_output=True, text=True).stdout.strip()
        print(f"{label} {key}: {out}")
for label, dsn in (("source", src), ("restored", tgt)):
    print(label, "search_path:", subprocess.run(["psql", "-X", "-Atq", "-d", dsn, "-c", "show search_path"],
                                                capture_output=True, text=True).stdout.strip())
PY
cat compare-diagnostics.txt

echo "== 7b. PGMQ after a plain restore, then the post-restore repair"
# A plain restore cannot carry extension members: prove the break, then repair and re-validate.
# The dispatch trigger sends with pgmq.send; try it in a transaction that is rolled back.
if tpsql recovery "begin; select pgmq.send('demo_parse', '{\"probe\": true}'::jsonb); rollback;" > /dev/null 2> enqueue-before-repair.err; then
  note enqueueBeforeRepair '"worked"'; else note enqueueBeforeRepair "\"failed: $(tail -1 enqueue-before-repair.err | tr -d '\"' | cut -c1-160)\""; fi
# Sending AND archiving one message exercises the sequence position against the restored archive.
if tpsql recovery "begin; select pgmq.archive('demo_parse', pgmq.send('demo_parse', '{\"probe\": true}'::jsonb)); rollback;" > /dev/null 2> archive-before-repair.err; then
  note sendArchiveBeforeRepair '"worked"'; else note sendArchiveBeforeRepair "\"failed: $(tail -1 archive-before-repair.err | tr -d '\"' | cut -c1-160)\""; fi
note queueRowsBeforeRepair "$(tpsql recovery "select json_build_object('q', (select count(*) from pgmq.q_demo_parse), 'a', (select count(*) from pgmq.a_demo_parse), 'maxId', greatest((select max(msg_id) from pgmq.q_demo_parse), (select max(msg_id) from pgmq.a_demo_parse)), 'meta', (select count(*) from pgmq.meta))")"
MINID=$(python3 -c "import json;d=json.load(open('inv-source.json'));print(max([0]+[int(v) for v in (d['summary'].get('pgmqSequences') or {}).values() if v is not None]))")
python3 "$TOOL" pgmq-repair --dsn "$TGT_DSN" --queue demo_parse --min-next-id "$MINID" --apply --out pgmq-repair.json > /dev/null
note pgmqRepair "$(python3 -c "import json;r=json.load(open('pgmq-repair.json'));print(json.dumps({k:r[k] for k in ('before','after','steps','nextId')}))")"
if tpsql recovery "begin; select pgmq.archive('demo_parse', pgmq.send('demo_parse', '{\"probe\": true}'::jsonb)); rollback;" > /dev/null 2>&1; then
  note sendArchiveAfterRepair '"worked"'; else note sendArchiveAfterRepair '"failed"'; fi
python3 "$TOOL" inventory --dsn "$TGT_DSN" --label lab-restored-repaired --out inv-restored-repaired.json --rowcounts
python3 "$TOOL" compare --source inv-source.json --target inv-restored-repaired.json --rowcounts --out compare-repaired.json > /dev/null || true
note compareAfterRepair "$(python3 -c "import json;r=json.load(open('compare-repaired.json'));print(json.dumps({'result':r['result'],'strict':{k:v[:10] for k,v in r['strictDifferences'].items()},'platform':{k:len(v) for k,v in r['platformDifferences'].items()},'rowDiff':r['rowcounts']['differences']}))")"

echo "== 8. reconciliation on the restored database (lab recovery actions)"
python3 "$TOOL" reconcile --dsn "$TGT_DSN" --out reconcile-restored-before.json > /dev/null || true
J() { python3 -c "import json;print(json.load(open('seed.json'))['$1']['$2'])"; }
# a) dead worker: the official stale sweep closes the dispatch and opens a new one.
note sweep "$(tpsql recovery 'select public.recover_stale_demo_jobs(30)')"
# b) lost message for a pending job: LAB-ONLY reconstruction mirroring dispatch_demo_parse_message
#    exactly (no official function exists for this case; see DEMO_JOBS_RECONCILIATION.md §4).
LOST=$(J J_LOST_MESSAGE job)
tpsql recovery "do \$\$ declare j public.demo_jobs; m bigint; begin
  select * into j from public.demo_jobs where id = '$LOST' and status = 'pending' for update;
  if j.id is null then raise exception 'not pending'; end if;
  if exists (select 1 from pgmq.q_demo_parse where msg_id = j.queue_message_id) then raise exception 'message exists'; end if;
  select pgmq.send('demo_parse', jsonb_build_object('job_id', j.id, 'upload_id', j.upload_id, 'demo_sha256', j.demo_sha256,
    'attempt', j.retry_count, 'schema_version', 1, 'requested_at', now())) into m;
  update public.demo_jobs set queue_message_id = m, dispatch_attempt = j.retry_count, dispatched_at = now(),
    lease_expires_at = null, worker_id = null, delivery_count = 0 where id = j.id;
end \$\$"
# The same reconstruction a second time must be refused (message now exists).
if tpsql recovery "do \$\$ declare j public.demo_jobs; begin select * into j from public.demo_jobs where id = '$LOST';
  if exists (select 1 from pgmq.q_demo_parse where msg_id = j.queue_message_id) then raise exception 'message exists'; end if; end \$\$" 2>/dev/null; then
  note reconstructionRepeatRefused false; else note reconstructionRepeatRefused true; fi
# c) duplicate enqueue of an existing upload returns the same job and sends nothing.
UP=$(J J_PENDING upload); US=$(J J_PENDING user)
BEFORE=$(tpsql recovery "select count(*) from pgmq.q_demo_parse")
DUP=$(tpsql recovery "select public.enqueue_demo_job('$UP','$US')->>'job_id'")
AFTER=$(tpsql recovery "select count(*) from pgmq.q_demo_parse")
note duplicateEnqueue "{\"sameJob\": $([ "$DUP" = "$(J J_PENDING job)" ] && echo true || echo false), \"messagesBefore\": $BEFORE, \"messagesAfter\": $AFTER}"
# d) drain the queue with the official claim function: every live job is claimed exactly once,
#    the orphan and superseded messages are archived, never executed.
CLAIMS=$(python3 - "$WORK/sock" <<'PY'
import json, subprocess, sys
sock = sys.argv[1]
seen, out = {}, []
for i in range(30):
    r = subprocess.run(["psql", "-X", "-Atq", "-h", sock, "-U", "supabase_admin", "-d", "recovery", "-c",
                        "select public.claim_demo_parse_message('lab-recovery-worker', 900, 50)"],
                       capture_output=True, text=True)
    c = json.loads(r.stdout)
    out.append({k: c.get(k) for k in ("status", "reason", "job_id")})
    if c.get("status") == "empty":
        break
    if c.get("status") == "claimed":
        seen[c["job_id"]] = seen.get(c["job_id"], 0) + 1
print(json.dumps({"sequence": out, "claimsPerJob": seen}))
PY
)
note drainClaims "$CLAIMS"
python3 "$TOOL" reconcile --dsn "$TGT_DSN" --out reconcile-restored-after.json > /dev/null || true
note reconcile "$(python3 -c "
import json
b=json.load(open('reconcile-restored-before.json')); a=json.load(open('reconcile-restored-after.json')); s=json.load(open('reconcile-source.json'))
print(json.dumps({'sourceFindings':s['findings'],'restoredBefore':b['findings'],'restoredAfter':a['findings'],'jobsAfter':a['observed']['jobsByStatus'],'queueAfter':a['observed']['queue']}))")"

echo "== 9. storage: restore the synthetic object copy and check it against the restored database"
T0=$(t)
sha256sum -c objects.tar.sha256 > /dev/null
mkdir -p objects-restored && tar -C objects-restored -xf objects.tar
( cd objects-restored && sha256sum -c ../objects.sha256 > /dev/null )
python3 "$TOOL" storage-check --dsn "$TGT_DSN" --objects-dir objects-restored --out storage-check.json > /dev/null || true
T1=$(t); note storageRestoreSeconds "$(dt "$T0" "$T1")"
note storageCheck "$(python3 -c "
import json; r=json.load(open('storage-check.json')); s=json.load(open('seed.json'))
print(json.dumps({'result':r['result'],'references':r['references'],'verified':r['verified'],'missingIsTheSimulatedOne':r['missing']==[s['J_MISSING_FILE']['job']],'unreferencedFiles':r['unreferencedFiles'],'sizeMismatch':len(r['sizeMismatch']),'hashMismatch':len(r['hashMismatch'])}))")"

echo "== 10. repeated restore: refused on the used database, identical on a second empty one"
if python3 "$TOOL" restore --archive lab.dump --manifest lab.manifest.json --target-dsn "$TGT_DSN" --workdir restore-again "${ALLOW[@]}" > restore-again.out; then
  note repeatRestoreRefused false; else note repeatRestoreRefused true; fi
cat restore-again.out
tpsql postgres "create database recovery2"
apply_db_settings recovery2
TGT2_DSN="postgresql://supabase_admin@/recovery2?host=$WORK/sock"
python3 "$TOOL" restore --archive lab.dump --manifest lab.manifest.json --target-dsn "$TGT2_DSN" --workdir restore2 "${ALLOW[@]}" > /dev/null || true
python3 "$TOOL" pgmq-repair --dsn "$TGT2_DSN" --queue demo_parse --min-next-id "$MINID" --apply --out pgmq-repair-2.json > /dev/null
python3 "$TOOL" inventory --dsn "$TGT2_DSN" --label lab-restored-2 --out inv-restored-2.json --rowcounts
python3 "$TOOL" compare --source inv-source.json --target inv-restored-2.json --rowcounts --out compare-restored-2.json > /dev/null || true
note secondRestore "$(python3 -c "import json;r=json.load(open('compare-restored-2.json'));x=json.load(open('restore2/restore-report.json'));print(json.dumps({'restore':x['result'],'compare':r['result']}))")"

echo "== 11. official queue probes against the RESTORED database (semantics survive the restore)"
export QUEUE_PROBE_PGHOST="$WORK/sock" QUEUE_PROBE_PGPORT=5432 QUEUE_PROBE_PGUSER=supabase_admin QUEUE_PROBE_PGDATABASE=recovery2
set +e
python3 "$REPO/scripts/queue/queue_semantics_probe.py" > probe-queue-semantics.json 2> probe-queue-semantics.err
QS=$?
python3 "$REPO/scripts/queue/recovery_protocol_probe.py" > probe-recovery-protocol.json 2> probe-recovery-protocol.err
RP=$?
set -e
note probes "$(python3 - "$QS" "$RP" <<'PY'
import json, sys
def load(p):
    try:
        return json.load(open(p))
    except Exception as exc:  # noqa: BLE001
        return {"unreadable": str(exc)[:200]}
qs, rp = load("probe-queue-semantics.json"), load("probe-recovery-protocol.json")
def brief(d):
    sc = d.get("scenarios") or []
    return {"status": d.get("status"), "scenarios": len(sc),
            "passed": sum(1 for s in sc if s.get("status") == "PASS"),
            "notPassed": [(s.get("scenario") or s.get("name"), s.get("status"), str(s.get("detail", ""))[:160])
                          for s in sc if s.get("status") != "PASS"][:20]}
print(json.dumps({"queueSemantics": {"exit": int(sys.argv[1]), **brief(qs)}, "recoveryProtocol": {"exit": int(sys.argv[2]), **brief(rp)}}))
PY
)"

echo "== 12. target isolation evidence"
note targetHasNoNetwork "$(docker exec dlr-target sh -c 'cat /proc/net/route | wc -l' 2>/dev/null || echo -1)"
docker rm -f dlr-target > /dev/null
note targetRemoved true
cat "$SUMMARY"
