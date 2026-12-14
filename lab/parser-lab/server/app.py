"""CS2 PRO PARSER LAB — API, experimental queue and temporary frontend (one service).

Experimental only. Writes nothing outside LAB_DATA_DIR; holds no production credential; its
results are never sent to the official platform. Every /api route except /api/health requires
the lab access token (header X-Lab-Token), because the service is reachable on a public URL.
"""
from __future__ import annotations

import asyncio
import gzip
import hashlib
import hmac
import json
import re
import os
import shutil
import time
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

import acceptance
import benchmarks
import comparator
import isolation
import selftest
from store import Store
from worker import Worker

HERE = Path(__file__).resolve().parent
LAB_ROOT = HERE.parent
MiB = 1024 * 1024
#: The official browser admission limit (src/lib/client-parser/clientParser.types.ts), kept.
OFFICIAL_LIMIT_BYTES = 128 * MiB
CS2_MAGIC = b"PBDEMS2\x00"


def _int(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    return int(raw) if raw.isdigit() else default


def load_config() -> dict:
    data_dir = Path(os.environ.get("LAB_DATA_DIR", "/data"))
    manifest_path = LAB_ROOT / "engine_a" / "MANIFEST.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    commit = (os.environ.get("RAILWAY_GIT_COMMIT_SHA") or os.environ.get("LAB_BUILD_COMMIT") or "local")[:40]
    clone = (manifest.get("cloneDigest") or "unknown")[:16]
    build_info = {}
    if (LAB_ROOT / "BUILD_INFO.json").exists():
        build_info = json.loads((LAB_ROOT / "BUILD_INFO.json").read_text())
    return {
        "data_dir": data_dir,
        "token": os.environ.get("LAB_ACCESS_TOKEN") or None,
        "dev": os.environ.get("LAB_DEV") == "1",
        "max_demo_bytes": min(_int("LAB_MAX_DEMO_BYTES", OFFICIAL_LIMIT_BYTES), OFFICIAL_LIMIT_BYTES),
        "engine_a_dir": str(LAB_ROOT / "engine_a"),
        "engine_a_timeout_seconds": _int("LAB_ENGINE_A_TIMEOUT_SECONDS", 900),
        "engine_a_concurrency": max(1, min(_int("LAB_ENGINE_A_CONCURRENCY", 1), 2)),
        "engine_b_stale_seconds": max(60, _int("LAB_ENGINE_B_STALE_SECONDS", 600)),
        "engine_a_child_memory_bytes": _int("LAB_CHILD_MEMORY_BYTES", 0) or None,
        "demo_retention_hours": _int("LAB_DEMO_RETENTION_HOURS", 24),
        "result_retention_days": _int("LAB_RESULT_RETENTION_DAYS", 7),
        "keep_demos": os.environ.get("LAB_KEEP_DEMOS") == "1",
        "server_scope": ("servidor do laboratório (Railway)" if os.environ.get("RAILWAY_ENVIRONMENT_ID")
                         else "servidor do laboratório (máquina local)"),
        "node": os.environ.get("LAB_NODE", "node"),
        "chain_path": os.environ.get("LAB_CHAIN_PATH", str(LAB_ROOT / "comparator" / "dist" / "chain.mjs")),
        "static_dir": os.environ.get("LAB_STATIC_DIR", str(LAB_ROOT / "frontend" / "dist")),
        "manifest": manifest,
        # BUILD_INFO.json (written in the image) wins when it holds a commit; never None here.
        "build": {**build_info, "commit": build_info.get("commit") or commit},
        "engine_a_identity": {
            "name": "demoparser2", "version": "0.42.2",
            "revision": f"parser-lab:official-clone:{clone}",
            "semantic_revision": f"parser-lab:official-clone:{clone}",
            "build_revision": f"parser-lab:{commit[:12]}",
        },
    }


config = load_config()
if not config["token"] and not config["dev"]:
    raise SystemExit("LAB_ACCESS_TOKEN is required (set LAB_DEV=1 only on a developer machine)")
store = Store(config["data_dir"])
worker = Worker(store, config)
app = FastAPI(title="CS2 PRO PARSER LAB", docs_url=None, redoc_url=None, openapi_url=None)


@app.on_event("startup")
def _start() -> None:
    for run_id in store.recovered:
        store.log(run_id, "warn", "recovered engine-A job queued again after restart")
    worker.start()
    selftest.start(store, worker, config)
    store.log(None, "info", f"lab started build={config['build'].get('commit', '')[:12]}")


@app.middleware("http")
async def _guard(request: Request, call_next):
    path = request.url.path
    if path.startswith("/api/") and path != "/api/health" and not path.startswith("/api/acceptance/"):
        supplied = request.headers.get("x-lab-token", "")
        if config["token"] and not hmac.compare_digest(supplied.encode(), config["token"].encode()) \
                and not _acceptance_key_ok(request):
            return JSONResponse({"error": "LAB_TOKEN_REQUIRED"}, status_code=401)
    response = await call_next(request)
    response.headers["X-Parser-Lab"] = "experimental; not production"
    response.headers["Cache-Control"] = "no-store" if path.startswith("/api/") else response.headers.get("Cache-Control", "no-cache")
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


# Engine-B routes and read routes of ONE acceptance run accept that run's own key instead of
# the lab token, only while the acceptance window is open (see acceptance.py).
_ACCEPTANCE_ROUTES = ("demo", "engine-b/start", "engine-b/stage", "engine-b/result", "engine-b/finish",
                      "report.json", "report.md")
_acceptance_keys: dict[str, str] = {}
#: run id -> (sha256, bytes) the uploaded demo of an acceptance run MUST have.
_acceptance_expected: dict[str, tuple[str, int]] = {}


def _acceptance_key_ok(request: Request) -> bool:
    if not acceptance.window_open():
        return False
    parts = request.url.path.split("/")  # /api/runs/<id>[/...]
    if len(parts) < 4 or parts[1:3] != ["api", "runs"]:
        return False
    rest = "/".join(parts[4:])
    if rest and rest not in _ACCEPTANCE_ROUTES:
        return False
    if not rest and request.method != "GET":
        return False
    return acceptance.key_matches(_acceptance_keys.get(parts[3]), request.headers.get("x-lab-acceptance-key"))


def _run_or_404(run_id: str) -> dict:
    try:
        run = store.get_run(run_id)
    except ValueError:
        run = None
    if not run:
        raise HTTPException(404, "RUN_NOT_FOUND")
    return run


# ---------------------------------------------------------------- status
@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "lab": "CS2 PRO PARSER LAB", "experimental": True}


