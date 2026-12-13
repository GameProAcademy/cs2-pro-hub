"""CS2 PRO PARSER LAB — continuous benchmarks per engine version.

Every engine run (A on the lab server, B in an operator's browser) leaves one row: demo SHA-256,
size and map, engine, engine version, lab commit, WASM hash, environment, configuration, state,
time, peak memory (with the source of each figure), CPU and the comparison verdict.

Rows are grouped by (demo, engine, environment, engine version). The environment is part of
the key on purpose: results from different machines are never pooled. `compare` answers, per
demo/engine/environment, whether a version is faster, uses less memory, produced the same data
(verdicts) and failed more or less often than another version.
"""
from __future__ import annotations

import hashlib
import json
import statistics
from typing import Any

ENGINE_A_SCOPE = "servidor do laboratório"
ENGINE_B_SCOPE = "navegador do operador"


def environment_id(env: dict) -> str:
    """Stable id of a measuring environment (no personal data: versions and hardware class)."""
    keys = ("kind", "host", "browser", "browserVersion", "os", "osVersion", "arch", "cores", "deviceMemoryGiB",
            "vcpuLimit", "memoryLimitGB", "region")
    canonical = json.dumps({k: env.get(k) for k in keys}, sort_keys=True)
    return hashlib.sha256(canonical.encode()).hexdigest()[:12]


def _cgroup_memory_limit() -> int | None:
    for path in ("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"):
        try:
            raw = open(path).read().strip()
        except OSError:
            continue
        if raw.isdigit() and int(raw) < 1 << 50:
            return int(raw)
    return None


def _cgroup_cpu_limit() -> float | None:
    try:
        quota, period = open("/sys/fs/cgroup/cpu.max").read().split()
        return round(int(quota) / int(period), 2) if quota != "max" else None
    except (OSError, ValueError):
        return None


def server_environment() -> dict:
    import os

    railway = bool(os.environ.get("RAILWAY_ENVIRONMENT_ID"))
    mem = _cgroup_memory_limit()
    return {"kind": "server", "host": "railway" if railway else "local",
            "region": os.environ.get("RAILWAY_REPLICA_REGION") or None,
            "vcpuLimit": _cgroup_cpu_limit() or os.cpu_count(),
            "memoryLimitGB": round(mem / 1e9, 2) if mem else None,
            "os": "linux", "arch": os.uname().machine, "python": "3.12.16"}


def browser_environment(browser: dict | None) -> dict:
    b = browser or {}
    return {"kind": "browser", "host": "operator", "browser": b.get("brand"), "browserVersion": b.get("version"),
            "os": b.get("platform"), "osVersion": b.get("platformVersion"), "arch": b.get("arch"),
            "cores": b.get("hardwareConcurrency"), "deviceMemoryGiB": b.get("deviceMemoryGiB"),
            "userAgent": (b.get("userAgent") or "")[:200]}


def _stats(values: list[float]) -> dict | None:
    values = [v for v in values if isinstance(v, (int, float))]
    if not values:
        return None
    return {"n": len(values), "min": min(values), "median": statistics.median(values), "max": max(values)}


def config_key(config: dict | None) -> str:
    """Experimental settings (instance policy, Python gc, ...) are part of the group: runs with
    different settings are different experiments and must never be pooled into one median."""
    items = sorted((k, v) for k, v in (config or {}).items() if v not in (None, False, ""))
    return ",".join(f"{k}={v}" for k, v in items) or "default"


def summarize(rows: list[dict]) -> list[dict]:
    groups: dict[tuple, list[dict]] = {}
    for r in rows:
        key = (r.get("demo_sha256"), r.get("engine"), r.get("environment_id"), r.get("engine_version"),
               config_key(r.get("config")))
        groups.setdefault(key, []).append(r)
    out = []
    for (demo, engine, env_id, version, cfg), items in groups.items():
        done = [i for i in items if i.get("state") == "done"]
        out.append({
            "demoSha256": demo, "demoBytes": items[0].get("demo_bytes"), "map": next((i["map"] for i in items if i.get("map")), None),
            "engine": engine, "environmentId": env_id, "environment": items[0].get("environment"),
            "engineVersion": version, "configKey": cfg, "config": items[0].get("config"), "labCommits": sorted({i.get("lab_commit") or "?" for i in items}),
            "runs": len(items), "done": len(done),
            "errors": sum(1 for i in items if i.get("state") == "error"),
            "cancelled": sum(1 for i in items if i.get("state") == "cancelled"),
            "wallMs": _stats([i.get("wall_ms") for i in done]),
            "peakMemoryBytes": _stats([i.get("peak_memory_bytes") for i in done]),
            "cpuSeconds": _stats([i.get("cpu_seconds") for i in done]),
            # both engines succeeded but read different bytes (or did not report them): a defect
            "notComparableWhileDone": sum(1 for i in done if i.get("verdict") == "NOT_COMPARABLE"),
            "verdicts": {v: sum(1 for i in items if i.get("verdict") == v) for v in sorted({i.get("verdict") for i in items if i.get("verdict")})},
            "firstAt": min(i["at"] for i in items), "lastAt": max(i["at"] for i in items),
        })
    return sorted(out, key=lambda g: (g["demoSha256"] or "", g["engine"] or "", g["environmentId"] or "",
                                      g["configKey"], g["lastAt"]))


