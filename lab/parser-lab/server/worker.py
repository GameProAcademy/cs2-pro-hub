"""CS2 PRO PARSER LAB — job worker (engine A queue, comparisons, retention).

One background thread. Engine A runs one demo at a time by default (LAB_ENGINE_A_CONCURRENCY,
max 2) in its own process group: cancellation and timeouts kill the whole group (the engine
process and the official parser child). The peak resident memory of the group is sampled from
/proc while it runs and taken from getrusage when it ends.

Comparisons run when every requested engine has reached a final state. Retention removes demo
files once engine A no longer needs them (or after LAB_DEMO_RETENTION_HOURS) and whole runs
after LAB_RESULT_RETENTION_DAYS.
"""
from __future__ import annotations

import gzip
import json
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import benchmarks
import comparator
from store import Store

FINAL = ("done", "error", "cancelled", "skipped")


def _group_rss(pgid: int) -> int:
    total = 0
    for proc in Path("/proc").iterdir():
        if not proc.name.isdigit():
            continue
        try:
            stat = (proc / "stat").read_text().rsplit(")", 1)[1].split()
            if int(stat[2]) != pgid:  # field 5 (pgrp) after the comm field
                continue
            for line in (proc / "status").read_text().splitlines():
                if line.startswith("VmRSS:"):
                    total += int(line.split()[1]) * 1024
        except (OSError, ValueError, IndexError):
            continue
    return total