@app.get("/api/version")
def version() -> dict:
    manifest = config["manifest"]
    return {
        "build": config["build"],
        "engineA": {"label": "CS2 PRO PARSER LAB — OFFICIAL ENGINE CLONE", "identity": config["engine_a_identity"],
                    "sourceCommit": manifest.get("sourceCommit"), "sourceDeployment": manifest.get("sourceDeployment"),
                    "cloneDigest": manifest.get("cloneDigest"), "python": manifest.get("python"),
                    "packages": manifest.get("packages")},
        "engineB": {"label": "CS2 PRO PARSER LAB — BROWSER ENGINE", "runsIn": "navegador do operador (Web Worker + WASM)",
                    "pins": manifest.get("browserPins")},
        "limits": {"maxDemoBytes": config["max_demo_bytes"], "engineATimeoutSeconds": config["engine_a_timeout_seconds"],
                   "engineAConcurrency": config["engine_a_concurrency"],
                   "engineAChildMemoryBytes": config["engine_a_child_memory_bytes"],
                   "demoRetentionHours": config["demo_retention_hours"],
                   "resultRetentionDays": config["result_retention_days"]},
    }


@app.get("/api/status")
def status() -> dict:
    usage = shutil.disk_usage(config["data_dir"])
    return {"stats": store.stats(), "runs": [_brief(r) for r in store.list_runs(20)],
            "events": store.events(limit=30),
            "disk": {"totalBytes": usage.total, "freeBytes": usage.free},
            "engines": {"A": {"available": Path(config["engine_a_dir"], "run_engine_a.py").exists()},
                        "B": {"available": Path(config["static_dir"], "index.html").exists()},
                        "comparatorChain": Path(config["chain_path"]).exists()}}


