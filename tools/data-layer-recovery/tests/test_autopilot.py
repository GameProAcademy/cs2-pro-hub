"""Unit tests for a2/autopilot.py. No PostgreSQL, Docker or production access needed.

Run: python3 -m unittest tools/data-layer-recovery/tests/test_autopilot.py
"""
from __future__ import annotations

import gzip
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "a2"))
import autopilot as ap  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp())
        self.home = ap.Home(self.tmp / "home")
        self.home.ensure()

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    def fake_export(self, label: str = "prod-export-test") -> Path:
        f = self.tmp / "export.dump"
        f.write_bytes(b"PGDMP" + os.urandom(4096))
        self.home.record("inspect-export", "LAB" if ap.LAB_LABEL.match(label) else "DONE", "test", "x",
                         export=str(f), sha256=ap.sha256_file(f), format="custom", manifest=str(self.tmp / "m.json"),
                         label=label)
        return f


class StateAndEvidence(Base):
    def test_state_records_and_skips_same_inputs(self) -> None:
        self.home.record("restore", "DONE", "ok", "fp1")
        self.assertTrue(self.home.done("restore", "fp1"))
        self.assertFalse(self.home.done("restore", "fp2"))

    def test_evidence_is_never_overwritten(self) -> None:
        p = self.tmp / "r.json"
        ap.write_new(p, {"a": 1})
        with self.assertRaises(ap.AutopilotError):
            ap.write_new(p, {"a": 2})
        self.assertEqual(json.loads(p.read_text()), {"a": 1})


class InspectExport(Base):
    def run_format(self, data: bytes, name: str) -> dict:
        f = self.tmp / name
        f.write_bytes(data)
        return ap.inspect_export(self.home, f, "prod-export-x")

    def test_plain_sql_is_blocked(self) -> None:
        r = self.run_format(b"-- PostgreSQL database dump\nSET statement_timeout = 0;\n", "a.sql")
        self.assertEqual(r["status"], "BLOCKED")
        self.assertEqual(r["format"], "plain-sql")

    def test_gzip_is_blocked_with_instructions(self) -> None:
        r = self.run_format(gzip.compress(b"PGDMP..."), "a.sql.gz")
        self.assertEqual(r["status"], "BLOCKED")
        self.assertIn("gzip", r["message"])

    def test_unknown_is_blocked(self) -> None:
        self.assertEqual(self.run_format(os.urandom(600), "a.bin")["status"], "BLOCKED")

    def test_no_export_needs_owner(self) -> None:
        with mock.patch.object(ap, "find_exports", return_value=[]):
            r = ap.inspect_export(self.home, None, None)
        self.assertEqual(r["status"], "NEEDS_OWNER")
        self.assertIn("Lovable", r["message"])

    def test_several_candidates_need_a_choice(self) -> None:
        a, b = self.tmp / "a.dump", self.tmp / "b.dump"
        a.write_bytes(b"PGDMP"); b.write_bytes(b"PGDMP")
        with mock.patch.object(ap, "find_exports", return_value=[a, b]):
            r = ap.inspect_export(self.home, None, None)
        self.assertEqual(r["status"], "NEEDS_OWNER")
        self.assertEqual(len(r["candidates"]), 2)

    def test_manifest_of_another_file_is_refused(self) -> None:
        f = self.tmp / "x.dump"
        f.write_bytes(b"PGDMP" + os.urandom(100))
        (self.home.root / "manifests" / "prod-export-x.manifest.json").write_text(json.dumps({"archive": {"sha256": "0" * 64}}))
        with mock.patch.object(ap, "dlr", return_value={"format": "custom", "_exit": 0}):
            with self.assertRaises(ap.AutopilotError):
                ap.inspect_export(self.home, f, "prod-export-x")


