"""Lab API: access token, official 128 MiB limit, demo validation, engine B flow, comparison.

Engine A is not run here (test_engine_a_integration.py does); the worker thread is started
by the app, so these tests only use engine B and the upload-validation paths.
"""
import gzip
import importlib
import json
import os
import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

TOKEN = "test-token-123"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("LAB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LAB_ACCESS_TOKEN", TOKEN)
    monkeypatch.setenv("LAB_SELFTEST", "0")
    monkeypatch.setenv("LAB_CHAIN_PATH", str(tmp_path / "no-chain.mjs"))
    for name in ("app", "store", "worker", "comparator", "isolation", "acceptance", "selftest"):
        sys.modules.pop(name, None)
    app = importlib.import_module("app")
    with TestClient(app.app) as c:
        c.headers.update({"X-Lab-Token": TOKEN})
        yield c, app


def test_token_is_required_everywhere_but_health(client):
    c, _ = client
    anon = TestClient(c.app)
    assert anon.get("/api/health").status_code == 200
    for path in ("/api/status", "/api/runs", "/api/version", "/api/isolation?network=false"):
        assert anon.get(path).status_code == 401
        assert anon.get(path, headers={"X-Lab-Token": "wrong"}).status_code == 401
    assert c.get("/api/status").status_code == 200


def test_app_refuses_to_start_without_token(tmp_path, monkeypatch):
    monkeypatch.setenv("LAB_DATA_DIR", str(tmp_path))
    monkeypatch.delenv("LAB_ACCESS_TOKEN", raising=False)
    monkeypatch.delenv("LAB_DEV", raising=False)
    for name in ("app",):
        sys.modules.pop(name, None)
    with pytest.raises(SystemExit):
        importlib.import_module("app")


def test_official_limit_is_kept(client):
    c, app = client
    assert app.config["max_demo_bytes"] == 128 * 1024 * 1024
    r = c.post("/api/runs", json={"engines": ["A"], "size": 128 * 1024 * 1024 + 1})
    assert r.status_code == 413


def test_upload_rejects_non_demo_and_size_mismatch(client):
    c, _ = client
    run = c.post("/api/runs", json={"engines": ["A"], "size": 16}).json()["id"]
    assert c.put(f"/api/runs/{run}/demo", content=b"NOTADEMO" + b"\0" * 8).status_code == 422
    detail = c.get(f"/api/runs/{run}").json()["run"]
    assert detail["engineRuns"]["A"]["state"] == "error"
    run2 = c.post("/api/runs", json={"engines": ["A"], "size": 16}).json()["id"]
    assert c.put(f"/api/runs/{run2}/demo", content=b"PBDEMS2\0" + b"\0" * 20).status_code == 413


def _runner_doc():
    return {"schema": "s", "ok": True, "hot": {"parser": {"revision": "browser-official:x"}, "players": [],
                                               "rounds": [], "combat_events": [], "utility_events": []}}


def test_engine_b_only_flow_and_history(client):
    c, _ = client
    run = c.post("/api/runs", json={"engines": ["B"], "size": 1000}).json()["id"]
    assert c.post(f"/api/runs/{run}/engine-b/start").status_code == 200
    body = gzip.compress(json.dumps(_runner_doc()).encode())
    assert c.put(f"/api/runs/{run}/engine-b/result", content=body).status_code == 200
    assert c.put(f"/api/runs/{run}/engine-b/result", content=b"not gzip").status_code == 422
    c.put(f"/api/runs/{run}/engine-b/result", content=body)
    r = c.post(f"/api/runs/{run}/engine-b/finish", json={"state": "done", "wallMs": 1234, "peakMemoryBytes": 99})
    assert r.status_code == 200
    detail = c.get(f"/api/runs/{run}").json()["run"]
    assert detail["state"] == "done" and detail["engineRuns"]["B"]["wall_ms"] == 1234
    assert "navegador" in detail["engineRuns"]["B"]["resource_scope"]
    assert c.get("/api/runs").json()["runs"][0]["id"] == run
    assert c.delete(f"/api/runs/{run}").status_code == 200
    assert c.get(f"/api/runs/{run}").status_code == 404