def _brief(run: dict) -> dict:
    return {"id": run["id"], "createdAt": run["created_at"], "state": run["state"], "engines": run["engines"],
            "demoSha256": run["demo_sha256"], "demoBytes": run["demo_bytes"],
            "engineRuns": {e: {k: v for k, v in r.items() if k not in ("run_id", "meta")} for e, r in run["engineRuns"].items()},
            "verdict": (run.get("comparison") or {}).get("verdict")}


# ---------------------------------------------------------------- runs
def _admit_size(size: int) -> None:
    """Server-side admission: the official 128 MiB limit (never raised by configuration)."""
    if size <= 0 or size > config["max_demo_bytes"]:
        raise HTTPException(413, "DEMO_SIZE_OUT_OF_RANGE")

@app.post("/api/runs")
async def create_run(request: Request) -> dict:
    body = await request.json()
    engines = sorted({e for e in body.get("engines", []) if e in ("A", "B")})
    if not engines:
        raise HTTPException(422, "ENGINES_REQUIRED")
    size = int(body.get("size") or 0)
    _admit_size(size)
    run_id = store.create_run(engines, note=body.get("note"))
    store.set_run(run_id, demo_bytes=size)
    if "B" in engines:
        store.set_engine(run_id, "B", state="queued", stage="waiting for the browser", queued_at=time.time(),
                         resource_scope="navegador do operador (não é o Railway)")
    return {"id": run_id, "maxDemoBytes": config["max_demo_bytes"]}


@app.put("/api/runs/{run_id}/demo")
async def upload_demo(run_id: str, request: Request) -> dict:
    run = _run_or_404(run_id)
    # Engine B may already be running in the browser (state "running"): only the demo itself
    # decides whether this upload is a duplicate.
    if run["demo_sha256"] or "A" not in run["engines"] or (run["engineRuns"].get("A") or {}).get("state") != "pending":
        raise HTTPException(409, "DEMO_ALREADY_UPLOADED")
    expected = run["demo_bytes"] or 0
    free = shutil.disk_usage(config["data_dir"]).free
    if free < expected * 3 + 256 * MiB:
        raise HTTPException(507, "LAB_DISK_FULL")
    target = store.run_dir(run_id) / "demo.dem.part"
    digest, size, head = hashlib.sha256(), 0, b""
    started = time.time()
    with open(target, "wb") as handle:
        async for chunk in request.stream():
            size += len(chunk)
            if size > config["max_demo_bytes"] or size > expected:
                handle.close()
                target.unlink(missing_ok=True)
                raise HTTPException(413, "DEMO_SIZE_MISMATCH")
            if len(head) < 8:
                head += chunk[: 8 - len(head)]
            digest.update(chunk)
            handle.write(chunk)
    if size != expected:
        target.unlink(missing_ok=True)
        raise HTTPException(422, "DEMO_SIZE_MISMATCH")
    if head != CS2_MAGIC:
        target.unlink(missing_ok=True)
        store.set_engine(run_id, "A", state="error", stage="upload", error_type="NotACs2Demo", finished_at=time.time())
        store.log(run_id, "error", "upload rejected: not a CS2 demo (magic)")
        worker.maybe_compare(run_id)
        raise HTTPException(422, "NOT_A_CS2_DEMO")
    sha = digest.hexdigest()
    pinned = _acceptance_expected.get(run_id)
    if pinned is not None and (sha, size) != pinned:
        target.unlink(missing_ok=True)
        store.set_engine(run_id, "A", state="error", stage="upload", error_type="AcceptanceDemoMismatch",
                         finished_at=time.time())
        store.log(run_id, "error", "acceptance upload refused: not the pinned public demo (file deleted)")
        worker.maybe_compare(run_id)
        raise HTTPException(422, "ACCEPTANCE_DEMO_MISMATCH")
    target.rename(store.run_dir(run_id) / "demo.dem")
    upload_ms = round((time.time() - started) * 1000)
    store.set_run(run_id, state="uploaded", demo_sha256=sha)
    store.log(run_id, "info", f"demo uploaded bytes={size} ms={upload_ms}")
    if "A" in run["engines"]:
        worker.enqueue_a(run_id)
    return {"sha256": sha, "bytes": size, "uploadMs": upload_ms}


