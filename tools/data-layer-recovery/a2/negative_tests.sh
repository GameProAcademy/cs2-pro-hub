#!/usr/bin/env bash
# CS2 PRO Data Layer Recovery 1.0, A2 negative and resilience tests (mission phase 8).
# Runs AFTER run_a2.sh, on the same isolated target, using COPIES of the archive and NEW databases.
# The original archive, its manifest and the validated `recovery` database are never modified.
#
# Usage: bash negative_tests.sh <archive> <manifest.json> <source-inventory.json> <run_a2 workdir> <empty workdir>
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../dlr.py"
ARCHIVE="$(readlink -f "${1:?archive}")"; MANIFEST="$(readlink -f "${2:?manifest}")"
SOURCE_INV="$(readlink -f "${3:?source inventory}")"; A2WORK="$(readlink -f "${4:?run_a2 workdir}")"; WORK="${5:?empty workdir}"
SOCK="$A2WORK/sock"
export PGPASSWORD="${PGPASSWORD:-postgres}"  # local stack default only
[ "$PGPASSWORD" = postgres ] || { echo "refusing: only the local stack's default password is accepted" >&2; exit 2; }
mkdir -p "$WORK"; [ -z "$(ls -A "$WORK")" ] || { echo "refusing: $WORK is not empty" >&2; exit 2; }
WORK="$(readlink -f "$WORK")"; cd "$WORK"; mkdir -p protected; chmod 700 protected
ORIG_SHA=$(sha256sum "$ARCHIVE" | cut -d' ' -f1)
R="$WORK/negative-tests.json"; echo '{}' > "$R"
rec() { python3 - "$R" "$1" "$2" "$3" <<'PY'
import json, sys
p, name, expected, observed = sys.argv[1:5]
d = json.load(open(p))
d[name] = {"expected": expected, "observed": observed[:300], "pass": expected == observed.split(":", 1)[0]}
json.dump(d, open(p, "w"), indent=2, sort_keys=True)
PY
}
tpsql() { psql -X -Atq -v ON_ERROR_STOP=1 -h "$SOCK" -U supabase_admin -d "$1" -c "$2"; }
dsn() { echo "postgresql://supabase_admin@/$1?host=$SOCK"; }
outcome() { if "$@" > out.json 2>&1; then echo "accepted:$(head -c 200 out.json)"; else echo "refused:$(python3 -c "import json;print(json.load(open('out.json')).get('error',''))" 2>/dev/null || head -c 200 out.json)"; fi; }

