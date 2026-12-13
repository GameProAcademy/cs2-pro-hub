"""CS2 PRO PARSER LAB — experimental store (SQLite on the lab volume).

Exclusive to the lab: one SQLite file under LAB_DATA_DIR. No connection to any production
database, queue or storage exists in this module or anywhere in the lab.

Tables: runs (one demo, one or both engines), engine_runs (state machine per engine),
comparisons (one per run), events (execution log). Demo files and results live under
LAB_DATA_DIR/runs/<run_id>/ and are removed by the retention sweep.
"""
from __future__ import annotations

import json
import sqlite3
import threading
import time
import uuid
from pathlib import Path
from typing import Any

ENGINE_STATES = ("pending", "queued", "running", "done", "error", "cancelled", "skipped")
RUN_STATES = ("created", "uploaded", "running", "comparing", "done", "error", "cancelled")

REQUEUE_MARK = "engine A requeued after a lab restart"

SCHEMA = """
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  created_at REAL NOT NULL,
  updated_at REAL NOT NULL,
  state TEXT NOT NULL,
  engines TEXT NOT NULL,
  demo_sha256 TEXT,
  demo_bytes INTEGER,
  demo_deleted_at REAL,
  note TEXT
);
CREATE TABLE IF NOT EXISTS engine_runs (
  run_id TEXT NOT NULL,
  engine TEXT NOT NULL,
  state TEXT NOT NULL,
  stage TEXT,
  queued_at REAL,
  started_at REAL,
  finished_at REAL,
  wall_ms INTEGER,
  peak_memory_bytes INTEGER,
  cpu_seconds REAL,
  resource_scope TEXT,
  error_type TEXT,
  failure_class TEXT,
  identity TEXT,
  meta TEXT,
  PRIMARY KEY (run_id, engine)
);
CREATE TABLE IF NOT EXISTS comparisons (
  run_id TEXT PRIMARY KEY,
  created_at REAL NOT NULL,
  verdict TEXT NOT NULL,
  wall_ms INTEGER,
  summary TEXT
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT,
  at REAL NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_run ON events(run_id, id);
CREATE TABLE IF NOT EXISTS benchmarks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at REAL NOT NULL,
  run_id TEXT NOT NULL,
  engine TEXT NOT NULL,
  demo_sha256 TEXT,
  demo_bytes INTEGER,
  map TEXT,
  engine_version TEXT,
  lab_commit TEXT,
  wasm_sha256 TEXT,
  environment_id TEXT,
  environment TEXT,
  config TEXT,
  state TEXT,
  error_type TEXT,
  wall_ms INTEGER,
  peak_memory_bytes INTEGER,
  memory TEXT,
  cpu_seconds REAL,
  verdict TEXT,
  UNIQUE (run_id, engine)
);
CREATE INDEX IF NOT EXISTS benchmarks_demo ON benchmarks(demo_sha256, engine);
CREATE TABLE IF NOT EXISTS diagnostics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at REAL NOT NULL,
  environment_id TEXT,
  environment TEXT,
  label TEXT,
  results TEXT
);
"""