def test_both_engines_compare_when_a_failed_upload(client):
    c, app = client
    run = c.post("/api/runs", json={"engines": ["A", "B"], "size": 1000}).json()["id"]
    c.post(f"/api/runs/{run}/engine-b/start")
    c.put(f"/api/runs/{run}/engine-b/result", content=gzip.compress(json.dumps(_runner_doc()).encode()))
    c.post(f"/api/runs/{run}/engine-b/finish", json={"state": "done"})
    assert c.post(f"/api/runs/{run}/engine-a/upload-failed").status_code == 200
    for _ in range(50):
        detail = c.get(f"/api/runs/{run}").json()
        if detail["report"]:
            break
        time.sleep(0.2)
    assert detail["report"]["verdict"] == "INCOMPLETE"  # engine A produced no result: never "equivalent"
    assert c.get(f"/api/runs/{run}/report.md").status_code == 200


def test_cancel_marks_pending_engines(client):
    c, _ = client
    run = c.post("/api/runs", json={"engines": ["A", "B"], "size": 1000}).json()["id"]
    assert c.post(f"/api/runs/{run}/cancel").status_code == 200
    detail = c.get(f"/api/runs/{run}").json()["run"]
    assert detail["state"] == "cancelled"
    assert {detail["engineRuns"][e]["state"] for e in "AB"} == {"cancelled"}


def test_invalid_run_ids_are_404(client):
    c, _ = client
    assert c.get("/api/runs/../../etc").status_code in (404, 405)
    assert c.get("/api/runs/zzzz").status_code == 404


def test_acceptance_routes_are_closed_by_default(client):
    c, _ = client
    anon = TestClient(c.app)
    assert anon.get("/api/acceptance/status").status_code == 404
    assert anon.post("/api/acceptance/start", json={}).status_code == 404


def test_acceptance_key_grants_only_its_own_run(client, monkeypatch):
    c, app = client
    import acceptance

    monkeypatch.setenv("LAB_ACCEPTANCE_UNTIL", str(int(time.time()) + 600))

    def fake_download(target, variant):
        data = b"PBDEMS2\0" + bytes(64)
        target.write_bytes(data)
        import hashlib
        return hashlib.sha256(data).hexdigest(), len(data)

    monkeypatch.setattr(acceptance, "download_demo", fake_download)
    anon = TestClient(c.app)
    started = anon.post("/api/acceptance/start", json={"variant": "truncated50", "source": "server"}).json()
    run_id, key = started["id"], started["key"]
    assert anon.post("/api/acceptance/start", json={}).status_code == 409  # one in flight
    hdr = {"X-Lab-Acceptance-Key": key}
    assert anon.get(f"/api/runs/{run_id}", headers=hdr).status_code == 200
    assert anon.post(f"/api/runs/{run_id}/engine-b/start", headers=hdr).status_code == 200
    # the key opens nothing else: other routes, other runs, wrong key
    assert anon.delete(f"/api/runs/{run_id}", headers=hdr).status_code == 401
    assert anon.post(f"/api/runs/{run_id}/cancel", headers=hdr).status_code == 401
    assert anon.get("/api/runs", headers=hdr).status_code == 401
    other = c.post("/api/runs", json={"engines": ["B"], "size": 10}).json()["id"]
    assert anon.get(f"/api/runs/{other}", headers=hdr).status_code == 401
    assert anon.get(f"/api/runs/{run_id}", headers={"X-Lab-Acceptance-Key": "wrong"}).status_code == 401
    # closing the window revokes the key
    monkeypatch.setenv("LAB_ACCEPTANCE_UNTIL", str(int(time.time()) - 1))
    assert anon.get(f"/api/runs/{run_id}", headers=hdr).status_code == 401


def test_build_identity_never_none(tmp_path, monkeypatch):
    lab = Path(__file__).resolve().parents[1]
    info = lab / "BUILD_INFO.json"
    info.write_text('{"commit": null}')
    try:
        monkeypatch.setenv("LAB_DATA_DIR", str(tmp_path))
        monkeypatch.setenv("LAB_ACCESS_TOKEN", TOKEN)
        monkeypatch.setenv("LAB_SELFTEST", "0")
        sys.modules.pop("app", None)
        app = importlib.import_module("app")
        assert isinstance(app.config["build"]["commit"], str)
        with TestClient(app.app) as c:
            assert c.get("/api/health").status_code == 200
    finally:
        info.unlink()


