"""Tests for tools/data-layer-recovery/dlr.py.

Pure tests always run. Database tests start a throwaway local PostgreSQL cluster (initdb) and are
skipped when the server binaries are not installed. Nothing here reaches a remote database.
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
import dlr  # noqa: E402

BIN = sorted(glob.glob("/usr/lib/postgresql/*/bin"))
BIN = BIN[-1] if BIN else None


def as_user() -> list[str]:
    return ["runuser", "-u", "nobody", "--"] if os.geteuid() == 0 else []


class Cluster:
    """A throwaway PostgreSQL cluster on a Unix socket in a temp directory."""

    def __init__(self) -> None:
        self.base = Path(tempfile.mkdtemp(prefix="dlr-pg-"))
        os.chmod(self.base, 0o777)
        self.data = self.base / "data"
        self.port = str(56000 + (os.getpid() % 900))
        subprocess.run(as_user() + [f"{BIN}/initdb", "-D", str(self.data), "-A", "trust", "--no-locale",
                                    "-U", "postgres"], check=True, capture_output=True)
        subprocess.run(as_user() + [f"{BIN}/pg_ctl", "-D", str(self.data), "-l", str(self.base / "log"), "-o",
                                    f"-k {self.base} -p {self.port} -c listen_addresses=''", "-w", "start"],
                       check=True, capture_output=True)

    def dsn(self, db: str = "postgres") -> str:
        return f"postgresql://postgres@/{db}?host={self.base}&port={self.port}"

    def sql(self, db: str, query: str) -> str:
        out = subprocess.run(["psql", "-X", "-Atq", "-v", "ON_ERROR_STOP=1", "-d", self.dsn(db), "-c", query],
                             capture_output=True, text=True, check=True)
        return out.stdout.strip()

    def stop(self) -> None:
        subprocess.run(as_user() + [f"{BIN}/pg_ctl", "-D", str(self.data), "-m", "immediate", "stop"],
                       capture_output=True)
        shutil.rmtree(self.base, ignore_errors=True)


PIPELINE_SCHEMA = """
create schema storage; create schema pgmq; create schema cron;
create table storage.objects (id serial primary key, bucket_id text, name text);
create table public.uploads (id uuid primary key, user_id uuid, storage_path text);
create table public.matches (id uuid primary key);
create table public.demo_jobs (id uuid primary key, upload_id uuid, status text, queue_message_id bigint,
  lease_expires_at timestamptz, match_id uuid, storage_path text, storage_deleted_at timestamptz,
  file_size bigint, demo_sha256 text);
create table pgmq.q_demo_parse (msg_id bigint primary key, read_ct int default 0, vt timestamptz default now(),
  message jsonb);
create table pgmq.a_demo_parse (msg_id bigint primary key, message jsonb);
create table cron.job (jobid serial primary key, jobname text, schedule text, command text, active boolean);
alter table public.demo_jobs enable row level security;
create policy own on public.demo_jobs for select using (true);
create index demo_jobs_status_idx on public.demo_jobs(status);
create function public.touch(x int) returns int language sql as 'select x';
create procedure public.p_noop() language sql as 'select 1';  -- NULL result type: must stay in the digest
"""


def seed(c: Cluster, db: str = "postgres") -> None:
    c.sql(db, PIPELINE_SCHEMA)
    c.sql(db, """
insert into public.uploads values ('00000000-0000-0000-0000-0000000000a1', null, 'u/a.dem'),
  ('00000000-0000-0000-0000-0000000000a2', null, 'u/b.dem');
insert into public.demo_jobs values
  ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000a1','pending',11,null,null,'u/a.dem',null,3,null),
  ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-0000000000a2','pending',99,null,null,'u/b.dem',null,3,null),
  ('00000000-0000-0000-0000-0000000000b3','00000000-0000-0000-0000-0000000000a2','processing',12,now()-interval '1 hour',null,null,null,null,null);
insert into pgmq.q_demo_parse(msg_id, message) values
  (11, '{"job_id":"00000000-0000-0000-0000-0000000000b1"}'),
  (12, '{"job_id":"00000000-0000-0000-0000-0000000000b3"}'),
  (13, '{"job_id":"00000000-0000-0000-0000-0000000000ff"}');
