#!/usr/bin/env bash
# CS2 PRO Backup & Recovery 1.0 — full backup → restore → validation drill (CI or local).
# Creates a backup of the production commit, verifies it, restores code and environment
# into new directories, validates the restored worker, builds the reproduced image from the
# backup only, and checks that image. Never uses production secrets, Railway, Lovable or the
# production database. Usage: ci-restore.sh WORK_DIR [DEMO_FILE]
set -euo pipefail
work="$1"; demo="${2:-}"
here="$(cd "$(dirname "$0")" && pwd)"; repo="$(cd "$here/../.." && pwd)"
runtime="$here/inputs/production-runtime.json"
commit="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["commit"])' "$runtime")"
base_image="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["baseImage"])' "$runtime")"
backup="$work/backup"; restore="$work/restore"
mkdir -p "$work"
for name in DEMO_PIPELINE_BRIDGE_URL DEMO_PIPELINE_BRIDGE_SECRET DEMO_PARSER_TOKEN PARSER_TOKEN; do
  if [ -n "${!name:-}" ]; then echo "refusing: $name is set" >&2; exit 2; fi
done
t() { date +%s.%N; }
br() { python3 "$here/br.py" "$@"; }
s=$(t)
br code-backup --repo "$repo" --commit "$commit" --out "$backup"
br deps-lock --runtime "$runtime" --out "$backup" --python "${PYTHON312:-python3.12}"
br config-snapshot --config "$here/inputs/railway-config.json" --out "$backup"
br manifest --out "$backup" --runtime "$runtime" --backup-id "br1-$(date -u +%Y%m%dT%H%M%SZ)-${commit:0:12}"
br verify --backup "$backup"
b=$(t)
br restore-code --backup "$backup" --target "$restore/repo"
br restore-env --backup "$backup" --target "$restore/venv" --python "${PYTHON312:-python3.12}"
demo_args=(); [ -n "$demo" ] && demo_args=(--demo "$demo")
br restore-validate --backup "$backup" --code "$restore/repo" --venv "$restore/venv" "${demo_args[@]}" --report "$work/restore-validation.json"
r=$(t)
if [ "${SKIP_IMAGE:-0}" != "1" ] && command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  ctx="$work/image-context"; mkdir -p "$ctx"
  cp -r "$restore/repo/services/cs2-demo-parser" "$ctx/worker"
  cp -r "$backup/dependencies/wheelhouse" "$ctx/wheelhouse"
  cp "$backup/dependencies/requirements.lock.txt" "$ctx/"
  docker build --quiet --build-arg BASE_IMAGE="$base_image" --build-arg BUILD_COMMIT_SHA="$commit" \
    -f "$here/docker/Dockerfile.restore" -t cs2pro-worker-restore:"${commit:0:12}" "$ctx" > "$work/image-id.txt"
  image="cs2pro-worker-restore:${commit:0:12}"
  # Same runtime file set and non-root user as the production image contract (quality gates).
  docker run --rm --entrypoint python "$image" -c 'import os,pathlib; p=pathlib.Path("/app"); expected={"adapter.py","app.py","capability_catalog.py","demo_integrity.py","errors.py","forensic_audit.py","h3e91_execution.py","hot_payload.py","parser.py","parser_child.py","parser_isolated.py","raw_artifact.py","raw_evidence.py","runtime_evidence.py","settings.py","trajectory.py","worker.py","requirements.txt","BUILD_INFO.json"}; actual={str(x.relative_to(p)) for x in p.rglob("*") if x.is_file()}; assert actual == expected, actual ^ expected; assert os.geteuid() != 0'
  docker run --rm --entrypoint pip "$image" list --format=json > "$work/image-pip-list.json"
  python3 - "$work/image-pip-list.json" "$runtime" <<'PY'
import json, sys
listing = {i["name"].lower().replace("_", "-"): i["version"] for i in json.load(open(sys.argv[1]))}
expected = json.load(open(sys.argv[2]))["packages"]
bad = {k: (v, listing.get(k)) for k, v in expected.items() if listing.get(k) != v}
assert not bad, bad
PY
  token="$(python3 -c 'import secrets;print(secrets.token_urlsafe(32))')"
  cid=$(docker run -d --rm -p 127.0.0.1:18080:8080 -e PARSER_TOKEN="$token" \
        -e PARSER_REVISION="git:$commit" -e PARSER_BUILD_REVISION="git:$commit" "$image")
  i0=$(t)
  for _ in $(seq 1 120); do curl -fsS http://127.0.0.1:18080/health >/dev/null 2>&1 && break; sleep 0.5; done
  i1=$(t)
  curl -fsS http://127.0.0.1:18080/version > "$work/image-version.json"
  code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18080/v1/runtime/preflight)
  curl -fsS -H "Authorization: Bearer $token" http://127.0.0.1:18080/v1/runtime/preflight > "$work/image-preflight.json"
  docker stop "$cid" >/dev/null
  python3 - "$work/image-version.json" "$commit" "$code" <<'PY'
import json, sys
v = json.load(open(sys.argv[1])); commit = sys.argv[2]
assert v["build"] == {"commit": commit, "embedded": True, "source": "build-arg", "declared_revision_matches": True}, v
assert v["parser"]["version"] == "0.42.2", v
assert sys.argv[3] in ("401", "403"), sys.argv[3]
PY
  docker image inspect "$image" --format '{{.Id}}' > "$work/image-config-digest.txt"
  docker save "$image" | gzip -1 > "$work/cs2pro-worker-restore-${commit:0:12}.tar.gz"
  sha256sum "$work/cs2pro-worker-restore-${commit:0:12}.tar.gz" > "$work/image-tarball.sha256"
  image_digest="$(cat "$work/image-config-digest.txt")"; tarball_sha="$(cut -d' ' -f1 "$work/image-tarball.sha256")"
  image_status="PASS"; image_seconds=$(python3 -c "print(round($(t)-$r,1))"); start_seconds=$(python3 -c "print(round($i1-$i0,1))")
else
  image_status="NOT_RUN"; image_seconds=None; start_seconds=None; image_digest=""; tarball_sha=""
fi
python3 - "$work/drill-summary.json" <<PY
import json, sys
json.dump({"commit": "$commit", "backupSeconds": round($b-$s, 1), "restoreAndValidateSeconds": round($r-$b, 1),
           "image": "$image_status", "imageBuildAndCheckSeconds": $image_seconds,
           "imageStartToHealthySeconds": $start_seconds, "imageConfigDigest": "$image_digest",
           "imageTarballSha256": "$tarball_sha"}, open(sys.argv[1], "w"), indent=2)
PY
cat "$work/drill-summary.json"