@app.post("/api/runs/{run_id}/engine-a/upload-failed")
async def engine_a_upload_failed(run_id: str) -> dict:
    run = _run_or_404(run_id)
    if (run["engineRuns"].get("A") or {}).get("state") == "pending":
        store.set_engine(run_id, "A", state="error", stage="upload", error_type="UploadFailed",
                         finished_at=time.time())
        store.log(run_id, "error", "engine A: the demo upload failed")
        worker.maybe_compare(run_id)
    return {"ok": True}


def _b_settled(run: dict) -> bool:
    b = (run.get("engineRuns") or {}).get("B") or {}
    return b.get("state") == "done" or b.get("error_type") == "CLIENT_ABANDONED"


@app.post("/api/runs/{run_id}/engine-b/start")
async def engine_b_start(run_id: str, request: Request) -> dict:
    run = _run_or_404(run_id)
    if "B" not in run["engines"]:
        raise HTTPException(409, "ENGINE_B_NOT_REQUESTED")
    try:
        body = await request.json()
    except ValueError:
        body = {}
    browser = body.get("browser") if isinstance(body, dict) and isinstance(body.get("browser"), dict) else {}
    store.set_engine(run_id, "B", state="running", stage="browser parsing", started_at=time.time(),
                     heartbeat_at=time.time(), meta={"browser": benchmarks.browser_environment(browser)})
    store.set_run(run_id, state="running")
    store.log(run_id, "info", "engine B started in the operator's browser")
    return {"ok": True}


@app.post("/api/runs/{run_id}/engine-b/stage")
async def engine_b_stage(run_id: str, request: Request) -> dict:
    _run_or_404(run_id)
    body = await request.json()
    # every stage post is also the page's heartbeat (sent at least every 30 s while B runs)
    store.set_engine(run_id, "B", stage=str(body.get("stage"))[:60], heartbeat_at=time.time())
    return {"ok": True}


@app.put("/api/runs/{run_id}/engine-b/result")
async def engine_b_result(run_id: str, request: Request) -> dict:
    """Body: the browser runner JSON, gzip-compressed by the browser (CompressionStream)."""
    run = _run_or_404(run_id)
    if "B" not in run["engines"]:
        raise HTTPException(409, "ENGINE_B_NOT_REQUESTED")
    if _b_settled(run):
        raise HTTPException(409, "ENGINE_B_ALREADY_FINAL")
    target = store.run_dir(run_id) / "result_B.json.gz"
    size = 0
    with open(str(target) + ".part", "wb") as handle:
        async for chunk in request.stream():
            size += len(chunk)
            if size > 512 * MiB:
                raise HTTPException(413, "RESULT_TOO_LARGE")
            handle.write(chunk)
    Path(str(target) + ".part").rename(target)
    try:
        with gzip.open(target, "rt", encoding="utf-8") as handle:
            head = handle.read(64)
        if not head.lstrip().startswith("{"):
            raise ValueError
    except (OSError, ValueError, EOFError):
        target.unlink(missing_ok=True)
        raise HTTPException(422, "RESULT_NOT_GZIP_JSON")
    store.log(run_id, "info", f"engine B result received gzip_bytes={size}")
    return {"ok": True, "gzipBytes": size}


