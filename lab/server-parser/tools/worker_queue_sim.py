"""Server Parser Lab 1.1 — REAL worker loop (engine A and engine B) against the SIMULATED bridge.

For each engine and scenario: start tools/mock_bridge.py (fresh state), start the engine's own
worker exactly as production starts it (`python -m uvicorn app:app`, cwd = engine dir), wait for
every job to reach a terminal state, collect the simulated platform's state and event log, stop.

Scenarios
  happy   one valid public demo + one truncated copy (corrupt): valid -> processed, corrupt -> failed
  crash   one valid demo; the worker (process group, parser child included) is SIGKILLed a few
          seconds after EXECUTION_STARTED and restarted; the lease expires, the message is
          redelivered, the duplicate INTENT makes the worker reconcile, a new dispatch is queued
          and completes. Must end with exactly one accepted completion.
  cancel  one valid demo whose persisting heartbeat answers cancelled=true: no completion

The simulation is NOT the production bridge/PGMQ; it only exercises the worker's side.
Usage: python worker_queue_sim.py ENGINE_A ENGINE_B PUBLIC_DEMO WORKDIR OUT_JSON
"""
import hashlib, json, os, signal, ssl, subprocess, sys, time, urllib.request

engine_a, engine_b, demo, work, out = sys.argv[1:6]
here = os.path.dirname(os.path.abspath(__file__))
os.makedirs(work, exist_ok=True)
cert, key = os.path.join(work, "cert.pem"), os.path.join(work, "key.pem")
if not os.path.exists(cert):
    subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=localhost",
                    "-addext", "subjectAltName=DNS:localhost", "-keyout", key, "-out", cert], check=True, capture_output=True)
import certifi  # noqa: E402  (installed with httpx)
bundle = os.path.join(work, "bundle.pem")
with open(bundle, "w") as f:
    f.write(open(certifi.where()).read() + "\n" + open(cert).read())
