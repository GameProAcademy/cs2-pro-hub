"""A5 Railway isolated recovery drill: validate the restored worker inside its container.

Starts `uvicorn app:app` on $PORT (as production), with a random test token created here and
never logged. Checks: no production bridge/token variables, non-root user, 17 runtime modules
equal to the backup code manifest, installed packages equal to the backup lock, lock sha256
equal to the backup manifest, BUILD_INFO commit, /health, /version, preflight 401 then 200.
Prints one line `BR_A5_RESULT {json}` and keeps the worker serving for Railway's healthcheck.
"""
import hashlib, json, os, re, secrets, signal, subprocess, sys, time, urllib.error, urllib.request

COMMIT = "4f7466ec448ed5736ca337224890cd56aae10b85"
FORBIDDEN = ("DEMO_PIPELINE_BRIDGE_URL", "DEMO_PIPELINE_BRIDGE_SECRET", "DEMO_PARSER_TOKEN", "PARSER_TOKEN",
             "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "DATABASE_URL")
MODULES = ["adapter.py", "app.py", "capability_catalog.py", "demo_integrity.py", "errors.py", "forensic_audit.py",
           "h3e91_execution.py", "hot_payload.py", "parser.py", "parser_child.py", "parser_isolated.py",
           "raw_artifact.py", "raw_evidence.py", "runtime_evidence.py", "settings.py", "trajectory.py", "worker.py",
           "requirements.txt"]


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def get(url, token=None, timeout=10):
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"} if token else {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, json.loads(r.read() or b"null")
    except urllib.error.HTTPError as e:
        return e.code, None


def main():
    t0 = time.monotonic()
    r = {"drill": "A5-railway-isolated-recovery", "backupId": None, "commit": COMMIT, "checks": {}, "failures": []}
    fail = r["failures"].append
    present = [n for n in FORBIDDEN if os.environ.get(n)]
    r["checks"]["forbiddenVariablesPresent"] = present
    if present:
        print("BR_A5_RESULT " + json.dumps({**r, "result": "FAIL", "failures": ["forbidden variables present"]}), flush=True)
        sys.exit(2)
    r["checks"]["uid"] = os.getuid()
    if os.getuid() == 0:
        fail("running as root")
    bm = json.load(open("/drill/backup-manifest.json"))
    cm = json.load(open("/drill/code-manifest.json"))
    r["backupId"] = bm.get("backupId")
    if bm.get("commit") != COMMIT or cm.get("commit") != COMMIT:
        fail("manifest commit mismatch")
    lock_entry = next(a for a in bm["artifacts"] if a["path"] == "dependencies/requirements.lock.txt")
    lock_sha = sha("/drill/requirements.lock.txt")
    r["checks"]["lockSha256"] = lock_sha
    if lock_sha != lock_entry["sha256"]:
        fail("lock differs from backup manifest")
    bad = [m for m in MODULES if sha(f"/app/{m}") != cm["files"].get(m)]
    r["checks"]["filesVerified"] = len(MODULES) - len(bad)
    if bad:
        fail(f"file hash mismatch: {bad}")
    want = {}
    for line in open("/drill/requirements.lock.txt"):
        m = re.match(r"^([A-Za-z0-9_.\-]+)==([^\s]+)", line.strip())
        if m:
            want[m.group(1).lower().replace("_", "-")] = m.group(2)
    got = {p["name"].lower().replace("_", "-"): p["version"] for p in json.loads(
        subprocess.check_output([sys.executable, "-m", "pip", "list", "--format", "json"], text=True))}
    got = {k: v for k, v in got.items() if k not in ("pip", "setuptools", "wheel")}
    r["checks"]["packages"] = {"expected": len(want), "installed": len(got), "equal": want == got}
    if want != got:
        fail("installed packages differ from the backup lock")
    bi = json.load(open("/app/BUILD_INFO.json"))
    r["checks"]["buildInfoCommit"] = bi.get("commit")
    if bi.get("commit") != COMMIT:
        fail("BUILD_INFO commit mismatch")

    token = secrets.token_urlsafe(32)  # test-only, generated here, never printed
    port = os.environ.get("PORT", "8080")
    env = {**os.environ, "PARSER_TOKEN": token, "PARSER_REVISION": f"git:{COMMIT}",
           "PARSER_BUILD_REVISION": f"git:{COMMIT}"}
    proc = subprocess.Popen(["uvicorn", "app:app", "--host", "0.0.0.0", "--port", port], cwd="/app", env=env)
    signal.signal(signal.SIGTERM, lambda *_: (proc.terminate(), sys.exit(0)))
    base = f"http://127.0.0.1:{port}"
    s0 = time.monotonic()
    healthy = False
    while time.monotonic() - s0 < 90 and proc.poll() is None:
        try:
            if get(base + "/health", timeout=2)[0] == 200:
                healthy = True
                break
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError):
            pass
        time.sleep(0.25)
    r["checks"]["health"] = 200 if healthy else None
    r["timings"] = {"startToHealthySeconds": round(time.monotonic() - s0, 2)}
    if not healthy:
        fail("worker did not become healthy")
    else:
        st, v = get(base + "/version")
        b = (v or {}).get("build") or {}
        r["checks"]["version"] = {"status": st, "build": b, "parser": (v or {}).get("parser"),
                                  "revision": (v or {}).get("revision")}
        if st != 200 or b.get("declared_revision_matches") is not True:
            fail("/version does not confirm the build identity")
        st, _ = get(base + "/v1/runtime/preflight")
        r["checks"]["preflightWithoutToken"] = st
        if st not in (401, 403):
            fail("preflight without token not refused")
        st, pf = get(base + "/v1/runtime/preflight", token=token, timeout=60)
        r["checks"]["preflightWithToken"] = st
        r["checks"]["preflightSecretsIncluded"] = (pf or {}).get("secretsIncluded")
        if st != 200:
            fail("preflight with test token failed")
    r["timings"]["selfcheckSeconds"] = round(time.monotonic() - t0, 2)
    r["result"] = "PASS" if not r["failures"] else "FAIL"
    print("BR_A5_RESULT " + json.dumps(r, sort_keys=True), flush=True)
    sys.exit(proc.wait())


if __name__ == "__main__":
    main()