class Inventory(Base):
    def test_without_import_writes_guarded_queries(self) -> None:
        r = ap.inventory(self.home, None, None)
        self.assertEqual(r["status"], "NEEDS_OWNER")
        sql = (self.home.root / "inventory" / "queries" / "source-summary.sql").read_text()
        self.assertIn("READ ONLY", sql)

    def test_missing_files_are_reported(self) -> None:
        d = self.tmp / "inv"; d.mkdir()
        (d / "source-summary.json").write_text("{}")
        with self.assertRaises(ap.AutopilotError):
            ap.inventory(self.home, d, None)


    def test_adopt_inventory_json(self) -> None:
        src = self.tmp / "prod-20261212.inventory.json"
        src.write_text(json.dumps({"label": "prod", "objects": {"t x": "h"}, "summary": {"pgmqSequences": {"q": 143}}}))
        r = ap.inventory(self.home, src, None)
        self.assertEqual(r["status"], "DONE")
        self.assertTrue(src.exists())
        self.assertTrue(ap.inventory(self.home, src, None)["skipped"])

    def test_adopt_rejects_inventory_without_pgmq_sequences(self) -> None:
        src = self.tmp / "bad.json"
        src.write_text(json.dumps({"objects": {"a": 1}, "summary": {}}))
        with self.assertRaises(ap.AutopilotError):
            ap.inventory(self.home, src, None)


class SecureCopies(Base):
    def test_same_physical_disk_is_blocked_and_nothing_written(self) -> None:
        self.fake_export()
        d1, d2 = self.tmp / "c1", self.tmp / "c2"
        d1.mkdir(); d2.mkdir()
        same = {"result": "SAME_PHYSICAL_DISK", "reason": "same disk"}
        with mock.patch.object(ap, "independence", return_value=same):
            r = ap.secure_copies(self.home, d1, d2, "gpg", "nobody@example.invalid", None, False)
        self.assertEqual(r["status"], "BLOCKED")
        self.assertEqual(list(d1.iterdir()), [])  # nothing written when blocked

    def test_unidentifiable_destinations_in_this_sandbox_are_unknown(self) -> None:
        # Two folders of the same local filesystem: no Windows, no serial number -> never approved.
        f = self.fake_export()
        ind = ap.independence(f, self.tmp, self.tmp, True, interop=False)
        self.assertNotIn(ind["result"], ap.APPROVED_INDEPENDENCE)
        self.assertTrue(ind["ownerAttestation"])

    def test_missing_destinations_need_owner(self) -> None:
        self.fake_export()
        r = ap.secure_copies(self.home, None, None, None, None, None, False)
        self.assertEqual(r["status"], "NEEDS_OWNER")

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "age not installed")
    def test_age_round_trip_on_distinct_devices(self) -> None:
        export = self.fake_export()
        key = self.tmp / "key.txt"
        subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
        pub = [ln.split(": ")[1] for ln in key.read_text().splitlines() if ln.startswith("# public key")][0]
        d1, d2 = self.tmp / "c1", self.tmp / "c2"
        d1.mkdir(); d2.mkdir()
        distinct = {"result": "PHYSICAL_DISTINCT", "reason": "test"}
        with mock.patch.object(ap, "independence", return_value=distinct):
            r = ap.secure_copies(self.home, d1, d2, "age", pub, str(key), False)
        self.assertEqual(r["status"], "DONE", r)
        self.assertEqual([c["decryptTest"] for c in r["copies"]], ["PASS", "PASS"])
        self.assertTrue(export.exists())                                    # export never deleted
        self.assertEqual(list((self.home.root / "tmp").iterdir()), [])     # decrypted temp removed
        self.assertNotEqual(r["copies"][0]["ciphertextSha256"], ap.sha256_file(export))

    @unittest.skipUnless(shutil.which("age") and shutil.which("age-keygen"), "age not installed")
    def test_age_without_identity_needs_owner_for_decrypt_test(self) -> None:
        self.fake_export()
        key = self.tmp / "key.txt"
        subprocess.run(["age-keygen", "-o", str(key)], check=True, capture_output=True)
        pub = [ln.split(": ")[1] for ln in key.read_text().splitlines() if ln.startswith("# public key")][0]
        d1, d2 = self.tmp / "c1", self.tmp / "c2"
        d1.mkdir(); d2.mkdir()
        distinct = {"result": "PHYSICAL_DISTINCT", "reason": "test"}
        with mock.patch.object(ap, "independence", return_value=distinct):
            r = ap.secure_copies(self.home, d1, d2, "age", pub, None, False)
        self.assertEqual(r["status"], "NEEDS_OWNER")

    def test_tampered_copy_fails_decrypt_test(self) -> None:
        enc = self.tmp / "e.gpg"; enc.write_bytes(b"garbage")
        r = ap.decrypt_test("gpg", None, enc, "0" * 64, self.tmp)
        self.assertEqual(r["decryptTest"], "FAILED")