ctx = ssl.create_default_context(cafile=bundle)
SECRET = "lab-sim-secret"
corrupt = os.path.join(work, "corrupt.dem")
if not os.path.exists(corrupt):
    data = open(demo, "rb").read()
    open(corrupt, "wb").write(data[: len(data) // 2])


def sha(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def job(job_id, path, **extra):
    return {"job_id": job_id, "upload_id": job_id[:-12] + "bbbbbbbbbbbb", "user_id": "00000000-0000-4000-8000-00000000000a",
            "demo": path, "sha256": sha(path), "size": os.path.getsize(path), **extra}


SCENARIOS = {
    "happy": [job("00000000-0000-4000-8000-000000000001", demo), job("00000000-0000-4000-8000-000000000002", corrupt)],
    "crash": [job("00000000-0000-4000-8000-000000000003", demo)],
    "cancel": [job("00000000-0000-4000-8000-000000000004", demo, cancel_at_persist=True)],
}


def state(port):
    with urllib.request.urlopen(f"https://localhost:{port}/_state", context=ctx, timeout=10) as r:
        return json.load(r)


def start_worker(engine, port, log_path):
    env = {**os.environ, "ENVIRONMENT": "development", "PARSER_TOKEN": "lab-sim-token",
           "PARSER_REVISION": "git:" + "1" * 40, "DEMO_PIPELINE_BRIDGE_URL": f"https://localhost:{port}/bridge",
           "DEMO_PIPELINE_BRIDGE_SECRET": SECRET, "DEMO_PIPELINE_WORKER_ID": "lab-sim-worker",
           "DEMO_QUEUE_POLL_SECONDS": "1", "DEMO_QUEUE_HEARTBEAT_SECONDS": "3", "SSL_CERT_FILE": bundle,
           "TMPDIR": os.path.join(work, "tmp")}
    os.makedirs(env["TMPDIR"], exist_ok=True)
    return subprocess.Popen([sys.executable, "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", str(port + 1000)],
                            cwd=engine, env=env, stdout=open(log_path, "a"), stderr=subprocess.STDOUT, start_new_session=True)


def events(path):
    return [json.loads(l) for l in open(path)] if os.path.exists(path) else []


results = {}
port = 18443
for scenario, jobs in SCENARIOS.items():
    for engine in (engine_a, engine_b):
        port += 1
        name = f"{scenario}-{os.path.basename(engine)}"
        base = os.path.join(work, name)
        os.makedirs(base, exist_ok=True)
        jobs_file, store, ev = os.path.join(base, "jobs.json"), os.path.join(base, "store"), os.path.join(base, "events.jsonl")
        json.dump(jobs, open(jobs_file, "w"))
        for p in (ev,):
            if os.path.exists(p):
                os.remove(p)
        visibility = "20" if scenario == "crash" else "120"
        bridge = subprocess.Popen([sys.executable, os.path.join(here, "mock_bridge.py"), str(port), cert, key, jobs_file,
                                   store, ev, visibility, SECRET], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        bridge.stdout.readline()
        worker = start_worker(engine, port, os.path.join(base, "worker.log"))
        started_at, killed, restarts = time.time(), False, 0
        while time.time() - started_at < 600:
            time.sleep(1)
            st = state(port)
            if scenario == "crash" and not killed:
                if any(e.get("op") == "h3e91" and e.get("event") == "EXECUTION_STARTED" for e in events(ev)):
                    time.sleep(6)
                    os.killpg(worker.pid, signal.SIGKILL)  # worker + parser child (process group)
                    worker.wait()
                    killed = True
                    time.sleep(1)
                    worker = start_worker(engine, port, os.path.join(base, "worker.log"))
                    restarts += 1
            terminal = all(j["status"] in ("processed", "failed") for j in st["jobs"].values())
            if scenario == "cancel" and any(e.get("op") == "heartbeat" and e.get("cancelled") for e in events(ev)):
                time.sleep(8)  # give the worker time to (not) complete
                terminal = True
            if terminal:
                break
        os.killpg(worker.pid, signal.SIGTERM)
        try:
            worker.wait(timeout=20)
        except subprocess.TimeoutExpired:
            os.killpg(worker.pid, signal.SIGKILL)
        final = state(port)
        bridge.terminate()
        stored = sorted((f, sha(os.path.join(store, f))) for f in os.listdir(store)) if os.path.isdir(store) else []
        evs = events(ev)
        results[name] = {
            "seconds": round(time.time() - started_at, 1), "killed": killed, "restarts": restarts,
            "jobs": {j: {k: v for k, v in d.items() if k in ("status", "error_code", "completed_attempt", "completions",
                                                               "hot_sha256", "raw_root")} for j, d in final["jobs"].items()},
            "accepted_completions": sum(1 for e in evs if e.get("op") == "complete" and e.get("accepted")),
            "rejected_completions": sum(1 for e in evs if e.get("op") == "complete" and not e.get("accepted")),
            "claims": sum(1 for e in evs if e.get("op") == "claim"),
            "reconciles": sum(1 for e in evs if e.get("op") == "reconcile"),
            "h3e91": [f"{e['event']}:{e['status']}{':' + e['outcome'] if e.get('outcome') else ''}" for e in evs if e.get("op") == "h3e91"],
            "stored_chunks": len(stored),
            "stored_chunks_sha256": hashlib.sha256("\n".join(f"{n.split('__', 1)[1]}:{s}" for n, s in stored).encode()).hexdigest(),
        }
        print(json.dumps({name: results[name]}), flush=True)

pairs = {}
for scenario in SCENARIOS:
    a, b = results[f"{scenario}-{os.path.basename(engine_a)}"], results[f"{scenario}-{os.path.basename(engine_b)}"]
    pairs[scenario] = {"jobs_equal": a["jobs"] == b["jobs"], "chunks_equal": a["stored_chunks"] > 0 and a["stored_chunks_sha256"] == b["stored_chunks_sha256"],
                       "completions": (a["accepted_completions"], b["accepted_completions"])}
json.dump({"results": results, "a_vs_b": pairs}, open(out, "w"), indent=1)
print(json.dumps({"a_vs_b": pairs}))