def test_engine_b_demo_failure_is_compared_as_official_class(client):
    c, app = client
    run = c.post("/api/runs", json={"engines": ["A", "B"], "size": 1000}).json()["id"]
    c.post(f"/api/runs/{run}/engine-b/start")
    c.post(f"/api/runs/{run}/engine-b/finish", json={"state": "error", "errorType": "CLIENT_DEMO_CORRUPTED"})
    (app.store.run_dir(run) / "result_A.json").write_text(json.dumps({"ok": False, "error_type": "CorruptedDemoError"}))
    app.store.set_engine(run, "A", state="error", error_type="CorruptedDemoError")
    app.worker.maybe_compare(run)
    for _ in range(50):
        detail = c.get(f"/api/runs/{run}").json()
        if detail["report"]:
            break
        time.sleep(0.2)
    assert detail["report"]["verdict"] == "NOT_COMPARABLE"
    assert detail["report"]["sameFailure"] is True


def test_acceptance_browser_upload_accepts_only_the_pinned_demo(client, monkeypatch):
    c, app = client
    import hashlib

    import acceptance

    good = b"PBDEMS2\0" + bytes(56)
    monkeypatch.setenv("LAB_ACCEPTANCE_UNTIL", str(int(time.time()) + 600))
    monkeypatch.setattr(acceptance, "expected", lambda variant: (hashlib.sha256(good).hexdigest(), len(good)))
    anon = TestClient(c.app)
    status = anon.get("/api/acceptance/status").json()
    assert status["limits"]["maxDemoBytes"] == 128 * 1024 * 1024
    assert status["limits"]["serverAdmissionOf128MiBPlus1"].startswith("413")
    assert 0 < status["secondsLeft"] <= 600
    # a different file of the same size is refused and deleted
    s1 = anon.post("/api/acceptance/start", json={"variant": "full"}).json()
    bad = b"PBDEMS2\0" + bytes(55) + b"\1"
    r = anon.put(f"/api/runs/{s1['id']}/demo", content=bad, headers={"X-Lab-Acceptance-Key": s1["key"]})
    assert r.status_code == 422 and r.json()["detail"] == "ACCEPTANCE_DEMO_MISMATCH"
    assert not (app.store.run_dir(s1["id"]) / "demo.dem").exists()
    assert not (app.store.run_dir(s1["id"]) / "demo.dem.part").exists()
    anon.post(f"/api/runs/{s1['id']}/engine-b/finish", json={"state": "cancelled"},
              headers={"X-Lab-Acceptance-Key": s1["key"]})
    for _ in range(50):
        if anon.get(f"/api/runs/{s1['id']}", headers={"X-Lab-Acceptance-Key": s1["key"]}).json()["run"]["state"] in ("done", "error", "cancelled"):
            break
        time.sleep(0.2)
    # the pinned bytes are accepted
    s2 = anon.post("/api/acceptance/start", json={"variant": "full"}).json()
    r = anon.put(f"/api/runs/{s2['id']}/demo", content=good, headers={"X-Lab-Acceptance-Key": s2["key"]})
    assert r.status_code == 200 and r.json()["sha256"] == hashlib.sha256(good).hexdigest()
    # a larger body than the pinned size is cut off before it is stored
    s_key = {"X-Lab-Acceptance-Key": s2["key"]}
    assert anon.put(f"/api/runs/{s2['id']}/demo", content=good + b"x", headers=s_key).status_code == 409