class Worker:
    def __init__(self, store: Store, config: dict):
        self.store = store
        self.config = config
        self.engine_dir = Path(config["engine_a_dir"])
        self._procs: dict[str, subprocess.Popen] = {}
        self._cancel: set[str] = set()
        self._compare_queue: list[str] = []
        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._last_sweep = 0.0
        self._last_b_check = 0.0
        self.thread = threading.Thread(target=self._loop, name="parser-lab-worker", daemon=True)

    # ---------- public
    def start(self) -> None:
        self.thread.start()

    def stop(self) -> None:
        self._stop.set()

    def enqueue_a(self, run_id: str) -> None:
        self.store.set_engine(run_id, "A", state="queued", queued_at=time.time(), stage="queued")
        self.store.log(run_id, "info", "engine A queued")

    def cancel(self, run_id: str) -> None:
        with self._lock:
            self._cancel.add(run_id)
            proc = self._procs.get(run_id)
        if proc is not None and proc.poll() is None:
            try:
                os.killpg(proc.pid, signal.SIGKILL)
            except (ProcessLookupError, PermissionError):
                pass
        run = self.store.get_run(run_id)
        if run:
            a = run["engineRuns"].get("A") or {}
            if a.get("state") in ("pending", "queued"):
                self.store.set_engine(run_id, "A", state="cancelled", stage="cancelled", finished_at=time.time())
            b = run["engineRuns"].get("B") or {}
            if b.get("state") in ("pending", "queued", "running"):
                self.store.set_engine(run_id, "B", state="cancelled", stage="cancelled", finished_at=time.time())
            self.store.set_run(run_id, state="cancelled")
            self.store.log(run_id, "warn", "run cancelled by the operator")

    def maybe_compare(self, run_id: str) -> None:
        run = self.store.get_run(run_id)
        if not run or run["state"] == "cancelled":
            return
        states = {e: (run["engineRuns"].get(e) or {}).get("state") for e in ("A", "B")}
        if not all(s in FINAL for s in states.values()):
            return
        if run["engines"] == ["A", "B"] or set(run["engines"]) == {"A", "B"}:
            with self._lock:
                if run_id not in self._compare_queue:
                    self._compare_queue.append(run_id)
            self.store.set_run(run_id, state="comparing")
        else:
            self.store.set_run(run_id, state="done" if all(s in ("done", "skipped") for s in states.values()) else "error")

    # ---------- loop
    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                with self._lock:
                    compare_id = self._compare_queue.pop(0) if self._compare_queue else None
                if compare_id:
                    self._compare(compare_id)
                    continue
                if self.store.count_running("A") < self.config["engine_a_concurrency"]:
                    run_id = self.store.next_queued("A")
                    if run_id:
                        threading.Thread(target=self._run_a, args=(run_id,), daemon=True).start()
                        time.sleep(0.5)
                        continue
                if time.time() - self._last_b_check > 30:
                    self.expire_abandoned_b()
                if time.time() - self._last_sweep > 600:
                    self._sweep()
            except Exception as exc:  # noqa: BLE001 - the loop must survive one bad job
                self.store.log(None, "error", f"worker loop: {type(exc).__name__}")
            self._stop.wait(1.0)

    def _run_a(self, run_id: str) -> None:
        store, cfg = self.store, self.config
        run_dir = store.run_dir(run_id)
        demo = run_dir / "demo.dem"
        out = run_dir / "result_A.json"
        identity_file = run_dir / "identity_A.json"
        identity_file.write_text(json.dumps(cfg["engine_a_identity"]), encoding="utf-8")
        started = time.time()
        store.set_engine(run_id, "A", state="running", stage="parsing", started_at=started,
                         identity=cfg["engine_a_identity"], resource_scope=cfg.get("server_scope", "servidor do laboratório"))
        store.set_run(run_id, state="running")
        store.log(run_id, "info", "engine A started")
        env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "PYTHONPATH")}
        env["LAB_PARSE_TIMEOUT_SECONDS"] = str(cfg["engine_a_timeout_seconds"])
        env["TMPDIR"] = str(run_dir)
        if cfg.get("engine_a_child_memory_bytes"):
            env["PARSER_CHILD_MEMORY_BYTES"] = str(cfg["engine_a_child_memory_bytes"])
        stderr_path = run_dir / "engine_A.stderr.log"
        with open(stderr_path, "wb") as stderr_file:
            proc = subprocess.Popen([sys.executable, str(self.engine_dir / "run_engine_a.py"), str(demo), str(out),
                                     str(identity_file)], cwd=str(self.engine_dir), env=env,
                                    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=stderr_file,
                                    start_new_session=True)
        with self._lock:
            self._procs[run_id] = proc
        peak = 0
        deadline = started + cfg["engine_a_timeout_seconds"] + 120
        timed_out = False
        while proc.poll() is None:
            rss = _group_rss(proc.pid)
            if rss > peak:
                peak = rss
                store.set_engine(run_id, "A", meta={"sampledPeakRssBytes": peak, "currentRssBytes": rss})
            if time.time() > deadline:
                timed_out = True
                os.killpg(proc.pid, signal.SIGKILL)
            time.sleep(1.0)
        with self._lock:
            self._procs.pop(run_id, None)
            cancelled = run_id in self._cancel
        stderr_tail = stderr_path.read_bytes()[-400:].decode("utf-8", "replace") if stderr_path.exists() else ""
        wall_ms = round((time.time() - started) * 1000)
        meta_path = Path(str(out) + ".meta.json")
        meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
        usage = meta.get("usage") or {}
        peak_bytes = max(peak, usage.get("self_maxrss_bytes") or 0, usage.get("children_maxrss_bytes") or 0) or None
        cpu = None
        if usage:
            cpu = round((usage.get("self_cpu_seconds") or 0) + (usage.get("children_cpu_seconds") or 0), 3)
        common = {"finished_at": time.time(), "wall_ms": wall_ms, "peak_memory_bytes": peak_bytes, "cpu_seconds": cpu,
                  "meta": {**meta, "sampledPeakRssBytes": peak, "exitCode": proc.returncode}}
        if cancelled:
            store.set_engine(run_id, "A", state="cancelled", stage="cancelled", **common)
            store.log(run_id, "warn", "engine A cancelled (process group killed)")
        elif timed_out:
            store.set_engine(run_id, "A", state="error", stage="timeout", error_type="LabTimeout",
                             failure_class="RESOURCE_EXHAUSTED", **common)
            store.log(run_id, "error", "engine A timed out")
        elif proc.returncode != 0 or not out.exists():
            store.set_engine(run_id, "A", state="error", stage="crashed", error_type=f"exit:{proc.returncode}",
                             failure_class="PARSER_FAILURE", **common)
            store.log(run_id, "error", f"engine A exited {proc.returncode}: {stderr_tail[-200:]}")
        else:
            state = "done" if meta.get("ok") else "error"
            store.set_engine(run_id, "A", state=state, stage="finished", error_type=meta.get("error_type"),
                             failure_class=meta.get("failure_class"), **common)
            store.log(run_id, "info" if state == "done" else "warn",
                      f"engine A finished ok={meta.get('ok')} error_type={meta.get('error_type')}")
        self._drop_demo(run_id)
        self._record_a(run_id, out)
        self.maybe_compare(run_id)

    def _record_a(self, run_id: str, out: Path) -> None:
        """Benchmark row of engine A. Memory sources are kept apart, never summed:
        sampled = peak RSS of the engine's process group sampled from /proc every second;
        child_maxrss / self_maxrss = getrusage of the official parser child / the engine
        process; lab_process_rss_after = the API process after the run."""
        try:
            run = self.store.get_run(run_id)
            meta = (run["engineRuns"]["A"].get("meta") or {}) if run else {}
            usage = meta.get("usage") or {}
            # The map is not read from result_A.json here: loading a result of up to 256 MiB into the
            # API process only for one field inflated labProcessRssAfterBytes (review M4). The
            # comparison sets it (set_benchmark_verdict); A-only rows keep map = None.
            demo_map = None
            rss_after = None
            for line in Path("/proc/self/status").read_text().splitlines():
                if line.startswith("VmRSS:"):
                    rss_after = int(line.split()[1]) * 1024
            row = benchmarks.row_for(
                run, "A", lab_commit=str(self.config["build"].get("commit")), environment=benchmarks.server_environment(),
                config={"timeoutSeconds": self.config["engine_a_timeout_seconds"],
                        "concurrency": self.config["engine_a_concurrency"],
                        "childMemoryBytes": self.config.get("engine_a_child_memory_bytes")},
                engine_version=self.config["engine_a_identity"]["revision"], wasm_sha256=None,
                memory={"sampledGroupPeakRssBytes": meta.get("sampledPeakRssBytes"),
                        "childMaxRssBytes": usage.get("children_maxrss_bytes"),
                        "engineProcessMaxRssBytes": usage.get("self_maxrss_bytes"),
                        "labProcessRssAfterBytes": rss_after, "stagesMs": meta.get("stages_ms"),
                        "source": "servidor do laboratório: /proc + getrusage"})
            row["map"] = demo_map
            self.store.record_benchmark(row)
        except Exception as exc:  # noqa: BLE001 - benchmarks never break a run
            self.store.log(run_id, "warn", f"benchmark row A not recorded: {type(exc).__name__}")

    def _drop_demo(self, run_id: str) -> None:
        """Engine B reads the operator's local file; the server copy is only for engine A."""
        demo = self.store.run_dir(run_id) / "demo.dem"
        if demo.exists() and not self.config.get("keep_demos"):
            demo.unlink()
            self.store.set_run(run_id, demo_deleted_at=time.time())
            self.store.log(run_id, "info", "demo file deleted after engine A (retention)")

    def _load_result(self, run_id: str, engine: str) -> dict | None:
        run_dir = self.store.run_dir(run_id)
        for path, opener in ((run_dir / f"result_{engine}.json", open), (run_dir / f"result_{engine}.json.gz", gzip.open)):
            if path.exists():
                try:
                    with opener(path, "rt", encoding="utf-8") as handle:
                        return json.load(handle)
                except (OSError, ValueError, EOFError):
                    return {"ok": False, "error_type": "UnreadableResult"}
        return None

    def _chain(self, run_id: str, engine: str, salt: str) -> dict | None:
        run_dir = self.store.run_dir(run_id)
        src = run_dir / f"result_{engine}.json"
        if not src.exists() and (run_dir / f"result_{engine}.json.gz").exists():
            with gzip.open(run_dir / f"result_{engine}.json.gz", "rb") as gz, open(src, "wb") as plain:
                shutil.copyfileobj(gz, plain)
        if not src.exists():
            return None
        out = run_dir / f"chain_{engine}.json"
        try:
            subprocess.run([self.config["node"], self.config["chain_path"], str(src), str(out), salt],
                           check=True, timeout=600, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.PIPE, env={"PATH": os.environ.get("PATH", ""),
                                                        "NODE_OPTIONS": "--max-old-space-size=3072"})
            return json.loads(out.read_text())
        except (subprocess.SubprocessError, OSError, ValueError) as exc:
            self.store.log(run_id, "error", f"contract chain {engine} failed: {type(exc).__name__}")
            return {"ran": False, "error": type(exc).__name__}
        finally:
            if engine == "B" and (run_dir / "result_B.json.gz").exists() and src.exists():
                src.unlink()  # keep the compressed copy only

    def _compare(self, run_id: str) -> None:
        started = time.time()
        run = self.store.get_run(run_id)
        if not run:
            return
        salt = run["demo_sha256"] or run_id
        try:
            a = self._load_result(run_id, "A")  # engine A writes a document whenever it ran
            b = self._load_result(run_id, "B") or _failure_doc(run["engineRuns"].get("B"))
            chain_a = self._chain(run_id, "A", salt) if a and a.get("ok") else None
            chain_b = self._chain(run_id, "B", salt) if b and b.get("ok") else None
            report = comparator.compare(a, b, chain_a, chain_b, salt=salt)
            del a, b
        except Exception as exc:  # noqa: BLE001
            report = {"schema": comparator.SCHEMA, "verdict": "FAILED", "reason": type(exc).__name__}
        wall_ms = round((time.time() - started) * 1000)
        run = self.store.get_run(run_id) or run
        meta = report_meta(run, wall_ms)
        report["run"] = meta
        run_dir = self.store.run_dir(run_id)
        (run_dir / "report.json").write_text(json.dumps(report, sort_keys=True, indent=1, default=str), encoding="utf-8")
        (run_dir / "report.md").write_text(comparator.render_markdown(report, meta), encoding="utf-8")
        summary = {k: report.get(k) for k in ("verdict", "differences", "domains", "ok", "errorTypes", "sameFailure")}
        summary["contractChain"] = (report.get("contractChain") or {}).get("status")
        self.store.save_comparison(run_id, report["verdict"], wall_ms, summary)
        summaries = report.get("summaries") or {}
        demo_map = ((summaries.get("A") or {}).get("map")) or ((summaries.get("B") or {}).get("map"))
        self.store.set_benchmark_verdict(run_id, report["verdict"], demo_map)
        self.store.set_run(run_id, state="done")
        self.store.log(run_id, "info", f"comparison {report['verdict']} in {wall_ms} ms")

    def expire_abandoned_b(self, now: float | None = None) -> list[str]:
        """No job stays stuck forever (Lab 3.0 resilience): an engine-B run whose page stopped
        sending its heartbeat for LAB_ENGINE_B_STALE_SECONDS fails as CLIENT_ABANDONED, and the run
        settles like any other failure (never as a success)."""
        self._last_b_check = time.time()
        now = now or time.time()
        expired = self.store.stale_engine_b(now - self.config.get("engine_b_stale_seconds", 600))
        done = []
        for run_id in expired:
            if not self.store.abandon_engine_b(run_id, now):
                continue
            done.append(run_id)
            self.store.log(run_id, "warn", "engine B stopped reporting (page closed or reloaded): marked as failed")
            try:  # the failure counts against its version's success rate, like any failure
                run = self.store.get_run(run_id) or {}
                b = (run.get("engineRuns") or {}).get("B") or {}
                self.store.record_benchmark({
                    "at": now, "run_id": run_id, "engine": "B", "demo_sha256": run.get("demo_sha256"),
                    "demo_bytes": run.get("demo_bytes"),
                    **_abandoned_environment(b),
                    "engine_version": self.store.last_engine_version("B", str(self.config["build"].get("commit"))),
                    "lab_commit": str(self.config["build"].get("commit")), "state": "error",
                    "error_type": "CLIENT_ABANDONED",
                    "wall_ms": round((now - (b.get("started_at") or now)) * 1000),
                    "memory": {"source": "execução abandonada: a página parou de responder"}})
            except Exception as exc:  # noqa: BLE001 - benchmarks never break the loop
                self.store.log(run_id, "warn", f"benchmark row B not recorded: {type(exc).__name__}")
            self.maybe_compare(run_id)
        return done

    def _sweep(self) -> None:
        self._last_sweep = time.time()
        demo_cut = time.time() - self.config["demo_retention_hours"] * 3600
        for row in self.store.expired_demos(demo_cut):
            demo = self.store.run_dir(row["id"]) / "demo.dem"
            if demo.exists():
                demo.unlink()
            self.store.set_run(row["id"], demo_deleted_at=time.time())
        run_cut = time.time() - self.config["result_retention_days"] * 86400
        for row in self.store.expired_runs(run_cut):
            shutil.rmtree(self.store.run_dir(row["id"]), ignore_errors=True)
            self.store.delete_run(row["id"])
            self.store.log(None, "info", "run removed by retention")