@app.post("/api/runs/{run_id}/engine-b/finish")
async def engine_b_finish(run_id: str, request: Request) -> dict:
    """Browser-side measurements. They describe the OPERATOR'S MACHINE, never the server."""
    run = _run_or_404(run_id)
    if _b_settled(run):
        # an engine-B run already settled as done or abandoned is never rewritten (a page that
        # wakes up after the expiry cannot turn CLIENT_ABANDONED into a success, review 3.0)
        store.log(run_id, "warn", "late engine-B finish ignored: engine B was already final")
        return {"ok": False, "ignored": "ENGINE_B_ALREADY_FINAL"}
    body = await request.json()
    state = body.get("state") if body.get("state") in ("done", "error", "cancelled") else "error"
    if state == "done" and not (store.run_dir(run_id) / "result_B.json.gz").exists():
        state = "error"
        body["errorType"] = "ResultMissing"
    claimed = body.get("demoSha256")
    if state != "done" and not run.get("demo_sha256") and isinstance(claimed, str) \
            and re.fullmatch(r"[0-9a-f]{64}", claimed):
        # Engine B only and it failed: the SHA-256 the page hashed after the failure, so a failed
        # run still lands in its demo's benchmark group (review B1).
        store.set_run(run_id, demo_sha256=claimed)
    if state == "done" and not run.get("demo_sha256"):
        # Engine B only: the server never saw the demo; its SHA-256 is the one engine B hashed.
        try:
            with gzip.open(store.run_dir(run_id) / "result_B.json.gz", "rt", encoding="utf-8") as handle:
                demo = (json.load(handle).get("hot") or {}).get("demo") or {}
            if isinstance(demo.get("sha256"), str) and len(demo["sha256"]) == 64:
                store.set_run(run_id, demo_sha256=demo["sha256"])
        except (OSError, ValueError, EOFError):
            pass
    meta = {k: body.get(k) for k in ("stages", "timings", "browser", "memory", "pyodideHeapBytes", "calls",
                                     "identity", "runnerDigest", "transport", "instancePolicy", "pyGcAfterCall",
                                     "lab4")}
    store.set_engine(run_id, "B", state=state, stage="finished", finished_at=time.time(),
                     wall_ms=int(body.get("wallMs") or 0) or None,
                     peak_memory_bytes=int(body.get("peakMemoryBytes") or 0) or None,
                     error_type=(str(body.get("errorType"))[:80] if body.get("errorType") else None),
                     identity=body.get("identity"), meta=meta,
                     resource_scope="navegador do operador (não é o Railway)")
    store.log(run_id, "info" if state == "done" else "warn", f"engine B {state} {body.get('errorType') or ''}")
    try:
        fresh = store.get_run(run_id)
        identity = body.get("identity") if isinstance(body.get("identity"), dict) else {}
        version, version_source = identity.get("revision") or body.get("runnerDigest"), "relatada pelo motor"
        if not version:
            # A failed or cancelled run reports no identity. The same lab build serves the same
            # pinned runner, so its version is the one recorded for this build (review B1);
            # otherwise failures would never count against any version's success rate.
            version = store.last_engine_version("B", str(config["build"].get("commit")))
            version_source = "inferida do build do laboratório (execução sem identidade)" if version else "desconhecida"
        store.record_benchmark(benchmarks.row_for(
            fresh, "B", lab_commit=str(config["build"].get("commit")),
            environment=benchmarks.browser_environment(body.get("browser")),
            config={**{k: body.get(k) for k in ("instancePolicy", "pyGcAfterCall", "transport", "memoryBudgetBytes")},
                    # Lab 4.0 experiments: only literal True counts (never pooled with the baseline)
                    **{k: body.get(k) is True for k in ("labAccel", "labPrefetch", "labPreimport")},
                    "labPrefetchWorkers": (body.get("labPrefetchWorkers")
                                           if body.get("labPrefetchWorkers") in (2, 3, 4) else None),
                    "labProfile": (body.get("labProfile")
                                   if body.get("labProfile") in ("conservador", "normal", "avancado") else None),
                    # identity of the experimental code: different copies / plans never pool (review I2)
                    **{k: (body.get(k) if isinstance(body.get(k), str)
                           and re.fullmatch(r"[0-9a-f]{16}", body.get(k)) else None)
                       for k in ("labAccelSha256", "labPlanSha256")}},
            engine_version=version,
            wasm_sha256=(config["manifest"].get("browserPins") or {}).get("wasmSha256"),
            memory={**(body.get("memory") or {}), "pyodideHeapBytes": body.get("pyodideHeapBytes"),
                    "engineVersionSource": version_source,
                    "source": "navegador do operador: relatado pela página (não é o Railway)"}))
    except Exception as exc:  # noqa: BLE001 - benchmarks never break a run
        store.log(run_id, "warn", f"benchmark row B not recorded: {type(exc).__name__}")
    if run["state"] != "cancelled":
        worker.maybe_compare(run_id)
    return {"ok": True}