def test_engine_b_only_run_takes_the_demo_hash_from_engine_b_and_records_a_benchmark(client):
    c, app = client
    run = c.post("/api/runs", json={"engines": ["B"], "size": 1000}).json()["id"]
    c.post(f"/api/runs/{run}/engine-b/start")
    doc = _runner_doc()
    doc["hot"]["demo"] = {"sha256": "ab" * 32}
    doc["hot"]["parser"] = {"revision": "browser-official:test"}
    c.put(f"/api/runs/{run}/engine-b/result", content=gzip.compress(json.dumps(doc).encode()))
    c.post(f"/api/runs/{run}/engine-b/finish", json={
        "state": "done", "wallMs": 5000, "peakMemoryBytes": 123, "identity": {"revision": "browser-official:test"},
        "browser": {"brand": "Google Chrome", "version": "158.0", "platform": "Windows", "hardwareConcurrency": 20},
        "instancePolicy": "bounded", "pyGcAfterCall": False, "pyodideHeapBytes": 100,
        "memory": {"maxWasmInstanceBytes": 23}})
    assert c.get(f"/api/runs/{run}").json()["run"]["demo_sha256"] == "ab" * 32
    rows = c.get("/api/benchmarks").json()["rows"]
    assert rows[0]["engine"] == "B" and rows[0]["engine_version"] == "browser-official:test"
    assert rows[0]["environment"]["browser"] == "Google Chrome"
    assert rows[0]["memory"]["maxWasmInstanceBytes"] == 23 and rows[0]["memory"]["pyodideHeapBytes"] == 100
    summary = c.get("/api/benchmarks/summary").json()
    assert summary["groups"][0]["wallMs"]["median"] == 5000
    assert c.get("/api/benchmarks/compare?base=x&head=y").json()["pairs"] == []
    # a failed B-only run of the same build: same version (inferred) and same demo group
    run2 = c.post("/api/runs", json={"engines": ["B"], "size": 1000}).json()["id"]
    c.post(f"/api/runs/{run2}/engine-b/start")
    c.post(f"/api/runs/{run2}/engine-b/finish", json={
        "state": "error", "errorType": "CLIENT_TIMEOUT", "demoSha256": "ab" * 32,
        "browser": {"brand": "Google Chrome", "version": "158.0", "platform": "Windows", "hardwareConcurrency": 20},
        "instancePolicy": "bounded", "pyGcAfterCall": False})
    failed = [r for r in c.get("/api/benchmarks").json()["rows"] if r["run_id"] == run2][0]
    assert failed["engine_version"] == "browser-official:test" and failed["demo_sha256"] == "ab" * 32
    assert failed["memory"]["engineVersionSource"].startswith("inferida")
    group = c.get("/api/benchmarks/summary").json()["groups"]
    assert len(group) == 1 and group[0]["runs"] == 2 and group[0]["errors"] == 1


def test_interrupted_engine_a_job_is_requeued_once(tmp_path, monkeypatch):
    monkeypatch.setenv("LAB_DATA_DIR", str(tmp_path))
    import store as store_mod

    s = store_mod.Store(tmp_path)
    run = s.create_run(["A"])
    (s.run_dir(run) / "demo.dem").write_bytes(b"PBDEMS2\0")
    s.set_engine(run, "A", state="running")
    s2 = store_mod.Store(tmp_path)  # a restart
    assert s2.recovered == [run]
    assert s2.get_run(run)["engineRuns"]["A"]["state"] == "queued"
    # the worker rewrites meta while it samples memory (this erased the counter before)
    s2.set_engine(run, "A", state="running", meta={"sampledPeakRssBytes": 1, "currentRssBytes": 1})
    queued = s2.create_run(["A"])
    s2.set_engine(queued, "A", state="queued", queued_at=1.0)
    s3 = store_mod.Store(tmp_path)  # a second restart: not requeued again
    # a job that was only queued was never interrupted: untouched, recovery not spent
    assert s3.get_run(queued)["engineRuns"]["A"]["state"] == "queued" and queued not in s3.recovered
    assert s3.recovered == []
    a = s3.get_run(run)["engineRuns"]["A"]
    assert a["state"] == "error" and a["error_type"] == "LabRestarted"


def test_diagnostics_are_recorded_with_their_environment_and_validated(client):
    c, _ = client
    body = {"label": "chrome-foreground", "browser": {"brand": "Google Chrome", "version": "158.0",
                                                     "platform": "Windows", "hardwareConcurrency": 20},
            "results": {"schema": "cs2pro.parser-lab-diagnostics/1",
                        "results": {"workerJs": {"median": 3100.0, "samples": [3100.0], "unit": "ms"}}}}
    r = c.post("/api/diagnostics", json=body)
    assert r.status_code == 200 and len(r.json()["environmentId"]) == 12
    rows = c.get("/api/diagnostics").json()["rows"]
    assert rows[0]["label"] == "chrome-foreground" and rows[0]["results"]["results"]["workerJs"]["median"] == 3100.0
    assert c.post("/api/diagnostics", json={"results": "x"}).status_code == 400
    assert c.post("/api/diagnostics", json={"results": {"x": "y" * 70000}}).status_code == 400
    bad = {"results": {"results": {"workerJs": {"median": "fast", "samples": [], "unit": "ms"}}}}
    assert c.post("/api/diagnostics", json=bad).status_code == 400
    assert c.post("/api/diagnostics", content=b"not json", headers={"Content-Type": "application/json"}).status_code == 400


