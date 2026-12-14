"""Server Parser Lab 1.1 — SIMULATED bridge + queue + storage for the REAL worker loop (lab only).

This is a simulation of the platform side, NOT the production bridge, PGMQ or Supabase. It lets
the unmodified worker code (`uvicorn app:app` -> worker.durable_consumer_loop -> parser child ->
RawArtifactWriter -> complete) run end to end, so engine A and engine B can be compared through
the real worker, and crash/redelivery/failure paths can be exercised. Semantics modelled on the
migrations/bridge code (supabase/migrations/20261011120000_demo_parse_recovery_protocol.sql,
src/lib/pipeline/durableBridge.server.ts), simplified:

  claim      first message whose visibility time has passed; leases it for `visibility` seconds
  heartbeat  extends the lease of the current dispatch; `cancel_at_persist` answers cancelled
  reconcile  a redelivered dispatch whose execution already exists: the dispatch is abandoned and
             a NEW dispatch (attempt + 1) is queued (what recover/reconcile do in SQL)
  raw-*      artifact init, chunk prepare -> HTTPS PUT upload (bodies kept on disk) -> verify
             (stored SHA-256 must match the declared one) -> finalize (manifest kept)
  complete   accepted only for the current lease; the job becomes processed, the message is deleted
  fail       the job becomes failed with the worker's error code (no retry in this simulation)
  /api/public/h3e91-execution-event   INTENT -> INSERTED once per execution id, then IDEMPOTENT_REPLAY

Every request is appended to EVENTS_JSONL (no demo content). GET /_state returns the state.
Usage: python mock_bridge.py PORT CERT KEY JOBS_JSON STORE_DIR EVENTS_JSONL VISIBILITY_S SECRET
JOBS_JSON: [{"job_id","upload_id","user_id","demo","sha256","size","cancel_at_persist"?}]
"""
import hashlib, json, os, ssl, sys, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

port, cert, key, jobs_file, store, events_file, visibility, secret = sys.argv[1:9]
port, visibility = int(port), float(visibility)
os.makedirs(store, exist_ok=True)
LOCK = threading.Lock()
jobs = {j["job_id"]: {**j, "status": "queued", "dispatch": 0} for j in json.load(open(jobs_file))}
messages = []  # dicts: message_id, job_id, attempt, visible_at, leased
for j in jobs.values():
    messages.append({"message_id": len(messages) + 1, "job_id": j["job_id"], "attempt": 0, "visible_at": 0.0})
executions, artifacts, chunks = {}, {}, {}


def log(record):
    with open(events_file, "a") as f:
        f.write(json.dumps({"t": round(time.time(), 3), **record}) + "\n")


