"""CS2 PRO PARSER LAB — deployment self-test (once per deployed commit, no public route).

Runs inside the deployed service, after start-up, once per build commit (marker on the lab
volume), and writes its outcome to the service log (one line, prefix PARSER_LAB_SELFTEST):

1. the isolation audit, including the negative probes against production;
2. engine A on the pinned public demoparser test demo (downloaded and verified by SHA-256):
   state, time, CPU, peak memory, and the engine-independent fingerprint of the result
   (comparator.fingerprint), so it can be compared with an engine-B run made elsewhere;
3. engine A on the first half of the same demo (a corrupted demo): the official error class.

It uses the normal queue and worker; the runs appear in the lab history with the note
"selftest:<commit>". Nothing leaves the lab but the two outbound requests of step 1 and the
download of the public demo.
"""
from __future__ import annotations

import json
import os
import threading
import time
from pathlib import Path

import acceptance
import comparator
import isolation


def _emit(event: str, payload: dict) -> None:
    print("PARSER_LAB_SELFTEST " + json.dumps({"event": event, **payload}, sort_keys=True, default=str), flush=True)


def _run_variant(store, worker, commit: str, variant: str) -> dict:
    run_id = store.create_run(["A"], note=f"selftest:{commit[:12]}:{variant}")
    started = time.time()
    sha, size = acceptance.download_demo(store.run_dir(run_id) / "demo.dem", variant)
    store.set_run(run_id, state="uploaded", demo_sha256=sha, demo_bytes=size)
    download_ms = round((time.time() - started) * 1000)
    worker.enqueue_a(run_id)
    while True:
        run = store.get_run(run_id)
        a = run["engineRuns"]["A"]
        if a["state"] in ("done", "error", "cancelled"):
            break
        time.sleep(2)
    out = {"variant": variant, "runId": run_id, "demoSha256": sha, "demoBytes": size, "downloadMs": download_ms,
           "state": a["state"], "errorType": a.get("error_type"), "failureClass": a.get("failure_class"),
           "wallMs": a.get("wall_ms"), "cpuSeconds": a.get("cpu_seconds"), "peakMemoryBytes": a.get("peak_memory_bytes"),
           "stagesMs": (a.get("meta") or {}).get("stages_ms") if isinstance(a.get("meta"), dict) else None,
           "usage": (a.get("meta") or {}).get("usage") if isinstance(a.get("meta"), dict) else None}
    result = store.run_dir(run_id) / "result_A.json"
    if result.exists():
        out["fingerprint"] = comparator.fingerprint(json.loads(result.read_text()))
        if out["fingerprint"].get("ok"):
            started = time.time()
            chain = worker._chain(run_id, "A", sha) or {}
            out["contractChain"] = {k: chain.get(k) for k in ("ran", "productionGate", "contractGate", "digests", "counts")}
            out["contractChain"]["ms"] = round((time.time() - started) * 1000)
    return out


def run(store, worker, config: dict) -> None:
    commit = str(config["build"].get("commit") or "local")
    marker_dir = Path(config["data_dir"]) / "selftest"
    marker_dir.mkdir(parents=True, exist_ok=True)
    marker = marker_dir / f"{commit[:40]}.json"
    if marker.exists() or config.get("dev") or os.environ.get("LAB_SELFTEST") == "0":
        return
    report = {"commit": commit, "at": time.time()}
    try:
        report["isolation"] = isolation.run(config["token"])
        _emit("isolation", report["isolation"])
        for variant in ("full", "truncated50"):
            report[variant] = _run_variant(store, worker, commit, variant)
            _emit(f"engineA:{variant}", report[variant])
    except Exception as exc:  # noqa: BLE001 - a failed self-test is reported, never fatal
        report["error"] = type(exc).__name__
        _emit("error", {"error": type(exc).__name__})
    marker.write_text(json.dumps(report, sort_keys=True, default=str))
    _emit("done", {"commit": commit})


def start(store, worker, config: dict) -> None:
    threading.Thread(target=run, args=(store, worker, config), name="parser-lab-selftest", daemon=True).start()