@app.post("/api/runs/{run_id}/cancel")
def cancel(run_id: str) -> dict:
    _run_or_404(run_id)
    worker.cancel(run_id)
    return {"ok": True}


@app.get("/api/runs")
def list_runs(limit: int = 50) -> dict:
    return {"runs": [_brief(r) for r in store.list_runs(min(max(limit, 1), 200))]}


@app.get("/api/runs/{run_id}")
def get_run(run_id: str) -> dict:
    run = _run_or_404(run_id)
    report_path = store.run_dir(run_id) / "report.json"
    report = json.loads(report_path.read_text()) if report_path.exists() else None
    return {"run": run, "events": store.events(run_id), "report": report}


@app.get("/api/runs/{run_id}/report.json")
def report_json(run_id: str):
    _run_or_404(run_id)
    path = store.run_dir(run_id) / "report.json"
    if not path.exists():
        raise HTTPException(404, "REPORT_NOT_READY")
    return FileResponse(path, media_type="application/json", filename=f"parser-lab-{run_id[:8]}.json")


@app.get("/api/runs/{run_id}/report.md")
def report_md(run_id: str):
    _run_or_404(run_id)
    path = store.run_dir(run_id) / "report.md"
    if not path.exists():
        raise HTTPException(404, "REPORT_NOT_READY")
    return PlainTextResponse(path.read_text(encoding="utf-8"), media_type="text/markdown")


@app.delete("/api/runs/{run_id}")
def delete_run(run_id: str) -> dict:
    run = _run_or_404(run_id)
    if any((r or {}).get("state") == "running" for r in run["engineRuns"].values()):
        worker.cancel(run_id)
    shutil.rmtree(store.run_dir(run_id), ignore_errors=True)
    store.delete_run(run_id)
    store.log(None, "info", "run deleted by the operator")
    return {"ok": True}