# 1-2. corrupted and truncated copies
cp "$ARCHIVE" protected/corrupt.dump; python3 - protected/corrupt.dump <<'PY'
import sys
p = sys.argv[1]; b = bytearray(open(p, "rb").read()); b[len(b) // 2] ^= 0xFF; open(p, "wb").write(bytes(b))
PY
rec corrupted_archive refused "$(outcome python3 "$TOOL" verify-archive --archive protected/corrupt.dump --manifest "$MANIFEST")"
head -c $(( $(stat -c %s "$ARCHIVE") / 2 )) "$ARCHIVE" > protected/truncated.dump
rec truncated_archive refused "$(outcome python3 "$TOOL" verify-archive --archive protected/truncated.dump --manifest "$MANIFEST")"
# 3. manifest of another file
python3 "$TOOL" archive-manifest --archive protected/truncated.dump --out protected/other.manifest.json --label other > /dev/null 2>&1 || cp "$MANIFEST" protected/other.manifest.json
python3 - protected/other.manifest.json <<'PY'
import json, sys
p = sys.argv[1]; m = json.load(open(p)); m["archive"]["bytes"] = m["archive"]["bytes"] + 1; json.dump(m, open(p, "w"))
PY
rec incompatible_manifest refused "$(outcome python3 "$TOOL" verify-archive --archive "$ARCHIVE" --manifest protected/other.manifest.json)"
# 4. divergent hash (same size, different SHA-256 in the manifest)
python3 - "$MANIFEST" protected/badhash.manifest.json <<'PY'
import json, sys
m = json.load(open(sys.argv[1])); m["archive"]["sha256"] = "0" * 64; json.dump(m, open(sys.argv[2], "w"))
PY
rec divergent_hash refused "$(outcome python3 "$TOOL" verify-archive --archive "$ARCHIVE" --manifest protected/badhash.manifest.json)"
# 5-6. restore into the used database; reuse of a work directory
rec restore_into_non_empty_database refused "$(outcome python3 "$TOOL" restore --archive "$ARCHIVE" --manifest "$MANIFEST" --target-dsn "$(dsn recovery)" --workdir protected/w-nonempty)"
tpsql postgres "create database neg_second"
rec reused_workdir refused "$(outcome python3 "$TOOL" restore --archive "$ARCHIVE" --manifest "$MANIFEST" --target-dsn "$(dsn neg_second)" --workdir "$A2WORK/protected/restore-main")"
# 7. interrupted restore: killed after 2 s, then validated -> must not PASS
tpsql postgres "create database neg_interrupted"
setsid python3 "$TOOL" restore --archive "$ARCHIVE" --manifest "$MANIFEST" --target-dsn "$(dsn neg_interrupted)" --workdir protected/w-int > /dev/null 2>&1 &
RPID=$!
for i in $(seq 1 600); do [ -f protected/w-int/pg_restore.log ] && break; sleep 0.1; done
sleep 0.3; kill -KILL -- -"$RPID" 2> /dev/null || true; wait "$RPID" 2> /dev/null || true
python3 "$TOOL" inventory --dsn "$(dsn neg_interrupted)" --label interrupted --out protected/inv-int.json --rowcounts > /dev/null 2>&1 || true
if [ -f protected/inv-int.json ]; then
  python3 "$TOOL" compare --source "$SOURCE_INV" --target protected/inv-int.json --rowcounts --out protected/cmp-int.json > /dev/null 2>&1 || true
  rec interrupted_restore_detected FAIL "$(python3 -c "import json;print(json.load(open('protected/cmp-int.json'))['result']+':compare')")"
else rec interrupted_restore_detected FAIL "FAIL:inventory impossible on the partial copy"; fi
# 8. PGMQ repair on a database without the queue tables
tpsql postgres "create database neg_noqueue"; tpsql neg_noqueue "create extension if not exists pgmq"
rec pgmq_repair_on_incomplete_restore refused "$(outcome python3 "$TOOL" pgmq-repair --dsn "$(dsn neg_noqueue)" --apply)"
# 9. sequence below archived ids (on a fresh restore): repair must move it above every used id
tpsql postgres "create database neg_seq"
python3 "$TOOL" restore --archive "$ARCHIVE" --manifest "$MANIFEST" --target-dsn "$(dsn neg_seq)" --workdir protected/w-seq > /dev/null
tpsql neg_seq "select setval(pg_get_serial_sequence('pgmq.q_demo_parse','msg_id'), 1, false)" > /dev/null
MAXUSED=$(tpsql neg_seq "select greatest(coalesce((select max(msg_id) from pgmq.q_demo_parse),0), coalesce((select max(msg_id) from pgmq.a_demo_parse),0))")
python3 "$TOOL" pgmq-repair --dsn "$(dsn neg_seq)" --apply > /dev/null
NEXT=$(tpsql neg_seq "begin; select pgmq.send('demo_parse', '{}'::jsonb); rollback;" | head -1)
rec sequence_below_archived_ids repaired "$([ "$NEXT" -gt "$MAXUSED" ] && echo "repaired:next $NEXT > highest used $MAXUSED" || echo "collision:next $NEXT <= $MAXUSED")"
# 10. missing required extension: restore without the pgmq extension entry -> must not PASS
tpsql postgres "create database neg_noext"
pg_restore -l "$ARCHIVE" | grep -vE ' EXTENSION - pgmq( |$)' > protected/noext.list
pg_restore --no-password -L protected/noext.list -d "$(dsn neg_noext)" "$ARCHIVE" > protected/noext.log 2>&1 || true
python3 - protected/noext.log > protected/noext-classified.json <<PY
import json, sys
sys.path.insert(0, "$HERE/..")
import dlr
print(json.dumps(dlr.classify_restore_errors(open(sys.argv[1], errors="replace").read().splitlines())))
PY
rec missing_extension_detected blocking "$(python3 -c "import json;r=json.load(open('protected/noext-classified.json'));print(('blocking' if r['blockingCount'] else 'accepted')+':'+str(r['blockingCount'])+' blocking errors')")"
# 11. inventory taken with another session search_path -> compare must FAIL
python3 - "$A2WORK/protected/inv-restored.json" protected/inv-otherpath.json <<'PY'
import json, sys
d = json.load(open(sys.argv[1])); d["summary"]["searchPath"] = "public"; json.dump(d, open(sys.argv[2], "w"))
PY
python3 "$TOOL" compare --source "$SOURCE_INV" --target protected/inv-otherpath.json --out protected/cmp-path.json > /dev/null 2>&1 || true
rec missing_session_configuration FAIL "$(python3 -c "import json;print(json.load(open('protected/cmp-path.json'))['result']+':search_path differs')")"
# 12. remote and credential-bearing DSNs
rec remote_dsn refused "$(outcome python3 "$TOOL" reconcile --dsn 'postgresql://postgres@db.gafvvcsnotcczgktourw.supabase.co:5432/postgres')"
rec dsn_with_password refused "$(outcome python3 "$TOOL" reconcile --dsn 'postgresql://postgres:x@127.0.0.1:5432/postgres')"
# 13. overwrite attempt
rec overwrite_manifest refused "$(outcome python3 "$TOOL" archive-manifest --archive "$ARCHIVE" --out "$MANIFEST" --label again)"
# the original is untouched
rec original_archive_untouched unchanged "$([ "$(sha256sum "$ARCHIVE" | cut -d' ' -f1)" = "$ORIG_SHA" ] && echo unchanged:sha256 equal || echo changed:sha256 differs)"
for db in neg_second neg_interrupted neg_noqueue neg_seq neg_noext; do tpsql postgres "drop database if exists $db" > /dev/null; done
python3 - "$R" <<'PY'
import json, sys
d = json.load(open(sys.argv[1]))
failed = [k for k, v in d.items() if not v["pass"]]
print(json.dumps({"tests": len(d), "passed": len(d) - len(failed), "failed": failed}))
sys.exit(1 if failed else 0)
PY
