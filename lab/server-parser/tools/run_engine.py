"""Server Parser Lab 1.0 — run one engine on one demo in a fresh child process.

The child does what the production child (`parser_child.run`) does: `parse_demo_file(path)` and
`json.dump(result, ensure_ascii=False, allow_nan=True)`. The parent measures the child from the
outside, so the measurement never runs inside the measured process:

- wall time (monotonic), CPU user/system and peak RSS (`os.wait4` rusage of the child);
- an RSS timeline from /proc/<pid>/status every 50 ms (cross-check of the peak);
- SHA-256 of the demo before the run (must equal --sha256) and SHA-256 of the output bytes.

Usage:
  python run_engine.py --engine DIR --demo FILE --sha256 HEX --out OUT.json [--stages] [--label L]
Prints one JSON line with the measurements. Never prints demo contents or player data.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import threading
import time

CHILD = r"""
import json, os, sys, time
from pathlib import Path
engine, demo, out, stages = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] == "1"
sys.path.insert(0, engine)
os.chdir(engine)
marks = []
if stages:
    sys.path.insert(0, os.path.dirname(os.path.abspath(sys.argv[5])))
    import stage_timer
    stage_timer.install(marks)
import parser as P
import parser_child as C
verify = None
if os.environ.get("LAB_VERIFY_RECORDS") == "1" and hasattr(P, "_fast_records"):
    sys.path.insert(0, os.path.dirname(os.path.abspath(sys.argv[5])))
    import verify_records
    verify = verify_records.install(P)
real_parse = P.parse_demo_file
spans = {}
def timed_parse(path):
    t = time.perf_counter()
    try:
        return real_parse(path)
    finally:
        spans["parse_s"] = time.perf_counter() - t
P.parse_demo_file = timed_parse
t0 = time.perf_counter()
# the production child path: parse, then write {"ok": true, "result": ...} through _write
code = C.run(demo, Path(out))
total = time.perf_counter() - t0
with open(out + ".timing", "w") as h:
    json.dump({"parse_s": spans.get("parse_s", 0.0), "dump_s": total - spans.get("parse_s", 0.0),
               "child_exit": code, "stages": marks, "verify_records": verify}, h)
sys.exit(code)
"""


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", required=True)
    ap.add_argument("--demo", required=True)
    ap.add_argument("--sha256", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--stages", action="store_true")
    ap.add_argument("--label", default="")
    ap.add_argument("--env", action="append", default=[], help="KEY=VALUE for the child")
    a = ap.parse_args()

    got = sha256(a.demo)
    if got != a.sha256:
        print(json.dumps({"label": a.label, "ok": False, "error": "DEMO_SHA_MISMATCH"}))
        return 2
    env = dict(os.environ)
    for kv in a.env:
        k, v = kv.split("=", 1)
        env[k] = v
    here = os.path.abspath(__file__)
    cmd = [sys.executable, "-c", CHILD, os.path.abspath(a.engine), os.path.abspath(a.demo),
           os.path.abspath(a.out), "1" if a.stages else "0", here]
    t0 = time.monotonic()
    # stderr goes to an unnamed temporary file, not a pipe: a child that writes more than the
    # pipe buffer (~64 KiB) would otherwise block forever while the parent waits in wait4.
    err_file = tempfile.TemporaryFile()
    proc = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=err_file)
    samples: list[int] = []
    stop = threading.Event()

    def sampler() -> None:
        path = f"/proc/{proc.pid}/status"
        while not stop.is_set():
            try:
                with open(path) as f:
                    for line in f:
                        if line.startswith("VmRSS:"):
                            samples.append(int(line.split()[1]))
                            break
            except OSError:
                return
            stop.wait(0.05)

    th = threading.Thread(target=sampler, daemon=True)
    th.start()
    _, status, ru = os.wait4(proc.pid, 0)
    wall = time.monotonic() - t0
    stop.set()
    err_file.seek(0)
    stderr = err_file.read().decode("utf-8", "replace")
    err_file.close()
    code = os.waitstatus_to_exitcode(status)
    rec = {
        "label": a.label,
        "engine": os.path.basename(os.path.abspath(a.engine)),
        "demo_sha256": got,
        "demo_bytes": os.path.getsize(a.demo),
        "ok": code == 0,
        "exit_code": code,
        "wall_s": round(wall, 3),
        "cpu_user_s": round(ru.ru_utime, 3),
        "cpu_sys_s": round(ru.ru_stime, 3),
        "peak_rss_mib": round(ru.ru_maxrss / 1024, 1),
        "sampled_peak_rss_mib": round(max(samples) / 1024, 1) if samples else None,
    }
    if code == 0:
        with open(a.out, "rb") as f:
            rec["payload_ok"] = f.read(12) == b'{"ok": true,'
        rec["ok"] = rec["payload_ok"]
        rec["output_sha256"] = sha256(a.out)
        rec["output_bytes"] = os.path.getsize(a.out)
        with open(a.out + ".timing") as f:
            timing = json.load(f)
        rec["parse_s"] = round(timing["parse_s"], 3)
        rec["dump_s"] = round(timing["dump_s"], 3)
        rec["verify_records"] = timing.get("verify_records")
        if a.stages:
            rec["stages"] = timing["stages"]
        rec["rss_timeline_kib"] = samples[:: max(1, len(samples) // 400)]
    else:
        # last line only: exception class, never demo data
        rec["stderr_tail"] = stderr.strip().splitlines()[-1][:300] if stderr.strip() else ""
    print(json.dumps(rec))
    return 0 if code == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