insert into storage.objects(bucket_id, name) values ('demos','u/a.dem');
insert into cron.job(jobname, schedule, command, active) values ('calls-production', '* * * * *', 'select 1', true);
""")


class PureTests(unittest.TestCase):
    def test_local_dsn_rules(self):
        for ok in ("postgresql://postgres@127.0.0.1:5432/x", "postgresql://u@localhost/x",
                   "postgresql://u@/x?host=/tmp/sock", "host=/var/run/postgresql dbname=x", "host=127.0.0.1"):
            self.assertEqual(dlr.require_local_dsn(ok), ok)
        for bad in ("postgresql://u@db.gafvvcsnotcczgktourw.supabase.co:5432/postgres",
                    "postgresql://u@10.0.0.5/x", "host=aws-0-sa-east-1.pooler.supabase.com dbname=postgres",
                    "postgresql://u@/x?host=db.example.com"):
            with self.assertRaises(dlr.DlrError):
                dlr.require_local_dsn(bad)

    def test_dsn_with_password_refused(self):
        with self.assertRaises(dlr.DlrError):
            dlr.require_local_dsn("postgresql://postgres:hunter2@127.0.0.1/x")

    def test_composed_sql_is_read_only(self):
        for kind in ("summary", "objects", "rowcounts"):
            sql = dlr.compose(kind).upper()
            for word in ("INSERT ", "UPDATE ", "DELETE ", "DROP ", "ALTER ", "CREATE ", "TRUNCATE ", "GRANT ",
                         "REVOKE ", "COPY ", "CALL ", "PERFORM ", "NOTIFY ", "SET ", "PGMQ.READ", "PGMQ.SEND",
                         "PGMQ.POP", "PGMQ.ARCHIVE", "PGMQ.DELETE"):
                self.assertNotIn(word, sql.replace("OFFSET ", ""), f"{kind} contains {word}")
            self.assertTrue(sql.lstrip().startswith(("WITH ", "SELECT ")))

    def test_compose_rejects_injection(self):
        with self.assertRaises(dlr.DlrError):
            dlr.compose("objects", schemas=("public'; drop table x; --",))
        with self.assertRaises(dlr.DlrError):
            dlr.compose("objects", category="x' or 1=1")

    def test_write_new_never_overwrites_and_leaves_no_partial(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "a.json"
            dlr.write_new(p, b"1")
            with self.assertRaises(dlr.DlrError):
                dlr.write_new(p, b"2")
            self.assertEqual(p.read_bytes(), b"1")
            self.assertEqual([x.name for x in Path(d).iterdir()], ["a.json"])

    def test_secret_like_content_refused(self):
        with tempfile.TemporaryDirectory() as d:
            for value in ("eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2lnbmF0dXJlc2lnbmF0dXJl",
                          "postgresql://postgres:secret@db.host/postgres", "ghp_" + "a" * 36):
                with self.assertRaises(dlr.DlrError):
                    dlr.write_json_new(Path(d) / "x.json", {"v": value})
            self.assertEqual(list(Path(d).iterdir()), [])

    def _inv(self, objects: dict[str, str], rows=None) -> dict:
        cats: dict[str, list] = {}
        for k, v in objects.items():
            c, name = k.split(" ", 1)
            cats.setdefault(c, []).append((name, v))
        categories = {c: {"count": len(items), "digest": hashlib.md5(
            ",".join(f"{n}={v}" for n, v in sorted(items)).encode()).hexdigest()} for c, items in cats.items()}
        return dlr.build_inventory("t", {"serverVersion": "17", "extensions": {"pgmq": "1.5.1"},
                                        "categories": categories}, objects, rows, origin="test")

    def test_inventory_digest_catches_truncation_and_tampering(self):
        inv = self._inv({"table public.a": "1", "table public.b": "2", "index public.i": "3"})
        broken = json.loads(json.dumps(inv))
        del broken["objects"]["table public.b"]
        with self.assertRaises(dlr.DlrError):
            dlr.validate_inventory(broken)
        tampered = json.loads(json.dumps(inv))
        tampered["objects"]["table public.a"] = "x"
        with self.assertRaises(dlr.DlrError):
            dlr.validate_inventory(tampered)
        wrong = dict(inv, schema="other")
        with self.assertRaises(dlr.DlrError):
            dlr.validate_inventory(wrong)

    def test_compare_strict_platform_and_rows(self):
        a = self._inv({"table public.a": "1", "table storage.objects": "2", "policy storage.objects.p": "3"},
                      {"public.a": 5})
        self.assertEqual(dlr.compare(a, a, True)["result"], "PASS")
        b = self._inv({"table public.a": "1", "table storage.objects": "CHANGED", "policy storage.objects.p": "3"},
                      {"public.a": 5})
        r = dlr.compare(a, b, True)
        self.assertEqual(r["result"], "PASS")  # platform-managed table differs: reported, not strict
        self.assertEqual(r["platformDifferences"]["changed"], ["table storage.objects"])
        c = self._inv({"table public.a": "1", "table storage.objects": "2", "policy storage.objects.p": "X"},
                      {"public.a": 5})
        self.assertEqual(dlr.compare(a, c, True)["result"], "FAIL")  # storage policies are strict
        d = self._inv({"table storage.objects": "2", "policy storage.objects.p": "3"}, {"public.a": 5})
        self.assertEqual(dlr.compare(a, d, True)["strictDifferences"]["missing"], ["table public.a"])
        e = self._inv({"table public.a": "1", "table storage.objects": "2", "policy storage.objects.p": "3"},
                      {"public.a": 4})
        self.assertEqual(dlr.compare(a, e, True)["result"], "FAIL")
        self.assertEqual(dlr.compare(a, e, True, ("public.a",))["result"], "PASS")
        with self.assertRaises(dlr.DlrError):
            dlr.compare(self._inv({"table public.a": "1"}), a, True)  # counts requested but missing

    def test_compare_accepts_only_normalised_equivalence(self):
        """A pg_dump round trip may re-print a CHECK constraint; equal normalised form is not a failure."""
        a = self._inv({"constraint public.t.c": "exact1~norm"})
        b = self._inv({"constraint public.t.c": "exact2~norm"})
        c = self._inv({"constraint public.t.c": "exact2~other"})
        r = dlr.compare(a, b, False)
        self.assertEqual((r["result"], r["equivalentAfterNormalisation"]), ("PASS", ["constraint public.t.c"]))
        self.assertEqual(dlr.compare(a, c, False)["result"], "FAIL")

    def test_guarded_sql_is_a_read_only_transaction(self):
        for kind in ("summary", "objects", "rowcounts", "objects-rows", "rowcounts-rows"):
            sql = dlr.guard(dlr.compose(kind))
            self.assertTrue(sql.startswith("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;"))
            self.assertTrue(sql.endswith("; COMMIT;"))

    def test_restore_error_classification_and_redaction(self):
        lines = [
            'pg_restore: error: could not execute query: ERROR:  extension "pg_cron" must be loaded via shared_preload_libraries',
            "Command was: CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;",
            'pg_restore: error: could not execute query: ERROR:  role "sandbox_exec" does not exist',
            "Command was: GRANT SELECT ON TABLE public.x TO sandbox_exec;",
            'pg_restore: error: COPY failed for table "profiles": ERROR:  duplicate key value violates unique constraint "p_key"',
            "DETAIL:  Key (email)=(someone@example.com) already exists.",
            'pg_restore: error: could not execute query: ERROR:  something nobody expected',
        ]
        r = dlr.classify_restore_errors(lines)
        self.assertEqual(r["errorCount"], 4)
        self.assertEqual(r["blockingCount"], 2)
        joined = " ".join(r["blocking"])
        self.assertNotIn("someone@example.com", joined)
        self.assertIn("[unclassified]", joined)
        self.assertIn("[data: a row could not be loaded]", joined)
        self.assertEqual(dlr.classify_restore_errors(lines[:4])["blockingCount"], 0)

    def test_scan_reports_and_sanitized_reconcile(self):
        with tempfile.TemporaryDirectory() as d:
            ok, bad, hashf = Path(d) / "ok.json", Path(d) / "bad.json", Path(d) / "h.json"
            ok.write_text(json.dumps({"user": "j_live@lab.invalid", "count": 3}))
            bad.write_text(json.dumps({"user": "player@gmail.com"}))
            hashf.write_text("$2a$10$" + "a" * 53)
            self.assertEqual(dlr.scan_reports([ok])["result"], "PASS")
            self.assertEqual(dlr.scan_reports([bad])["result"], "FAIL")
            self.assertEqual(dlr.scan_reports([hashf])["hits"][0]["kind"], "bcrypt hash")
            ip, tag = Path(d) / "ip.json", Path(d) / "tag.json"
            ip.write_text('{"client": "203.0.113.7"}')
            tag.write_text('{"image": "public.ecr.aws/supabase/postgres:17.6.1.063"}')
            self.assertEqual(dlr.scan_reports([ip])["result"], "FAIL")
            self.assertEqual(dlr.scan_reports([tag])["result"], "PASS")
        rep = {"createdAt": "t", "observed": {"pendingWithoutMessage": ["00000000-0000-0000-0000-0000000000b2"],
               "jobsByStatus": {"pending": 1}, "readAt": "x"}, "findings": ["pendingWithoutMessage"],
               "proposedActions": [{"job": "00000000-0000-0000-0000-0000000000b2", "action": "redispatch"}],
               "result": "ACTION_REQUIRED"}
        san = json.dumps(dlr.sanitize_reconcile(rep))
        self.assertNotIn("0000000000b2", san)
        self.assertIn('"pendingWithoutMessage": 1', san)

    def test_compare_fails_on_different_search_path(self):
        a = self._inv({"table public.a": "1"})
        b = self._inv({"table public.a": "1"})
        a["summary"]["searchPath"], b["summary"]["searchPath"] = '"$user", public, extensions', "public"
        self.assertEqual(dlr.compare(a, b, False)["result"], "FAIL")

    def test_cli_returns_nonzero_and_json_on_error(self):
        out = subprocess.run([sys.executable, str(HERE.parent / "dlr.py"), "verify-archive", "--archive",
                              "/nonexistent.dump", "--manifest", "/nonexistent.json"], capture_output=True, text=True)
        self.assertEqual(out.returncode, 1)
        self.assertFalse(json.loads(out.stdout)["ok"])

    def test_missing_dependency_reported(self):
        old = os.environ.get("PATH", "")
        os.environ["PATH"] = "/nonexistent"
        try:
            with self.assertRaises(dlr.DlrError) as ctx:
                dlr.require_tool("pg_restore")
            self.assertIn("missing dependency", str(ctx.exception))
        finally:
            os.environ["PATH"] = old


@unittest.skipUnless(BIN and shutil.which("pg_dump") and shutil.which("pg_restore"), "PostgreSQL server binaries not installed")
class DatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.c = Cluster()
        seed(cls.c)
        cls.tmp = Path(tempfile.mkdtemp(prefix="dlr-t-"))
        cls.dump = cls.tmp / "src.dump"
        subprocess.run(["pg_dump", "-Fc", "-d", cls.c.dsn(), "-f", str(cls.dump)], check=True)
        cls.src_inv = cls.tmp / "src.json"
        dlr.inventory_local(cls.c.dsn(), "src", cls.src_inv, rowcounts=True)
        cls.manifest = cls.tmp / "src.manifest.json"
        dlr.archive_manifest(cls.dump, cls.manifest, "src", cls.src_inv)

    @classmethod
    def tearDownClass(cls):
        cls.c.stop()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_manifest_and_verify(self):
        m = json.loads(self.manifest.read_text())
        self.assertEqual(m["archive"]["sha256"], dlr.sha256_file(self.dump))
        self.assertIn("cron.job", m["toc"]["excludedOnRestore"])
        self.assertTrue(dlr.verify_archive(self.dump, self.manifest)["ok"])
        with self.assertRaises(dlr.DlrError):
            dlr.archive_manifest(self.dump, self.manifest, "again", None)  # no overwrite

    def test_corrupted_truncated_and_wrong_manifest_refused(self):
        bad = self.tmp / "corrupt.dump"
        data = bytearray(self.dump.read_bytes())
        data[len(data) // 2] ^= 0xFF
        bad.write_bytes(bytes(data))
        with self.assertRaisesRegex(dlr.DlrError, "SHA-256"):
            dlr.verify_archive(bad, self.manifest)
        short = self.tmp / "short.dump"
        short.write_bytes(self.dump.read_bytes()[:100])
        with self.assertRaisesRegex(dlr.DlrError, "size"):
            dlr.verify_archive(short, self.manifest)
        wrong = self.tmp / "wrong.json"
        wrong.write_text(json.dumps({"schema": "x"}))
        with self.assertRaises(dlr.DlrError):
            dlr.verify_archive(self.dump, wrong)
        notarchive = self.tmp / "plain.txt"
        notarchive.write_text("not an archive")
        with self.assertRaises(dlr.DlrError):
            dlr.archive_manifest(notarchive, self.tmp / "m2.json", "x", None)

    def test_restore_validates_and_is_not_repeatable_on_a_used_database(self):
        self.c.sql("postgres", "create database r1")
        rep = dlr.restore(self.dump, self.manifest, self.c.dsn("r1"), self.tmp / "w1")
        self.assertEqual(rep["result"], "PASS", rep)
        self.assertEqual(rep["excludedData"], ["cron.job"])
        self.assertEqual(self.c.sql("r1", "select count(*) from cron.job"), "0")  # jobs never restored
        inv = self.tmp / "r1.json"
        dlr.inventory_local(self.c.dsn("r1"), "r1", inv, rowcounts=True)
        cmp = dlr.compare(json.loads(self.src_inv.read_text()), json.loads(inv.read_text()), True)
        self.assertEqual(cmp["result"], "PASS", cmp)
        with self.assertRaisesRegex(dlr.DlrError, "not empty"):
            dlr.restore(self.dump, self.manifest, self.c.dsn("r1"), self.tmp / "w1b")
        with self.assertRaisesRegex(dlr.DlrError, "workdir"):
            self.c.sql("postgres", "create database r2")
            dlr.restore(self.dump, self.manifest, self.c.dsn("r2"), self.tmp / "w1")  # used workdir

    def test_restore_refuses_corrupted_archive_before_touching_the_target(self):
        self.c.sql("postgres", "create database r3")
        bad = self.tmp / "bad.dump"
        data = bytearray(self.dump.read_bytes())
        data[-10] ^= 0x01
        bad.write_bytes(bytes(data))
        with self.assertRaises(dlr.DlrError):
            dlr.restore(bad, self.manifest, self.c.dsn("r3"), self.tmp / "w3")
        self.assertEqual(self.c.sql("r3", "select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace "
                                          "where n.nspname='public' and c.relkind='r'"), "0")

    def test_interrupted_restore_is_detected(self):
        """A restore cut short leaves an incomplete copy; validation must fail, never pass."""
        self.c.sql("postgres", "create database r4")
        listing = subprocess.run(["pg_restore", "-l", str(self.dump)], capture_output=True, text=True).stdout
        partial = "\n".join(ln for ln in listing.splitlines() if "TABLE DATA public demo_jobs" not in ln)
        lst = self.tmp / "partial.list"
        lst.write_text(partial)
        subprocess.run(["pg_restore", "-L", str(lst), "-d", self.c.dsn("r4"), str(self.dump)], capture_output=True)
        inv = self.tmp / "r4.json"
        dlr.inventory_local(self.c.dsn("r4"), "r4", inv, rowcounts=True)
        cmp = dlr.compare(json.loads(self.src_inv.read_text()), json.loads(inv.read_text()), True)
        self.assertEqual(cmp["result"], "FAIL")
        self.assertIn("public.demo_jobs", cmp["rowcounts"]["differences"])

    def test_formats_detected_and_non_restorable_refused(self):
        tar = self.tmp / "src.tar"
        plain = self.tmp / "src.sql"
        gz = self.tmp / "src.dump.gz"
        subprocess.run(["pg_dump", "-Ft", "-d", self.c.dsn(), "-f", str(tar)], check=True)
        subprocess.run(["pg_dump", "-Fp", "-d", self.c.dsn(), "-f", str(plain)], check=True)
        import gzip
        gz.write_bytes(gzip.compress(self.dump.read_bytes()))
        self.assertEqual([dlr.detect_format(x) for x in (self.dump, tar, gz, plain)],
                         ["custom", "tar", "gzip", "plain-sql"])
        mt = dlr.archive_manifest(tar, self.tmp / "tar.manifest.json", "tar", None)
        self.assertTrue(mt["restorable"])
        self.assertTrue(dlr.verify_archive(tar, self.tmp / "tar.manifest.json")["ok"])
        mg = dlr.archive_manifest(gz, self.tmp / "gz.manifest.json", "gz", None)
        self.assertEqual((mg["format"], mg["restorable"], mg["toc"]), ("gzip", False, None))
        self.c.sql("postgres", "create database r7")
        with self.assertRaisesRegex(dlr.DlrError, "not restorable"):
            dlr.restore(gz, self.tmp / "gz.manifest.json", self.c.dsn("r7"), self.tmp / "w7")

    def test_guard_rejects_writes(self):
        out = subprocess.run(["psql", "-X", "-Atq", "-d", self.c.dsn(), "-c",
                              dlr.guard("INSERT INTO public.matches VALUES (gen_random_uuid())")],
                             capture_output=True, text=True)
        self.assertIn("read-only transaction", out.stderr)

    def test_post_restore_check(self):
        self.c.sql("postgres", "create database r8")
        r = dlr.post_restore_check(self.c.dsn("r8"))
        self.assertEqual(r["result"], "PASS", r)
        self.assertIn("restore into a separate database", " ".join(dlr.post_restore_check(self.c.dsn())["problems"]))
        self.c.sql("r8", "create schema net; create table net.http_request_queue (id int); insert into net.http_request_queue values (1)")
        self.assertIn("pg_net has queued outbound requests", dlr.post_restore_check(self.c.dsn("r8"))["problems"])

    def test_ingest_csv_exports(self):
        objs = self.tmp / "objects.csv"
        rows = self.tmp / "rowcounts.csv"
        src = json.loads(self.src_inv.read_text())
        with objs.open("w") as f:
            f.write("category,key,hash\n")
            for k, v in src["objects"].items():
                cat, key = k.split(" ", 1)
                f.write(f'{cat},"{key}",{v}\n')
        with rows.open("w") as f:
            f.write("relation,row_count\n" + "".join(f"{k},{v}\n" for k, v in src["rowcounts"].items()))
        summ = self.tmp / "summary.json"
        summ.write_text(json.dumps(src["summary"]))
        out = self.tmp / "ingested.json"
        rc = dlr.main(["ingest", "--summary", str(summ), "--objects", str(objs), "--rowcounts", str(rows),
                       "--label", "csv", "--out", str(out)])
        self.assertEqual(rc, 0)
        self.assertEqual(dlr.compare(src, json.loads(out.read_text()), True)["result"], "PASS")

    def test_pgmq_repair_restores_identity_sequence_and_registration(self):
        """Mirrors production: the restored queue table has rows but no identity and no registration."""
        self.c.sql("postgres", "create database r6")
        self.c.sql("r6", "create schema pgmq; create table pgmq.meta (queue_name text primary key,"
                         " is_partitioned boolean not null, is_unlogged boolean not null,"
                         " created_at timestamptz not null default now());"
                         " create table pgmq.q_demo_parse (msg_id bigint primary key, read_ct int not null default 0,"
                         " enqueued_at timestamptz not null default now(), vt timestamptz not null default now(),"
                         " message jsonb);"
                         " create table pgmq.a_demo_parse (msg_id bigint primary key, message jsonb);"
                         " insert into pgmq.q_demo_parse(msg_id, message) values (7, '{}'), (9, '{}');"
                         " insert into pgmq.a_demo_parse values (140, '{}')")
        plan = dlr.pgmq_repair(self.c.dsn("r6"), "demo_parse", min_next_id=143)
        self.assertFalse(plan["applied"])
        self.assertEqual(plan["highestUsedId"], 143)
        self.assertEqual(len(plan["steps"]), 3)
        with self.assertRaises(subprocess.CalledProcessError):  # dry run changed nothing: still no identity
            self.c.sql("r6", "insert into pgmq.q_demo_parse(message) values ('{}')")
        done = dlr.pgmq_repair(self.c.dsn("r6"), "demo_parse", min_next_id=143, apply=True)
        self.assertEqual(done["after"], {"identity": "a", "registered": True, "metaOwner": "postgres"})
        self.assertEqual(self.c.sql("r6", "insert into pgmq.q_demo_parse(message) values ('{}') returning msg_id"), "144")
        again = dlr.pgmq_repair(self.c.dsn("r6"), "demo_parse", apply=True)  # idempotent
        self.assertEqual(len(again["steps"]), 1)  # only the sequence position is re-asserted
        self.assertEqual(self.c.sql("r6", "insert into pgmq.q_demo_parse(message) values ('{}') returning msg_id"), "145")
        self.c.sql("r6", "drop table pgmq.a_demo_parse")
        with self.assertRaisesRegex(dlr.DlrError, "incomplete"):
            dlr.pgmq_repair(self.c.dsn("r6"), "demo_parse", apply=True)
        with self.assertRaises(dlr.DlrError):
            dlr.pgmq_repair("postgresql://u@db.example.com/x", "demo_parse")
        with self.assertRaises(dlr.DlrError):
            dlr.pgmq_repair(self.c.dsn("r6"), "x; drop table y")

    def test_reconcile_detects_queue_and_job_anomalies(self):
        r = dlr.reconcile(self.c.dsn())
        o = r["observed"]
        self.assertEqual(o["pendingWithoutMessage"], ["00000000-0000-0000-0000-0000000000b2"])
        self.assertEqual(o["processingLeaseExpired"], ["00000000-0000-0000-0000-0000000000b3"])
        self.assertEqual(o["messagesWithoutJob"], [13])
        self.assertEqual(o["liveJobPathWithoutObject"], ["00000000-0000-0000-0000-0000000000b2"])
        self.assertEqual(r["result"], "ACTION_REQUIRED")
        actions = {(a.get("job") or a.get("message"), a["action"]) for a in r["proposedActions"]}
        self.assertIn(("00000000-0000-0000-0000-0000000000b2", "redispatch"), actions)
        self.assertIn((13, "leave"), actions)

    def test_storage_check(self):
        objs = self.tmp / "objs"
        (objs / "u").mkdir(parents=True)
        (objs / "u" / "a.dem").write_bytes(b"abc")
        (objs / "stray.dem").write_bytes(b"x")
        sha = hashlib.sha256(b"abc").hexdigest()
        self.c.sql("postgres", f"update public.demo_jobs set demo_sha256 = '{sha}' where storage_path = 'u/a.dem'")
        r = dlr.storage_check(self.c.dsn(), objs)
        self.assertEqual((r["verified"], r["missing"], r["unreferencedFiles"]), (1, ["00000000-0000-0000-0000-0000000000b2"], 1))
        (objs / "u" / "a.dem").write_bytes(b"abd")
        self.assertEqual(dlr.storage_check(self.c.dsn(), objs)["hashMismatch"], ["00000000-0000-0000-0000-0000000000b1"])
        (objs / "u" / "a.dem").write_bytes(b"abcd")
        self.assertEqual(dlr.storage_check(self.c.dsn(), objs)["sizeMismatch"], ["00000000-0000-0000-0000-0000000000b1"])
        self.c.sql("postgres", "update public.demo_jobs set demo_sha256 = null")

    def test_storage_check_refuses_path_escape(self):
        self.c.sql("postgres", "create database r5")
        self.c.sql("r5", "create table public.demo_jobs (id uuid, storage_path text, storage_deleted_at timestamptz,"
                         " file_size bigint, demo_sha256 text); insert into public.demo_jobs values "
                         "('00000000-0000-0000-0000-000000000001', '../../etc/passwd', null, null, null)")
        with self.assertRaisesRegex(dlr.DlrError, "escapes"):
            dlr.storage_check(self.c.dsn("r5"), self.tmp)

    def test_storage_unavailable(self):
        with self.assertRaises(dlr.DlrError):
            dlr.storage_check(self.c.dsn(), self.tmp / "does-not-exist")
        blocker = self.tmp / "file-not-dir"
        blocker.write_text("x")
        out = subprocess.run([sys.executable, str(HERE.parent / "dlr.py"), "archive-manifest", "--archive",
                              str(self.dump), "--out", str(blocker / "m.json"), "--label", "x"],
                             capture_output=True, text=True)
        self.assertEqual(out.returncode, 1)


if __name__ == "__main__":
    unittest.main()