def current(job_id, message_id, attempt):
    return next((m for m in messages if m["job_id"] == job_id and m["message_id"] == message_id
                 and m["attempt"] == attempt), None)


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("content-length") or 0)
        return self.rfile.read(n) if n else b""

    def auth(self):
        if self.headers.get("authorization") != f"Bearer {secret}":
            self.send(401, {"error": "unauthorized"})
            return False
        return True

    def do_GET(self):
        if self.path == "/_state":
            with LOCK:
                return self.send(200, {"jobs": jobs, "messages": messages, "executions": executions,
                                       "artifacts": {k: {kk: vv for kk, vv in v.items() if kk != "manifest"} for k, v in artifacts.items()}})
        if self.path.startswith("/demo/"):
            job = jobs.get(self.path.split("/")[2])
            if not job:
                return self.send(404, {})
            size = os.path.getsize(job["demo"])
            self.send_response(200)
            self.send_header("content-length", str(size))
            self.end_headers()
            with open(job["demo"], "rb") as f:
                for block in iter(lambda: f.read(1 << 20), b""):
                    self.wfile.write(block)
            log({"op": "download", "job": job["job_id"], "bytes": size})
            return
        self.send(404, {})

    def do_PUT(self):
        parts = self.path.split("/")  # /upload/<artifact>/<section>/<index>
        data = self.body()
        key = "/".join(parts[2:5])
        path = os.path.join(store, key.replace("/", "__") + ".gz")
        with open(path, "wb") as f:
            f.write(data)
        with LOCK:
            chunks[key] = {"stored_sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)}
        log({"op": "put", "chunk": key, "bytes": len(data)})
        self.send(200, {})

    def do_POST(self):
        if not self.auth():
            return
        raw = self.body()
        body = json.loads(raw or b"{}")
        if self.path == "/api/public/h3e91-execution-event":
            with LOCK:
                ex = executions.setdefault(body["executionId"], {"events": []})
                duplicate = body["eventType"] in ex["events"]
                ex["events"].append(body["eventType"])
                ex.update(job=body.get("jobId"), revision=body.get("parserRevision") or ex.get("revision"))
            status = "IDEMPOTENT_REPLAY" if duplicate else "INSERTED"  # what the real bridge answers
            log({"op": "h3e91", "event": body["eventType"], "execution": body["executionId"][:8], "status": status,
                 "outcome": body.get("outcomeCode")})
            return self.send(200, {"status": status})
        action = self.path.split("/")[-1]
        job_id = body.get("jobId")
        with LOCK:
            if action == "claim":
                now = time.time()
                for m in messages:
                    if m["visible_at"] <= now and jobs[m["job_id"]]["status"] in ("queued", "processing"):
                        m["visible_at"] = now + visibility
                        j = jobs[m["job_id"]]
                        j["status"] = "processing"
                        log({"op": "claim", "job": j["job_id"], "message": m["message_id"], "attempt": m["attempt"]})
                        return self.send(200, {"status": "claimed", "job_id": j["job_id"], "message_id": m["message_id"],
                                               "attempt": m["attempt"], "attempt_number": 1, "upload_id": j["upload_id"],
                                               "user_id": j["user_id"], "demo_url": f"https://localhost:{port}/demo/{j['job_id']}",
                                               "demo_sha256": j["sha256"], "file_size": j["size"]})
                return self.send(200, {"status": "empty"})
            m = current(job_id, body.get("messageId"), body.get("attempt"))
            if action == "heartbeat":
                accepted = m is not None
                if accepted:
                    m["visible_at"] = time.time() + visibility
                cancelled = bool(jobs.get(job_id, {}).get("cancel_at_persist")) and body.get("stage") == "persisting"
                log({"op": "heartbeat", "job": job_id, "attempt": body.get("attempt"), "stage": body.get("stage"),
                     "accepted": accepted, "cancelled": cancelled})
                return self.send(200, {"accepted": accepted, "cancelled": cancelled})
            if action == "reconcile":
                if m is not None:
                    messages.remove(m)
                    nxt = {"message_id": max(x["message_id"] for x in messages + [m]) + 1, "job_id": job_id,
                           "attempt": m["attempt"] + 1, "visible_at": 0.0}
                    messages.append(nxt)
                    jobs[job_id]["dispatch"] = nxt["attempt"]
                log({"op": "reconcile", "job": job_id, "abandoned_attempt": body.get("attempt"), "redispatched": m is not None})
                return self.send(200, {"lifecycle": "STARTED_WITHOUT_TERMINAL", "status": "redispatched" if m else "stale"})
            if action == "raw-artifact-init":
                art = f"art-{job_id[:8]}-{body.get('attempt')}"
                artifacts.setdefault(art, {"job": job_id, "attempt": body.get("attempt"), "status": "initialized"})
                log({"op": "raw_init", "job": job_id, "artifact": art})
                return self.send(200, {"id": art, "status": "initialized", "created_at": None})
            if action == "raw-chunk-prepare":
                key = f"{body['artifactId']}/{body['section']}/{body['chunkIndex']}"
                artifacts[body["artifactId"]].setdefault("declared", {})[key] = body["sha256"]
                return self.send(200, {"uploadUrl": f"https://localhost:{port}/upload/{key}", "path": key, "alreadyVerified": False})
            if action == "raw-chunk-verify":
                key = f"{body['artifactId']}/{body['section']}/{body['chunkIndex']}"
                ok = chunks.get(key, {}).get("stored_sha256") == artifacts[body["artifactId"]]["declared"].get(key)
                return self.send(200 if ok else 409, {"verified": ok})
            if action == "raw-artifact-finalize":
                art = artifacts[body["artifactId"]]
                art.update(status="ready", root=body["rootDigest"], manifest=body["manifest"],
                           manifest_sha256=hashlib.sha256(json.dumps(body["manifest"], sort_keys=True).encode()).hexdigest())
                log({"op": "raw_finalize", "artifact": body["artifactId"], "root": body["rootDigest"][:16],
                     "chunks": len(art.get("declared", {}))})
                return self.send(200, {"id": body["artifactId"], "manifest_storage_path": f"{body['artifactId']}/manifest.json",
                                       "root_digest": body["rootDigest"], "status": "ready", "raw_status": "ready",
                                       "audit_status": "approved", "total_chunks": len(art.get("declared", {})),
                                       "total_rows": 0, "total_bytes": sum(chunks[k]["bytes"] for k in art.get("declared", {}))})
            if action == "complete":
                if m is None:
                    log({"op": "complete", "job": job_id, "attempt": body.get("attempt"), "accepted": False})
                    return self.send(200, {"status": "stale"})
                hot = body.get("hot")
                jobs[job_id].update(status="processed", completed_attempt=body.get("attempt"),
                                    hot_sha256=hashlib.sha256(json.dumps(hot, sort_keys=True).encode()).hexdigest(),
                                    raw_root=body["raw"]["root_digest"], completions=jobs[job_id].get("completions", 0) + 1)
                messages.remove(m)
                log({"op": "complete", "job": job_id, "attempt": body.get("attempt"), "accepted": True,
                     "hot_sha256": jobs[job_id]["hot_sha256"][:16], "raw_root": body["raw"]["root_digest"][:16]})
                return self.send(200, {"status": "processed"})
            if action == "fail":
                jobs[job_id].update(status="failed", error_code=body.get("errorCode"))
                if m is not None:
                    messages.remove(m)
                log({"op": "fail", "job": job_id, "attempt": body.get("attempt"), "error_code": body.get("errorCode")})
                return self.send(200, {"status": "failed"})
        self.send(404, {"error": "unknown action"})


server = ThreadingHTTPServer(("127.0.0.1", port), H)
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(cert, key)
server.socket = ctx.wrap_socket(server.socket, server_side=True)
print("mock bridge ready", flush=True)
server.serve_forever()