class RestoreGates(Base):
    def test_restore_refuses_without_two_verified_copies(self) -> None:
        self.fake_export()
        r = ap.restore(self.home, lab=False)
        self.assertEqual(r["status"], "NEEDS_OWNER")
        self.assertFalse(r["gates"]["twoCopiesVerified"])
        self.assertFalse(r["gates"]["inventoryValid"])

    def test_lab_flag_refused_for_real_export(self) -> None:
        self.fake_export("prod-export-real")
        with self.assertRaises(ap.AutopilotError):
            ap.restore(self.home, lab=True)

    def test_production_env_closes_the_gate(self) -> None:
        self.fake_export()
        with mock.patch.dict(os.environ, {"DATABASE_URL": "postgres://x"}):
            r = ap.restore(self.home, lab=False)
        self.assertFalse(r["gates"]["noProductionEnv"])


class Verdict(Base):
    def test_blocked_until_everything_done(self) -> None:
        v, missing = ap.verdict(self.home.state)
        self.assertEqual(v, "BLOCKED")
        self.assertIn("secure-copies", missing)

    def test_lab_never_counts(self) -> None:
        for k in ("inventory", "inspect-export", "secure-copies", "restore", "validate"):
            self.home.record(k, "LAB", "", "")
        self.assertTrue(ap.verdict(self.home.state)[0].startswith("LAB"))

    def test_attested_copies_do_not_give_pass(self) -> None:
        for k in ("inventory", "inspect-export", "restore", "validate"):
            self.home.record(k, "DONE", "", "")
        self.home.record("secure-copies", "DONE", "", "", independence={"result": "OWNER_ATTESTED_OFFSITE"})
        self.assertEqual(ap.verdict(self.home.state)[0], "BLOCKED")

    def test_pass_requires_device_distinct(self) -> None:
        for k in ("inventory", "inspect-export", "restore", "validate"):
            self.home.record(k, "DONE", "", "")
        self.home.record("secure-copies", "DONE", "", "", independence={"result": "PHYSICAL_DISTINCT"})
        self.assertEqual(ap.verdict(self.home.state)[0], "PASS")

    def test_status_points_to_next_step(self) -> None:
        s = ap.status(self.home)
        self.assertEqual(s["next"]["step"], "doctor")


class AuthStorageCompare(unittest.TestCase):
    def test_divergence_is_classified(self) -> None:
        audit = {"auth": {"users": 9, "sessions": 3},
                 "storage": {"buckets": [{"id": "a"}], "objectsByBucket": {"a": {"objects": 4}}}}
        inv = {"rowcounts": {"auth.users": 10, "auth.sessions": 3, "storage.buckets": 1, "storage.objects": 4}}
        f = ap.compare_with_source(audit, inv)
        self.assertEqual(f, [{"class": "data", "relation": "auth.users", "source": 10, "restored": 9}])


class Cleanup(Base):
    def test_dry_run_by_default_and_evidence_kept(self) -> None:
        (self.home.root / "runs" / "run-1" / "shareable").mkdir(parents=True)
        r = ap.cleanup(self.home, yes=False)
        self.assertTrue(r["dryRun"])
        self.assertIn("encrypted copies", r["neverTouched"])
        self.assertTrue((self.home.root / "runs" / "run-1" / "shareable").exists())


class Doctor(Base):
    def test_production_env_is_a_blocker(self) -> None:
        with mock.patch.dict(os.environ, {"SUPABASE_SERVICE_ROLE_KEY": "x"}):
            d = ap.doctor(self.home)
        self.assertTrue(d["blockers"])
        self.assertEqual(self.home.state["steps"]["doctor"]["status"], "BLOCKED")
        self.assertNotIn('"x"', json.dumps(d))  # the value is never recorded


if __name__ == "__main__":
    unittest.main()
