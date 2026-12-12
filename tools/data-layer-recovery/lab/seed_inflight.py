#!/usr/bin/env python3
"""LAB ONLY: seed a disposable source database with synthetic, in-flight pipeline state.

Refuses any non-local database. Creates synthetic users, uploads, demo files on disk and jobs
through the OFFICIAL functions (enqueue_demo_job, claim_demo_parse_message), then simulates the
anomalies a disaster leaves behind (lab-only direct writes, clearly marked):

  J_PENDING        pending job with its queue message                 (normal)
  J_LIVE           processing job with a live lease                    (worker running)
  J_STALE          processing job whose lease and heartbeat are old    (worker died mid-parse)
  J_LOST_MESSAGE   pending job whose queue message was lost            (SIMULATED: message deleted)
  ORPHAN_MESSAGE   queue message for a job that does not exist         (SIMULATED: pgmq.send)
  J_MISSING_FILE   pending job whose demo file is not on disk          (SIMULATED: file removed)
  UNREFERENCED     a file on disk that no job references               (SIMULATED)

Writes a JSON map of the synthetic ids to --out (no personal data: everything is generated).
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
import uuid
from pathlib import Path

LOCAL = ("127.0.0.1", "localhost", "::1")


def sql(dsn_args: list[str], query: str) -> str:
    out = subprocess.run(["psql", "-X", "-Atq", "-v", "ON_ERROR_STOP=1", *dsn_args, "-c", query],
                         capture_output=True, text=True)
    if out.returncode != 0:
        raise SystemExit("seed failed: " + (out.stderr.strip().splitlines() or ["psql failed"])[-1][:300])
    return out.stdout.strip()


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--host", default=os.environ.get("PGHOST", "127.0.0.1"))
    p.add_argument("--port", default=os.environ.get("PGPORT", "54322"))
    p.add_argument("--user", default="postgres")
    p.add_argument("--db", default="postgres")
    p.add_argument("--objects-dir", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    if not (a.host in LOCAL or a.host.startswith("/")):
        raise SystemExit("LAB_SEED_REFUSES_NON_LOCAL_DATABASE")
    if a.out.exists():
        raise SystemExit("refusing to overwrite " + str(a.out))
    dsn = ["-h", a.host, "-p", str(a.port), "-U", a.user, "-d", a.db]
    q = lambda s: sql(dsn, s)  # noqa: E731
    a.objects_dir.mkdir(parents=True, exist_ok=True)
    q("insert into storage.buckets(id, name, public, file_size_limit) values ('demos','demos',false,2147483648) "
      "on conflict (id) do nothing")  # production bucket settings (audit 2026-12-12); not created by migrations

    def new_job(label: str) -> dict:
        user, upload = str(uuid.uuid4()), str(uuid.uuid4())
        data = hashlib.sha256(label.encode()).digest() * (512 + len(label) * 37)  # deterministic synthetic bytes
        sha = hashlib.sha256(data).hexdigest()
        path = f"{user}/{upload}.dem"
        target = a.objects_dir / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        q(f"insert into auth.users(id, email) values ('{user}', '{label.lower()}@lab.invalid')")
        q("insert into public.uploads(id, user_id, type, file_name, storage_path, file_size, demo_sha256) "
          f"values ('{upload}', '{user}', 'demo', 'synthetic.dem', '{path}', {len(data)}, '{sha}')")
        q("insert into storage.objects(bucket_id, name, owner, metadata) values "
          f"('demos', '{path}', '{user}', jsonb_build_object('size', {len(data)}, 'mimetype', 'application/octet-stream'))")
        job = json.loads(q(f"select public.enqueue_demo_job('{upload}', '{user}')"))["job_id"]
        return {"user": user, "upload": upload, "job": job, "path": path, "bytes": len(data), "sha256": sha}

    # Reproduce PRODUCTION's PGMQ extension membership (read-only audit 2026-12-12): the queue and
    # archive tables are ordinary tables, while pgmq.meta and the identity sequence of the queue
    # table are extension members. pgmq versions differ here, and membership decides what a
    # logical dump carries, so the lab copies production's layout, not the local stack's default.
    member = "exists (select 1 from pg_depend d where d.objid = '{}'::regclass and d.deptype = 'e')"
    before = json.loads(q("select json_build_object('q', " + member.format("pgmq.q_demo_parse") + ", 'a', "
                          + member.format("pgmq.a_demo_parse") + ", 'seq', " + member.format("pgmq.q_demo_parse_msg_id_seq")
                          + ", 'meta', " + member.format("pgmq.meta") + ")"))
    if before["q"]:
        q("alter extension pgmq drop table pgmq.q_demo_parse")
    if before["a"]:
        q("alter extension pgmq drop table pgmq.a_demo_parse")
    if not before["seq"]:
        q("alter extension pgmq add sequence pgmq.q_demo_parse_msg_id_seq")
    if not before["meta"]:
        q("alter extension pgmq add table pgmq.meta")
    after = json.loads(q("select json_build_object('q', " + member.format("pgmq.q_demo_parse") + ", 'a', "
                         + member.format("pgmq.a_demo_parse") + ", 'seq', " + member.format("pgmq.q_demo_parse_msg_id_seq")
                         + ", 'meta', " + member.format("pgmq.meta") + ")"))
    if after != {"q": False, "a": False, "seq": True, "meta": True}:
        raise SystemExit(f"could not reproduce production pgmq membership: {after}")
    ids: dict[str, dict] = {"_pgmqMembership": {"localDefault": before, "asProduction": after}}
    for label in ("J_LIVE", "J_STALE"):
        ids[label] = new_job(label)
    for label in ("J_LIVE", "J_STALE"):
        claim = json.loads(q("select public.claim_demo_parse_message('lab-worker-1', 900, 10)"))
        if claim.get("status") != "claimed" or claim.get("job_id") != ids[label]["job"]:
            raise SystemExit(f"unexpected claim for {label}: {claim.get('status')}")
    # SIMULATED: the worker holding J_STALE died 31 minutes ago (lease and heartbeat in the past).
    q("update public.demo_jobs set lease_expires_at = now() - interval '31 minutes', "
      "heartbeat_at = now() - interval '31 minutes', started_at = now() - interval '35 minutes' "
      f"where id = '{ids['J_STALE']['job']}'")
    q("update pgmq.q_demo_parse set vt = now() - interval '1 second' "
      f"where (message->>'job_id') = '{ids['J_STALE']['job']}'")
    for label in ("J_PENDING", "J_LOST_MESSAGE", "J_MISSING_FILE"):
        ids[label] = new_job(label)
    # SIMULATED: the message of J_LOST_MESSAGE is lost.
    q(f"delete from pgmq.q_demo_parse where (message->>'job_id') = '{ids['J_LOST_MESSAGE']['job']}'")
    # SIMULATED: a message whose job does not exist.
    ghost = str(uuid.uuid4())
    msg = q("select pgmq.send('demo_parse', jsonb_build_object('job_id', '" + ghost + "', 'upload_id', '"
            + str(uuid.uuid4()) + "', 'attempt', 0, 'schema_version', 1))")
    ids["ORPHAN_MESSAGE"] = {"message": int(msg), "job": ghost}
    # SIMULATED: the demo file of J_MISSING_FILE is gone; an unreferenced file appears.
    (a.objects_dir / ids["J_MISSING_FILE"]["path"]).unlink()
    stray = a.objects_dir / "unreferenced" / "stray.dem"
    stray.parent.mkdir(parents=True, exist_ok=True)
    stray.write_bytes(b"synthetic-unreferenced")
    ids["UNREFERENCED"] = {"path": "unreferenced/stray.dem"}
    a.out.write_text(json.dumps(ids, indent=2, sort_keys=True) + "\n")
    print(json.dumps({"ok": True, "seeded": sorted(k for k in ids if not k.startswith("_")),
                      "pgmqMembership": ids["_pgmqMembership"]}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