@app.get("/api/acceptance/status")
def acceptance_status() -> dict:
    if not acceptance.window_open():
        raise HTTPException(404, "ACCEPTANCE_CLOSED")
    runs = [r for r in store.list_runs(50) if (r.get("note") or "").startswith("acceptance:")]
    out = []
    for r in runs:
        report_path = store.run_dir(r["id"]) / "report.json"
        report = json.loads(report_path.read_text()) if report_path.exists() else None
        out.append({"id": r["id"], "note": r["note"], "state": r["state"], "demoSha256": r["demo_sha256"],
                    "demoBytes": r["demo_bytes"],
                    "engineRuns": {e: {k: v for k, v in x.items() if k not in ("run_id",)} for e, x in r["engineRuns"].items()},
                    "report": report})
    try:
        _admit_size(OFFICIAL_LIMIT_BYTES + 1)
        over_limit = "ACCEPTED"
    except HTTPException as exc:
        over_limit = f"{exc.status_code} {exc.detail}"
    until = int(os.environ.get("LAB_ACCEPTANCE_UNTIL", "0"))
    return {"window": True, "windowClosesAt": until, "secondsLeft": max(0, until - int(time.time())),
            "demo": acceptance.DEMO, "runs": out, "isolation": isolation.run(config["token"], network=False),
            "limits": {"maxDemoBytes": config["max_demo_bytes"], "officialLimitBytes": OFFICIAL_LIMIT_BYTES,
                       "serverAdmissionOf128MiBPlus1": over_limit}}


@app.post("/api/acceptance/start")
async def acceptance_start(request: Request) -> dict:
    if not acceptance.window_open():
        raise HTTPException(404, "ACCEPTANCE_CLOSED")
    body = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}
    variant = body.get("variant") if body.get("variant") in acceptance.VARIANTS else "full"
    runs = [r for r in store.list_runs(200) if (r.get("note") or "").startswith("acceptance:")]
    if len(runs) >= acceptance.max_runs():
        raise HTTPException(429, "ACCEPTANCE_RUN_LIMIT")
    if any(r["state"] not in ("done", "error", "cancelled") for r in runs):
        raise HTTPException(409, "ACCEPTANCE_RUN_IN_PROGRESS")
    source = "server" if body.get("source") == "server" else "browser"
    expected_sha, size = acceptance.expected(variant)
    run_id = store.create_run(["A", "B"], note=f"acceptance:{variant}:{source}")
    key = acceptance.new_key()
    _acceptance_keys[run_id] = key
    store.set_run(run_id, demo_bytes=size)
    store.set_engine(run_id, "B", state="queued", stage="waiting for the browser", queued_at=time.time(),
                     resource_scope="navegador do operador (não é o Railway)")
    if source == "browser":
        _acceptance_expected[run_id] = (expected_sha, size)
        store.log(run_id, "info", f"acceptance run variant={variant}: waiting for the browser upload of the pinned demo")
        return {"id": run_id, "key": key, "variant": variant, "source": source, "demo": acceptance.DEMO,
                "expectedSha256": expected_sha, "bytes": size}
    started = time.time()
    try:
        sha, size = await asyncio.to_thread(acceptance.download_demo, store.run_dir(run_id) / "demo.dem", variant)
    except Exception as exc:  # noqa: BLE001
        store.set_engine(run_id, "A", state="error", stage="download", error_type=type(exc).__name__)
        store.log(run_id, "error", f"acceptance demo download failed: {type(exc).__name__}")
        raise HTTPException(502, "ACCEPTANCE_DEMO_UNAVAILABLE")
    store.set_run(run_id, state="uploaded", demo_sha256=sha)
    store.log(run_id, "info", f"acceptance demo fetched variant={variant} bytes={size} ms={round((time.time()-started)*1000)}")
    worker.enqueue_a(run_id)
    return {"id": run_id, "key": key, "variant": variant, "source": source, "demo": acceptance.DEMO, "expectedSha256": sha,
            "bytes": size}


@app.get("/api/benchmarks")
def benchmark_rows(demo: str | None = None, engine: str | None = None, limit: int = 500) -> dict:
    return {"rows": store.benchmarks(demo, engine, min(max(limit, 1), 5000))}


