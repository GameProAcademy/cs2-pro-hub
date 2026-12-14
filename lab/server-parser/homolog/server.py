"""CS2 PRO Server Parser Lab 1.1 — temporary homologation harness (Railway service `parser-homolog`).

LAB ONLY. Never deployed to production, never given production credentials: it has no bridge
token, no Supabase key and no Storage access, so it cannot claim a job or write anything of the
platform. It runs engine A and engine B (lab copies) on demos kept in its own volume and
reports NUMBERS ONLY (times, CPU, memory, SHA-256 digests): never demo content, never results.

Results are appended to /data/results/<plan>.jsonl and printed to stdout as
`HOMOLOG_RESULT {...}` lines, so they can be read from the Railway logs.

Endpoints (all but /health need `Authorization: Bearer $HOMOLOG_TOKEN`):
  GET    /health                 -> ok
  PUT    /demos/<ID>.dem          body = demo bytes, header x-sha256 = expected SHA-256
  POST   /runs                    body = plan JSON; starts it in the background
  GET    /runs/<plan>             the plan's JSONL results (numbers only)
  DELETE /demos                   deletes every demo in the volume
Startup: if HOMOLOG_AUTORUN holds a plan JSON whose results file does not exist yet, it runs.

Plan: {"id": "...", "steps": [ {"op": ...}, ... ]}
  fetch_public                     download the public demoparser test demo (SHA pinned)
  runtime                          CPU/memory limits seen by the container, Python, packages
  probe {demos, rounds, engines}   full worker path per run (tools/parent_probe.py): warm-up
                                   round 0 + `rounds` rounds, engine order alternating per round
  concurrency {demo, engine, jobs} N simultaneous child jobs (tools/concurrency.py)
  resilience {demo}                failure matrix through the production boundary (tools/resilience.py)
  delete_demos                     remove every demo from the volume
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # lab/server-parser
TOOLS = os.path.join(ROOT, "tools")
DATA = os.environ.get("HOMOLOG_DATA_DIR", "/data")
DEMOS = os.path.join(DATA, "demos")
RESULTS = os.path.join(DATA, "results")
TOKEN = os.environ.get("HOMOLOG_TOKEN", "")
MAX_HOURS = float(os.environ.get("HOMOLOG_MAX_HOURS", "4"))
PUBLIC_URL = ("https://raw.githubusercontent.com/LaihoE/demoparser/"
              "d3767705dc5846d73ed29db50eaeda58778dc934/src/parser/test_demo.dem")
PUBLIC_SHA = "84a1a4191302bdd2a3bbb5a727842093744b1fb1a228aeec630369e44b622cb2"
DEMO_ID = re.compile(r"^(public-test60|D[0-9]{2})\.dem$")
PLAN_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,48}$")
os.makedirs(DEMOS, exist_ok=True)
os.makedirs(RESULTS, exist_ok=True)
# HOMOLOG_WINDOW names one homologation window: its HOMOLOG_MAX_HOURS budget counts from that
# window's first start (window 1 = the original H-2 run, file name kept for continuity).
WINDOW = os.environ.get("HOMOLOG_WINDOW", "1")
if not re.fullmatch(r"[0-9]{1,3}", WINDOW):
    raise SystemExit("HOMOLOG_WINDOW must be a small integer")
STARTED_FILE = os.path.join(DATA, "first_start_utc" if WINDOW == "1" else f"first_start_utc_w{WINDOW}")
if not os.path.exists(STARTED_FILE):
    with open(STARTED_FILE, "w") as f:
        f.write(str(time.time()))
FIRST_START = float(open(STARTED_FILE).read().strip())
LOCK = threading.Lock()


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def emit(plan: str, record: dict) -> None:
    record = {"plan": plan, "at": now(), **record}
    line = json.dumps(record, separators=(",", ":"))
    with open(os.path.join(RESULTS, plan + ".jsonl"), "a") as f:
        f.write(line + "\n")
    print("HOMOLOG_RESULT " + line, flush=True)


def sha256_file(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def demo_path(name: str) -> str:
    if not DEMO_ID.fullmatch(name):
        raise ValueError("bad demo id")
    return os.path.join(DEMOS, name)


def expected_sha(name: str) -> str:
    with open(demo_path(name) + ".sha256") as f:
        return f.read().strip()


def run_tool(args: list[str], timeout: float) -> dict:
    proc = subprocess.run([sys.executable, *args], capture_output=True, text=True, timeout=timeout)
    lines = [line for line in proc.stdout.strip().splitlines() if line.strip()]
    try:
        out = json.loads(lines[-1]) if lines else {}
    except ValueError:
        out = {"unparsed_stdout_tail": proc.stdout[-300:]}
    if proc.returncode != 0:
        out["tool_exit"] = proc.returncode
        out["stderr_tail"] = proc.stderr.strip().splitlines()[-1][:300] if proc.stderr.strip() else ""
    return out


def step_fetch_public(plan: str, step: dict) -> None:
    path = demo_path("public-test60.dem")
    tmp = path + ".part"
    started = time.monotonic()
    urllib.request.urlretrieve(PUBLIC_URL, tmp)
    got = sha256_file(tmp)
    if got != PUBLIC_SHA:
        os.remove(tmp)
        emit(plan, {"op": "fetch_public", "ok": False, "error": "SHA_MISMATCH"})
        return
    os.replace(tmp, path)
    with open(path + ".sha256", "w") as f:
        f.write(PUBLIC_SHA)
    emit(plan, {"op": "fetch_public", "ok": True, "bytes": os.path.getsize(path), "sha256": got,
                "s": round(time.monotonic() - started, 2)})


def step_runtime(plan: str, step: dict) -> None:
    def read(path):
        try:
            return open(path).read().strip()
        except OSError:
            return None
    from importlib import metadata
    freeze = "\n".join(sorted(f"{d.metadata['Name'].lower()}=={d.version}" for d in metadata.distributions()
                              if d.metadata["Name"].lower() not in ("pip", "setuptools", "wheel")))
    emit(plan, {"op": "runtime", "nproc": os.cpu_count(), "sched_cpus": len(os.sched_getaffinity(0)),
                "cpu_max": read("/sys/fs/cgroup/cpu.max"), "memory_max": read("/sys/fs/cgroup/memory.max"),
                "python": sys.version.split()[0], "pip_freeze_sha256": hashlib.sha256(freeze.encode()).hexdigest(),
                "packages": len(freeze.splitlines()), "mem_total_kib": next(
                    (int(l.split()[1]) for l in open("/proc/meminfo") if l.startswith("MemTotal")), None)})


def step_probe(plan: str, step: dict) -> None:
    engines = step.get("engines", ["engine_a", "engine_b"])
    for name in step["demos"]:
        path, sha = demo_path(name), expected_sha(name)
        for rnd in range(int(step.get("rounds", 3)) + 1):
            order = engines if rnd % 2 == 0 else list(reversed(engines))
            for engine in order:
                started = now()
                t = time.monotonic()
                out = run_tool([os.path.join(TOOLS, "parent_probe.py"), os.path.join(ROOT, engine), path, sha, "/dev/null"],
                               timeout=float(step.get("timeout", 1800)))
                out.pop("stages", None) if step.get("compact") else None
                emit(plan, {"op": "probe", "demo": name, "engine": engine, "round": rnd, "warmup": rnd == 0,
                            "started_at": started, "harness_wall_s": round(time.monotonic() - t, 2), **out})


def step_concurrency(plan: str, step: dict) -> None:
    name = step["demo"]
    out_file = os.path.join(RESULTS, f"{plan}-concurrency.tmp.jsonl")
    for engine in step.get("engines", ["engine_b", "engine_a"]):
        if os.path.exists(out_file):
            os.remove(out_file)
        proc = subprocess.run([sys.executable, os.path.join(TOOLS, "concurrency.py"), os.path.join(ROOT, engine),
                               demo_path(name), expected_sha(name), ",".join(str(j) for j in step.get("jobs", [1, 2])),
                               out_file], capture_output=True, text=True, timeout=float(step.get("timeout", 3600)))
        rows = [json.loads(l) for l in open(out_file)] if os.path.exists(out_file) else []
        for row in rows:
            row["demo"] = name
            emit(plan, {"op": "concurrency", **row})
        if not rows:
            emit(plan, {"op": "concurrency", "engine": engine, "demo": name, "error": proc.stderr[-300:]})


def step_resilience(plan: str, step: dict) -> None:
    work = os.path.join(DATA, "res_work")
    proc = subprocess.run([sys.executable, os.path.join(TOOLS, "resilience.py"), os.path.join(ROOT, "engine_a"),
                           os.path.join(ROOT, "engine_b"), demo_path(step.get("demo", "public-test60.dem")), work],
                          capture_output=True, text=True, timeout=3600)
    try:
        rows = json.loads(proc.stdout)
    except ValueError:
        rows = []
    for row in rows:
        emit(plan, {"op": "resilience", **row})
    if not rows:
        emit(plan, {"op": "resilience", "error": proc.stderr[-300:]})


def step_delete_demos(plan: str, step: dict) -> None:
    removed = 0
    for entry in os.listdir(DEMOS):
        os.remove(os.path.join(DEMOS, entry))
        removed += 1
    emit(plan, {"op": "delete_demos", "removed_files": removed, "left": os.listdir(DEMOS)})


STEPS = {"fetch_public": step_fetch_public, "runtime": step_runtime, "probe": step_probe,
         "concurrency": step_concurrency, "resilience": step_resilience, "delete_demos": step_delete_demos}


def run_plan(plan: dict) -> None:
    plan_id = plan["id"]
    with LOCK:  # one plan at a time: measurements must not overlap
        emit(plan_id, {"op": "plan_start", "steps": [s.get("op") for s in plan["steps"]]})
        for step in plan["steps"]:
            if (time.time() - FIRST_START) / 3600 > MAX_HOURS and step.get("op") != "delete_demos":
                emit(plan_id, {"op": "refused", "reason": "HOMOLOG_MAX_HOURS reached"})
                continue
            try:
                STEPS[step["op"]](plan_id, step)
            except Exception as exc:  # noqa: BLE001 - reported, next step continues
                emit(plan_id, {"op": step.get("op"), "error": f"{type(exc).__name__}: {str(exc)[:200]}"})
        emit(plan_id, {"op": "plan_end"})


def start_plan(plan: dict) -> None:
    if not PLAN_ID.fullmatch(str(plan.get("id", ""))) or not isinstance(plan.get("steps"), list):
        raise ValueError("bad plan")
    threading.Thread(target=run_plan, args=(plan,), daemon=True).start()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # no request logging (paths carry no secrets, but keep logs to results)
        pass

    def _reply(self, code: int, body: dict | str) -> None:
        data = (body if isinstance(body, str) else json.dumps(body)).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _authorized(self) -> bool:
        given = self.headers.get("authorization", "")
        ok = bool(TOKEN) and hmac.compare_digest(given.encode(), f"Bearer {TOKEN}".encode())
        if not ok:
            self._reply(401, {"error": "unauthorized"})
        return ok

    def do_GET(self):
        if self.path == "/health":
            return self._reply(200, {"ok": True})
        if not self._authorized():
            return
        match = re.fullmatch(r"/runs/([a-z0-9-]+)", self.path)
        if match and PLAN_ID.fullmatch(match.group(1)):
            path = os.path.join(RESULTS, match.group(1) + ".jsonl")
            return self._reply(200, open(path).read() if os.path.exists(path) else "")
        self._reply(404, {"error": "not found"})

    def do_PUT(self):
        if not self._authorized():
            return
        match = re.fullmatch(r"/demos/([A-Za-z0-9.-]+)", self.path)
        expected = (self.headers.get("x-sha256") or "").lower()
        try:
            path = demo_path(match.group(1)) if match else None
        except ValueError:
            path = None
        length = int(self.headers.get("content-length") or 0)
        if not path or not re.fullmatch(r"[0-9a-f]{64}", expected) or length <= 0 or length > 1_600_000_000:
            return self._reply(400, {"error": "bad request"})
        tmp, digest, left = path + ".part", hashlib.sha256(), length
        with open(tmp, "wb") as f:
            while left:
                block = self.rfile.read(min(1 << 20, left))
                if not block:
                    break
                digest.update(block)
                f.write(block)
                left -= len(block)
        if left or digest.hexdigest() != expected:
            os.remove(tmp)
            return self._reply(422, {"error": "incomplete or sha256 mismatch"})
        os.replace(tmp, path)
        with open(path + ".sha256", "w") as f:
            f.write(expected)
        emit("uploads", {"op": "upload", "demo": os.path.basename(path), "bytes": length, "sha256": expected})
        self._reply(201, {"stored": os.path.basename(path), "bytes": length})

    def do_POST(self):
        if not self._authorized():
            return
        if self.path != "/runs":
            return self._reply(404, {"error": "not found"})
        try:
            plan = json.loads(self.rfile.read(int(self.headers.get("content-length") or 0)))
            start_plan(plan)
        except (ValueError, KeyError):
            return self._reply(400, {"error": "bad plan"})
        self._reply(202, {"started": plan["id"]})

    def do_DELETE(self):
        if not self._authorized():
            return
        if self.path != "/demos":
            return self._reply(404, {"error": "not found"})
        step_delete_demos("deletes", {})
        self._reply(200, {"deleted": True})


if __name__ == "__main__":
    autorun = os.environ.get("HOMOLOG_AUTORUN")
    if autorun:
        plan = json.loads(autorun)
        if not os.path.exists(os.path.join(RESULTS, plan["id"] + ".jsonl")):
            start_plan(plan)
        else:
            print(f"HOMOLOG_INFO autorun {plan['id']} already has results; not rerun", flush=True)
    port = int(os.environ.get("PORT", "8080"))
    print(f"HOMOLOG_INFO listening port={port} token_set={bool(TOKEN)} max_hours={MAX_HOURS} window={WINDOW}", flush=True)
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