def test_fingerprint_of_a_stored_engine_result_has_digests_only(client):
    c, _ = client
    run = c.post("/api/runs", json={"engines": ["B"], "size": 1000}).json()["id"]
    c.post(f"/api/runs/{run}/engine-b/start")
    assert c.get(f"/api/runs/{run}/fingerprint/B").status_code == 404
    doc = _runner_doc()
    c.put(f"/api/runs/{run}/engine-b/result", content=gzip.compress(json.dumps(doc).encode()))
    fp = c.get(f"/api/runs/{run}/fingerprint/B").json()["fingerprint"]
    assert fp["ok"] is True and set(fp) >= {"hotSections", "rawAndParse", "counts"}
    assert c.get(f"/api/runs/{run}/fingerprint/C").status_code == 404


def test_abandoned_engine_b_run_fails_and_never_stays_stuck(client):
    c, app = client
    run = c.post("/api/runs", json={"engines": ["B"], "size": 1000}).json()["id"]
    c.post(f"/api/runs/{run}/engine-b/start", json={"browser": {"brand": "Google Chrome", "version": "158.0"}})
    worker = app.worker
    # a recent heartbeat keeps it alive
    assert worker.expire_abandoned_b(now=time.time() + 60) == []
    c.post(f"/api/runs/{run}/engine-b/stage", json={"stage": "RUN"})
    # no heartbeat for longer than the limit: failed as CLIENT_ABANDONED, never done
    assert worker.expire_abandoned_b(now=time.time() + 3600) == [run]
    detail = c.get(f"/api/runs/{run}").json()["run"]
    assert detail["engineRuns"]["B"]["state"] == "error"
    assert detail["engineRuns"]["B"]["error_type"] == "CLIENT_ABANDONED"
    assert detail["state"] == "error"
    assert worker.expire_abandoned_b(now=time.time() + 7200) == []
    # the failure counts in the benchmarks of its browser environment
    rows = [r for r in c.get("/api/benchmarks").json()["rows"] if r["run_id"] == run]
    assert rows and rows[0]["error_type"] == "CLIENT_ABANDONED" and rows[0]["environment"]["browser"] == "Google Chrome"
    # a page that wakes up later can never turn the abandoned run into a success
    assert c.put(f"/api/runs/{run}/engine-b/result", content=gzip.compress(b"{}")).status_code == 409
    assert c.post(f"/api/runs/{run}/engine-b/finish", json={"state": "done"}).json()["ignored"] == "ENGINE_B_ALREADY_FINAL"
    assert c.get(f"/api/runs/{run}").json()["run"]["engineRuns"]["B"]["state"] == "error"


def test_lab4_experiment_flags_form_their_own_benchmark_group(client):
    """Lab 4.0: runs with the accelerated copies / prefetch are never pooled with the baseline,
    and only literal true / known values count (a string "true" is not a flag)."""
    c, _ = client
    doc = _runner_doc()
    doc["hot"]["demo"] = {"sha256": "cd" * 32}
    browser = {"brand": "Google Chrome", "version": "158.0", "platform": "Windows", "hardwareConcurrency": 20}
    for flags in ({}, {"labAccel": True, "labPrefetch": True, "labPrefetchWorkers": 2, "labProfile": "normal",
                       "labAccelSha256": "0123456789abcdef"},
                  {"labAccel": True, "labPrefetch": True, "labPrefetchWorkers": 2, "labProfile": "normal",
                       "labAccelSha256": "fedcba9876543210"},
                  {"labAccel": "true", "labPrefetchWorkers": 99, "labProfile": "x", "labAccelSha256": "../x"}):
        run = c.post("/api/runs", json={"engines": ["B"], "size": 1000}).json()["id"]
        c.post(f"/api/runs/{run}/engine-b/start")
        c.put(f"/api/runs/{run}/engine-b/result", content=gzip.compress(json.dumps(doc).encode()))
        c.post(f"/api/runs/{run}/engine-b/finish", json={
            "state": "done", "wallMs": 1000, "identity": {"revision": "browser-official:test"},
            "browser": browser, "instancePolicy": "bounded", "pyGcAfterCall": False, **flags})
    keys = sorted(g["configKey"] for g in c.get("/api/benchmarks/summary").json()["groups"])
    lab = "instancePolicy=bounded,labAccel=True,labAccelSha256={},labPrefetch=True,labPrefetchWorkers=2,labProfile=normal"
    assert keys == ["instancePolicy=bounded", lab.format("0123456789abcdef"), lab.format("fedcba9876543210")]