@app.get("/api/runs/{run_id}/fingerprint/{engine}")
async def run_fingerprint(run_id: str, engine: str) -> dict:
    """Engine-independent fingerprint of one engine's stored result (digests and counts only, no
    values): lets runs made on other machines (CI matrix, other browsers) be compared with this one."""
    if engine not in ("A", "B") or not store.get_run(run_id):
        raise HTTPException(404, "NOT_FOUND")
    doc = await asyncio.to_thread(worker._load_result, run_id, engine)
    if doc is None:
        raise HTTPException(404, "NO_RESULT")
    return {"runId": run_id, "engine": engine, "fingerprint": comparator.fingerprint(doc)}


def _clean_diagnostics(raw) -> dict | None:
    """Only the known shape is stored: numbers, the fixed workload names and short labels."""
    if not isinstance(raw, dict) or not isinstance(raw.get("results"), dict) or len(raw["results"]) > 32:
        return None
    out = {"schema": str(raw.get("schema", ""))[:60], "results": {}}
    for key in ("visibilityAtStart", "visibilityAtEnd"):
        out[key] = str(raw.get(key, ""))[:12]
    for key in ("focusAtStart", "focusAtEnd"):
        out[key] = bool(raw.get(key))
    for key in ("hardwareConcurrency", "rounds"):
        out[key] = raw.get(key) if isinstance(raw.get(key), int) else None
    out["startedAt"] = str(raw.get("startedAt", ""))[:30]
    for name, value in raw["results"].items():
        if not (isinstance(name, str) and re.fullmatch(r"[A-Za-z0-9]{1,40}", name) and isinstance(value, dict)):
            return None
        samples = value.get("samples")
        if not (isinstance(value.get("median"), (int, float)) and isinstance(samples, list) and len(samples) <= 10
                and all(isinstance(x, (int, float)) for x in samples)):
            return None
        out["results"][name] = {"median": value["median"], "samples": samples, "unit": str(value.get("unit", ""))[:40]}
    return out


@app.post("/api/diagnostics")
async def post_diagnostics(request: Request) -> dict:
    """Browser diagnostics of Lab 3.0 phase 6: fixed CPU/WASM/allocation/scheduling workloads,
    timings only. Bounded and validated: no free text beyond a short label."""
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(400, "DIAGNOSTICS_INVALID") from None
    results = _clean_diagnostics(body.get("results") if isinstance(body, dict) else None)
    if results is None:
        raise HTTPException(400, "DIAGNOSTICS_INVALID")
    browser = body.get("browser") if isinstance(body.get("browser"), dict) else {}
    env = benchmarks.browser_environment(browser)
    label = str(body.get("label") or "")[:80]
    row = store.record_diagnostics(benchmarks.environment_id(env), env, label, results)
    return {"id": row, "environmentId": benchmarks.environment_id(env)}


@app.get("/api/diagnostics")
def get_diagnostics(limit: int = 200) -> dict:
    return {"rows": store.diagnostics(min(max(limit, 1), 1000))}


@app.get("/api/benchmarks/summary")
def benchmark_summary(demo: str | None = None) -> dict:
    rows = store.benchmarks(demo, None, 5000)
    return {"groups": benchmarks.summarize(rows), "versions": benchmarks.versions(rows)}


@app.get("/api/benchmarks/compare")
def benchmark_compare(base: str, head: str) -> dict:
    return benchmarks.compare(store.benchmarks(None, None, 5000), base, head)


@app.get("/api/isolation")
def isolation_check(network: bool = True) -> dict:
    return isolation.run(config["token"], network=network)


@app.get("/api/events")
def events(limit: int = 100) -> dict:
    return {"events": store.events(limit=min(max(limit, 1), 500))}


# ---------------------------------------------------------------- frontend
_static = Path(config["static_dir"])
if (_static / "index.html").exists():
    app.mount("/", StaticFiles(directory=str(_static), html=True), name="frontend")
else:
    @app.get("/")
    def _no_frontend() -> PlainTextResponse:
        return PlainTextResponse("CS2 PRO PARSER LAB — frontend not built", status_code=503)