#: Browser error codes that are the official demo error classes (src/lib/client-parser).
BROWSER_DEMO_ERRORS = {"CLIENT_DEMO_CORRUPTED": "CorruptedDemoError", "CLIENT_DEMO_INVALID": "InvalidDemoError",
                       "CLIENT_DEMO_UNSUPPORTED": "UnsupportedDemoError"}


def _failure_doc(engine_run: dict | None) -> dict | None:
    """Engine B reports a failure as an error code only (no document): it is compared as a
    failure, with its official class when the code maps to one. Engine A always writes a
    document when it ran, so a missing engine-A result stays missing (INCOMPLETE)."""
    if not engine_run or engine_run.get("state") != "error" or not engine_run.get("error_type"):
        return None
    code = str(engine_run["error_type"])
    return {"ok": False, "error_type": BROWSER_DEMO_ERRORS.get(code, code), "engine_error_code": code}


def report_meta(run: dict, compare_ms: int) -> dict:
    engines = {}
    labels = {"A": "CS2 PRO PARSER LAB — OFFICIAL ENGINE CLONE", "B": "CS2 PRO PARSER LAB — BROWSER ENGINE"}
    for engine in ("A", "B"):
        e = run["engineRuns"].get(engine) or {}
        identity = e.get("identity")
        engines[engine] = {
            "label": labels[engine], "state": e.get("state"), "wallMs": e.get("wall_ms"),
            "peakMemoryBytes": e.get("peak_memory_bytes"), "cpuSeconds": e.get("cpu_seconds"),
            "resourceScope": e.get("resource_scope"), "errorType": e.get("error_type"),
            "identity": (identity or {}).get("revision") if isinstance(identity, dict) else identity,
            "stages": (e.get("meta") or {}).get("stages_ms") if isinstance(e.get("meta"), dict) else None,
        }
    return {"runId": run["id"], "demoSha256": run.get("demo_sha256"), "demoBytes": run.get("demo_bytes"),
            "engines": engines, "compareMs": compare_ms}


def _abandoned_environment(engine_b: dict) -> dict:
    """Environment of an abandoned engine-B run, from what the page sent at engine-b/start."""
    env = (engine_b.get("meta") or {}).get("browser") if isinstance(engine_b.get("meta"), dict) else None
    if not isinstance(env, dict):
        return {}
    import benchmarks  # local: the worker module does not otherwise depend on it
    return {"environment": env, "environment_id": benchmarks.environment_id(env)}
