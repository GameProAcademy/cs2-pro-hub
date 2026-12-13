"""Continuous benchmarks: grouping per environment and version, version comparison."""
import benchmarks as bm


def row(version, env, wall, mem, verdict="EQUIVALENT", state="done", engine="B", demo="d" * 64, at=1.0):
    return {"at": at, "run_id": f"{version}-{wall}", "engine": engine, "demo_sha256": demo, "demo_bytes": 10,
            "map": "de_test", "engine_version": version, "lab_commit": "c", "environment_id": bm.environment_id(env),
            "environment": env, "state": state, "wall_ms": wall, "peak_memory_bytes": mem, "cpu_seconds": None,
            "verdict": verdict}


CHROME = {"kind": "browser", "browser": "Google Chrome", "browserVersion": "158", "os": "Windows", "cores": 20}
EDGE = {"kind": "browser", "browser": "Microsoft Edge", "browserVersion": "159", "os": "Windows", "cores": 20}


def test_environments_are_never_pooled():
    groups = bm.summarize([row("v1", CHROME, 100, 10), row("v1", EDGE, 200, 20)])
    assert len(groups) == 2
    assert {g["wallMs"]["median"] for g in groups} == {100, 200}


def test_min_median_max():
    g = bm.summarize([row("v1", CHROME, w, 1) for w in (100, 300, 200)])[0]
    assert g["wallMs"] == {"n": 3, "min": 100, "median": 200, "max": 300}


def test_compare_reports_regressions_per_environment():
    rows = [row("v1", CHROME, 100, 10), row("v1", CHROME, 110, 10),
            row("v2", CHROME, 150, 10), row("v2", CHROME, 160, 10, verdict="DIFFERENT"),
            row("v1", EDGE, 100, 10), row("v2", EDGE, 100, 9)]
    r = bm.compare(rows, "v1", "v2")
    by_env = {p["environmentId"]: p for p in r["pairs"]}
    chrome = by_env[bm.environment_id(CHROME)]
    assert any("median time" in x for x in chrome["regressions"])
    assert any("DIFFERENT" in x for x in chrome["regressions"])
    assert by_env[bm.environment_id(EDGE)]["regressions"] == []
    assert len(r["regressions"]) == 1


def test_failures_lower_success_rate():
    rows = [row("v1", CHROME, 100, 10), row("v2", CHROME, 100, 10), row("v2", CHROME, None, None, state="error")]
    r = bm.compare(rows, "v1", "v2")
    assert "lower success rate" in r["pairs"][0]["regressions"]