class Store:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir
        self.runs_dir = data_dir / "runs"
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._db = sqlite3.connect(data_dir / "parser-lab.sqlite3", check_same_thread=False,
                                   isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.executescript(SCHEMA)
        # Lab 3.0: last sign of life of an engine-B run (the page posts every 30 s while it runs).
        try:
            self._db.execute("ALTER TABLE engine_runs ADD COLUMN heartbeat_at REAL")
        except sqlite3.OperationalError:
            pass  # already there
        # A process restart (deploy, crash, or the platform stopping the container) leaves no
        # engine running. Queued jobs were never started and simply stay in the queue (review M3).
        # Interrupted (running) engine-A jobs whose demo is still on the volume are put back
        # in the queue ONCE (meta.recoveries); anything else is closed as LabRestarted.
        self.recovered: list[str] = []
        with self._lock:
            rows = [dict(r) for r in self._db.execute(
                "SELECT run_id, state, meta FROM engine_runs WHERE state='running' AND engine='A'")]
        for row in rows:
            meta = _decode(row).get("meta") or {}
            meta = meta if isinstance(meta, dict) else {}
            demo = self.runs_dir / row["run_id"] / "demo.dem"
            # Count earlier recoveries in the append-only event log, not in meta: the worker
            # rewrites meta while it samples memory, which erased the counter and would have let a
            # job that kills the container be requeued on every restart (found in the 2.0 test).
            with self._lock:
                done = self._db.execute(
                    "SELECT COUNT(*) FROM events WHERE run_id=? AND message LIKE ?",
                    (row["run_id"], f"{REQUEUE_MARK}%")).fetchone()[0]
            if demo.exists() and done < 1:
                meta["recoveries"] = done + 1
                self.set_engine(row["run_id"], "A", state="queued", stage="requeued after restart",
                                queued_at=time.time(), started_at=None, meta=meta)
                self.log(row["run_id"], "warn", f"{REQUEUE_MARK} (engine A was {row['state']}; recovery 1)")
                self.recovered.append(row["run_id"])
            else:
                self.set_engine(row["run_id"], "A", state="error", error_type="LabRestarted",
                                failure_class="CANCELLED", finished_at=time.time())
                self.log(row["run_id"], "error", "engine A interrupted by a lab restart (not requeued)")

    # ---------- helpers
    def _rows(self, sql: str, args: tuple = ()) -> list[dict]:
        with self._lock:
            return [dict(r) for r in self._db.execute(sql, args)]

    def run_dir(self, run_id: str) -> Path:
        if not _valid_id(run_id):
            raise ValueError("invalid run id")
        return self.runs_dir / run_id

    # ---------- runs
    def create_run(self, engines: list[str], note: str | None = None) -> str:
        run_id = uuid.uuid4().hex
        now = time.time()
        with self._lock:
            self._db.execute("INSERT INTO runs (id, created_at, updated_at, state, engines, note) VALUES (?,?,?,?,?,?)",
                             (run_id, now, now, "created", ",".join(engines), (note or "")[:200]))
            for engine in ("A", "B"):
                self._db.execute("INSERT INTO engine_runs (run_id, engine, state) VALUES (?,?,?)",
                                 (run_id, engine, "pending" if engine in engines else "skipped"))
        self.run_dir(run_id).mkdir(parents=True, exist_ok=True)
        self.log(run_id, "info", f"run created engines={','.join(engines)}")
        return run_id

    def set_run(self, run_id: str, **fields: Any) -> None:
        fields["updated_at"] = time.time()
        cols = ", ".join(f"{k}=?" for k in fields)
        with self._lock:
            self._db.execute(f"UPDATE runs SET {cols} WHERE id=?", (*fields.values(), run_id))

    def set_engine(self, run_id: str, engine: str, **fields: Any) -> None:
        for key in ("identity", "meta"):
            if key in fields and not isinstance(fields[key], (str, type(None))):
                fields[key] = json.dumps(fields[key], sort_keys=True)
        cols = ", ".join(f"{k}=?" for k in fields)
        with self._lock:
            self._db.execute(f"UPDATE engine_runs SET {cols} WHERE run_id=? AND engine=?",
                             (*fields.values(), run_id, engine))
            self._db.execute("UPDATE runs SET updated_at=? WHERE id=?", (time.time(), run_id))

    def get_run(self, run_id: str) -> dict | None:
        rows = self._rows("SELECT * FROM runs WHERE id=?", (run_id,))
        if not rows:
            return None
        run = rows[0]
        run["engines"] = run["engines"].split(",") if run["engines"] else []
        run["engineRuns"] = {r["engine"]: _decode(r) for r in
                             self._rows("SELECT * FROM engine_runs WHERE run_id=? ORDER BY engine", (run_id,))}
        comp = self._rows("SELECT * FROM comparisons WHERE run_id=?", (run_id,))
        run["comparison"] = _decode(comp[0]) if comp else None
        return run

    def list_runs(self, limit: int = 50) -> list[dict]:
        ids = [r["id"] for r in self._rows("SELECT id FROM runs ORDER BY created_at DESC LIMIT ?", (limit,))]
        return [r for r in (self.get_run(i) for i in ids) if r]

    def delete_run(self, run_id: str) -> None:
        with self._lock:
            for table, col in (("events", "run_id"), ("comparisons", "run_id"), ("engine_runs", "run_id"), ("runs", "id")):
                self._db.execute(f"DELETE FROM {table} WHERE {col}=?", (run_id,))

    def save_comparison(self, run_id: str, verdict: str, wall_ms: int, summary: dict) -> None:
        with self._lock:
            self._db.execute("INSERT OR REPLACE INTO comparisons (run_id, created_at, verdict, wall_ms, summary) VALUES (?,?,?,?,?)",
                             (run_id, time.time(), verdict, wall_ms, json.dumps(summary, sort_keys=True)))

    def last_engine_version(self, engine: str, lab_commit: str) -> str | None:
        rows = self._rows("SELECT engine_version FROM benchmarks WHERE engine=? AND lab_commit=? "
                          "AND engine_version IS NOT NULL ORDER BY id DESC LIMIT 1", (engine, lab_commit))
        return rows[0]["engine_version"] if rows else None

    def next_queued(self, engine: str = "A") -> str | None:
        rows = self._rows("SELECT run_id FROM engine_runs WHERE engine=? AND state='queued' ORDER BY queued_at LIMIT 1", (engine,))
        return rows[0]["run_id"] if rows else None

    def stale_engine_b(self, cutoff: float) -> list[str]:
        """Engine-B runs whose browser stopped reporting (tab closed or reloaded, machine asleep):
        pending or running with no heartbeat, start or creation newer than ``cutoff``."""
        rows = self._rows(
            "SELECT e.run_id FROM engine_runs e JOIN runs r ON r.id = e.run_id "
            "WHERE e.engine='B' AND e.state IN ('pending','running') "
            "AND r.state NOT IN ('done','error','cancelled') "
            "AND COALESCE(e.heartbeat_at, e.started_at, r.created_at) < ?", (cutoff,))
        return [r["run_id"] for r in rows]

    def abandon_engine_b(self, run_id: str, now: float) -> bool:
        """Marks engine B abandoned only if it is still pending/running (a finish that lands
        between the stale query and this update is never overwritten)."""
        with self._lock:
            cur = self._db.execute(
                "UPDATE engine_runs SET state='error', stage='abandoned', error_type='CLIENT_ABANDONED', "
                "failure_class='CLIENT', finished_at=? WHERE run_id=? AND engine='B' AND state IN ('pending','running')",
                (now, run_id))
            if cur.rowcount:
                self._db.execute("UPDATE runs SET updated_at=? WHERE id=?", (now, run_id))
            return bool(cur.rowcount)

    def count_running(self, engine: str = "A") -> int:
        return self._rows("SELECT COUNT(*) AS n FROM engine_runs WHERE engine=? AND state='running'", (engine,))[0]["n"]

    # ---------- benchmarks (one row per engine run; kept when the run itself expires)
    def record_benchmark(self, row: dict) -> None:
        for key in ("environment", "config", "memory"):
            if key in row and not isinstance(row[key], (str, type(None))):
                row[key] = json.dumps(row[key], sort_keys=True)
        cols = ", ".join(row)
        marks = ", ".join("?" for _ in row)
        updates = ", ".join(f"{k}=excluded.{k}" for k in row if k not in ("run_id", "engine"))
        with self._lock:
            self._db.execute(f"INSERT INTO benchmarks ({cols}) VALUES ({marks}) "
                             f"ON CONFLICT(run_id, engine) DO UPDATE SET {updates}", tuple(row.values()))

    def set_benchmark_verdict(self, run_id: str, verdict: str, demo_map: str | None) -> None:
        with self._lock:
            self._db.execute("UPDATE benchmarks SET verdict=?, map=COALESCE(map, ?) WHERE run_id=?",
                             (verdict, demo_map, run_id))

    def benchmarks(self, demo: str | None = None, engine: str | None = None, limit: int = 1000) -> list[dict]:
        sql, args = "SELECT * FROM benchmarks WHERE 1=1", []
        if demo:
            sql += " AND demo_sha256=?"
            args.append(demo)
        if engine:
            sql += " AND engine=?"
            args.append(engine)
        sql += " ORDER BY at DESC LIMIT ?"
        args.append(limit)
        return [_decode(r) for r in self._rows(sql, tuple(args))]

    # ---------- browser diagnostics (Lab 3.0 phase 6: timings only)
    def record_diagnostics(self, environment_id: str, environment: dict, label: str, results: dict) -> int:
        with self._lock:
            cur = self._db.execute(
                "INSERT INTO diagnostics (at, environment_id, environment, label, results) VALUES (?,?,?,?,?)",
                (time.time(), environment_id, json.dumps(environment, sort_keys=True), label[:80],
                 json.dumps(results, sort_keys=True)))
            return int(cur.lastrowid)

    def diagnostics(self, limit: int = 200) -> list[dict]:
        return [_decode(r) for r in self._rows("SELECT * FROM diagnostics ORDER BY id DESC LIMIT ?", (limit,))]

    # ---------- events
    def log(self, run_id: str | None, level: str, message: str) -> None:
        with self._lock:
            self._db.execute("INSERT INTO events (run_id, at, level, message) VALUES (?,?,?,?)",
                             (run_id, time.time(), level, message[:500]))

    def events(self, run_id: str | None = None, limit: int = 200) -> list[dict]:
        if run_id:
            return self._rows("SELECT * FROM events WHERE run_id=? ORDER BY id DESC LIMIT ?", (run_id, limit))
        return self._rows("SELECT * FROM events ORDER BY id DESC LIMIT ?", (limit,))

    # ---------- dashboard
    def stats(self) -> dict:
        engines = {}
        for engine in ("A", "B"):
            rows = self._rows("SELECT state, wall_ms, peak_memory_bytes FROM engine_runs WHERE engine=? AND state NOT IN ('skipped','pending')", (engine,))
            done = [r for r in rows if r["state"] == "done"]
            walls = [r["wall_ms"] for r in done if r["wall_ms"]]
            mems = [r["peak_memory_bytes"] for r in done if r["peak_memory_bytes"]]
            engines[engine] = {
                "runs": len(rows), "done": len(done),
                "errors": sum(1 for r in rows if r["state"] == "error"),
                "cancelled": sum(1 for r in rows if r["state"] == "cancelled"),
                "avgWallMs": round(sum(walls) / len(walls)) if walls else None,
                "avgPeakMemoryBytes": round(sum(mems) / len(mems)) if mems else None,
                "maxPeakMemoryBytes": max(mems) if mems else None,
            }
        verdicts = {r["verdict"]: r["n"] for r in self._rows("SELECT verdict, COUNT(*) AS n FROM comparisons GROUP BY verdict")}
        demos = self._rows("SELECT COUNT(DISTINCT demo_sha256) AS n FROM runs WHERE demo_sha256 IS NOT NULL")[0]["n"]
        return {"engines": engines, "verdicts": verdicts, "distinctDemos": demos,
                "runs": self._rows("SELECT COUNT(*) AS n FROM runs")[0]["n"]}

    def expired_demos(self, older_than: float) -> list[dict]:
        return self._rows("SELECT id FROM runs WHERE demo_deleted_at IS NULL AND demo_sha256 IS NOT NULL AND updated_at < ?", (older_than,))

    def expired_runs(self, older_than: float) -> list[dict]:
        return self._rows("SELECT id FROM runs WHERE created_at < ?", (older_than,))


def _valid_id(run_id: str) -> bool:
    return len(run_id) == 32 and all(c in "0123456789abcdef" for c in run_id)


def _decode(row: dict) -> dict:
    out = dict(row)
    for key in ("identity", "meta", "summary", "environment", "config", "memory", "results"):
        if isinstance(out.get(key), str):
            try:
                out[key] = json.loads(out[key])
            except ValueError:
                pass
    return out