def compare(rows: list[dict], base: str, head: str) -> dict:
    """Version `head` against version `base`, per (demo, engine, environment). Never pools
    different environments. A verdict other than EQUIVALENT/NOT_COMPARABLE in head, or a lower
    success rate, is listed as a regression."""
    summary = summarize(rows)
    index = {(g["demoSha256"], g["engine"], g["environmentId"], g["engineVersion"], g["configKey"]): g
             for g in summary}
    pairs, regressions = [], []
    for (demo, engine, env_id, version, cfg), g in index.items():
        if version != head:
            continue
        b = index.get((demo, engine, env_id, base, cfg))
        if not b:
            continue
        def delta(field: str) -> dict | None:
            hb, bb = (g.get(field) or {}).get("median"), (b.get(field) or {}).get("median")
            if hb is None or bb is None or not bb:
                return None
            return {"base": bb, "head": hb, "change": hb - bb, "ratio": round(hb / bb, 4)}
        rate = lambda x: (x["done"] / x["runs"]) if x["runs"] else None  # noqa: E731
        pair = {"demoSha256": demo, "engine": engine, "environmentId": env_id, "configKey": cfg,
                "wallMs": delta("wallMs"), "peakMemoryBytes": delta("peakMemoryBytes"),
                "cpuSeconds": delta("cpuSeconds"),
                "successRate": {"base": rate(b), "head": rate(g)},
                "verdicts": {"base": b["verdicts"], "head": g["verdicts"]}}
        reasons = []
        bad = {v: n for v, n in g["verdicts"].items() if v in ("DIFFERENT", "FAILED", "INCOMPLETE")}
        if bad:
            reasons.append(f"verdicts {bad}")
        if g.get("notComparableWhileDone"):
            reasons.append(f"NOT_COMPARABLE with a successful run x{g['notComparableWhileDone']} (different or unreported demo bytes)")
        if (rate(g) or 0) < (rate(b) or 0):
            reasons.append("lower success rate")
        if pair["wallMs"] and pair["wallMs"]["ratio"] > 1.10:
            reasons.append(f"median time +{round((pair['wallMs']['ratio'] - 1) * 100)}%")
        if pair["peakMemoryBytes"] and pair["peakMemoryBytes"]["ratio"] > 1.10:
            reasons.append(f"median peak memory +{round((pair['peakMemoryBytes']['ratio'] - 1) * 100)}%")
        pair["regressions"] = reasons
        if reasons:
            regressions.append({k: pair[k] for k in ("demoSha256", "engine", "environmentId", "configKey")}
                               | {"reasons": reasons})
        pairs.append(pair)
    return {"base": base, "head": head, "pairs": pairs, "regressions": regressions,
            "note": "Medians per demo/engine/environment/configuration; environments and "
                    "configurations are never pooled. "
                    "Single runs are reported as n=1 and are not evidence of a trend."}


def versions(rows: list[dict]) -> list[dict]:
    seen: dict[tuple, dict] = {}
    for r in sorted(rows, key=lambda r: r["at"]):
        key = (r.get("engine"), r.get("engine_version"))
        item = seen.setdefault(key, {"engine": key[0], "engineVersion": key[1], "firstAt": r["at"], "runs": 0,
                                     "labCommits": set(), "wasmSha256": r.get("wasm_sha256")})
        item["runs"] += 1
        item["labCommits"].add(r.get("lab_commit") or "?")
        item["lastAt"] = r["at"]
    return [{**v, "labCommits": sorted(v["labCommits"])} for v in seen.values()]


def row_for(run: dict, engine: str, *, lab_commit: str, environment: dict, config: dict,
            engine_version: str | None, wasm_sha256: str | None, memory: dict | None) -> dict[str, Any]:
    e = run["engineRuns"].get(engine) or {}
    return {
        "at": e.get("finished_at") or run.get("updated_at"), "run_id": run["id"], "engine": engine,
        "demo_sha256": run.get("demo_sha256"), "demo_bytes": run.get("demo_bytes"),
        "engine_version": engine_version, "lab_commit": lab_commit, "wasm_sha256": wasm_sha256,
        "environment_id": environment_id(environment), "environment": environment, "config": config,
        "state": e.get("state"), "error_type": e.get("error_type"), "wall_ms": e.get("wall_ms"),
        "peak_memory_bytes": e.get("peak_memory_bytes"), "memory": memory, "cpu_seconds": e.get("cpu_seconds"),
    }
