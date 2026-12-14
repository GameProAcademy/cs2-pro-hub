"""Server Parser Lab 1.0 — resilience: engine A and engine B through the production boundary.

Every scenario runs `parser_isolated.parse_demo_file_isolated` of each engine (the real killable
child process, with its own timeout, memory limit and exit classification) and records what the
worker would see: a result (SHA-256 of its canonical JSON) or the exception class, wire error
code and failure class. The verdict per scenario is SAME when A and B end the same way.

Usage: python resilience.py ENGINE_A ENGINE_B VALID_DEMO WORKDIR > results.json
"""

from __future__ import annotations

import hashlib
import json
import os
import random
import shutil
import signal
import subprocess
import sys
import time

RUNNER = r"""
import hashlib, json, os, sys, time, threading
engine, demo, timeout, kill_after = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
os.chdir(engine); sys.path.insert(0, engine)
import parser_isolated as I
if kill_after > 0:
    # simulate the child being killed from outside (OOM killer / restart) mid-parse
    import subprocess as sp
    real_popen = sp.Popen
    def popen(*a, **k):
        p = real_popen(*a, **k)
        threading.Timer(kill_after, lambda: os.kill(p.pid, 9)).start()
        return p
    I.subprocess.Popen = popen
t = time.monotonic()
try:
    r = I.parse_demo_file_isolated(demo, timeout)
    out = {"outcome": "result", "digest": hashlib.sha256(json.dumps(r, sort_keys=True, ensure_ascii=False, allow_nan=True).encode()).hexdigest()}
except BaseException as e:
    out = {"outcome": "error", "type": type(e).__name__, "error_code": getattr(e, "error_code", None) or getattr(e, "code", None),
           "status": getattr(e, "status_code", None), "failure_class": getattr(e, "failure_class", None)}
out["seconds"] = round(time.monotonic() - t, 2)
print(json.dumps(out))
"""


def make_inputs(valid: str, work: str) -> dict[str, tuple[str, dict]]:
    os.makedirs(work, exist_ok=True)
    data = open(valid, "rb").read()
    rng = random.Random(20261213)
    inputs: dict[str, tuple[str, dict]] = {}

    def put(name: str, content: bytes, **opts) -> None:
        path = os.path.join(work, name)
        with open(path, "wb") as f:
            f.write(content)
        inputs[name] = (path, opts)

    put("valid", data)
    put("empty", b"")
    put("magic_only", b"PBDEMS2\x00")
    put("random_with_magic", b"PBDEMS2\x00" + rng.randbytes(1 << 20))
    put("not_a_demo_zip", b"PK\x03\x04" + rng.randbytes(1 << 16))
    put("truncated_50pct", data[: len(data) // 2])
    put("truncated_tail_4k", data[:-4096])
    flipped = bytearray(data)
    for _ in range(64):
        pos = rng.randrange(len(data) // 4, 3 * len(data) // 4)
        flipped[pos] ^= 0xFF
    put("bitflips_64", bytes(flipped))
    inputs["memory_limit_300MiB"] = (inputs["valid"][0], {"env": {"PARSER_CHILD_MEMORY_BYTES": str(300 << 20)}})
    inputs["timeout_3s"] = (inputs["valid"][0], {"timeout": 3})
    inputs["child_killed_5s"] = (inputs["valid"][0], {"kill_after": 5})
    inputs["valid_repeat"] = (inputs["valid"][0], {})
    return inputs


def run(engine: str, path: str, opts: dict) -> dict:
    env = {**os.environ, **opts.get("env", {})}
    timeout = float(opts.get("timeout", 600))
    kill_after = float(opts.get("kill_after", 0))
    before = _children_snapshot()
    p = subprocess.run([sys.executable, "-c", RUNNER, engine, path, str(timeout), str(kill_after)],
                       env=env, capture_output=True, text=True, timeout=900)
    time.sleep(0.5)
    leftover = _children_snapshot() - before
    try:
        out = json.loads(p.stdout.strip().splitlines()[-1])
    except Exception:  # noqa: BLE001
        out = {"outcome": "runner_failed", "stderr_tail": p.stderr[-200:]}
    out["orphan_parser_processes"] = len(leftover)
    return out


def _children_snapshot() -> set[int]:
    pids = set()
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                if b"parser_child" in f.read():
                    pids.add(int(pid))
        except OSError:
            pass
    return pids


def main() -> int:
    engine_a, engine_b, valid, work = sys.argv[1:5]
    inputs = make_inputs(valid, work)
    rows = []
    for name, (path, opts) in inputs.items():
        a = run(engine_a, path, opts)
        b = run(engine_b, path, opts)
        keys = ("outcome", "digest", "type", "error_code", "status", "failure_class")
        same = all(a.get(k) == b.get(k) for k in keys)
        rows.append({"scenario": name, "A": a, "B": b, "verdict": "SAME" if same else "DIFFERENT"})
        print(json.dumps(rows[-1]), file=sys.stderr, flush=True)
    json.dump(rows, sys.stdout, indent=1)
    shutil.rmtree(work, ignore_errors=True)
    return 0 if all(r["verdict"] == "SAME" for r in rows) else 1


if __name__ == "__main__":
    raise SystemExit(main())
