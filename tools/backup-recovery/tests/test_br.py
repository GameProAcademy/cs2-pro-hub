"""Tests for tools/backup-recovery/br.py (stdlib unittest; no network, no production).

Run: python3 -m unittest discover -s tools/backup-recovery/tests -v
Each test builds a synthetic Git repository with a fake worker directory, so the real
backup, manifest, verify and restore code paths run end to end on disposable data.
"""

from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("br", HERE.parent / "br.py")
br = importlib.util.module_from_spec(SPEC)
assert SPEC.loader is not None
SPEC.loader.exec_module(br)


def git(cwd: Path, *args: str) -> str:
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@example.invalid",
           "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@example.invalid"}
    return subprocess.run(["git", *args], cwd=cwd, env=env, check=True, capture_output=True,
                          text=True).stdout.strip()


class Fixture:
    """A disposable repository, runtime description and config, plus a backup builder."""

    def __init__(self, root: Path) -> None:
        self.root = root
        self.repo = root / "repo"
        worker = self.repo / br.WORKER_DIR
        worker.mkdir(parents=True)
        git(self.repo, "init", "--quiet")
        (worker / "Dockerfile").write_text("FROM python:3.12-slim\n")
        (worker / "requirements.txt").write_text("demoparser2==0.42.2\n")
        (worker / "app.py").write_text("print('worker')\n")
        git(self.repo, "add", "-A")
        git(self.repo, "commit", "--quiet", "-m", "worker")
        self.commit = git(self.repo, "rev-parse", "HEAD")
        self.runtime = root / "runtime.json"
        self.runtime.write_text(json.dumps({
            "commit": self.commit, "python": "3.12",
            "baseImage": "docker.io/library/python:3.12-slim@sha256:" + "0" * 64,
            "productionImage": {"manifestDigest": "sha256:" + "1" * 64},
            "packages": {"demoparser2": "0.42.2"},
            "wheelFiles": ["demoparser2-0.42.2-cp312-cp312-manylinux2014_x86_64.whl"],
            "source": {"deployment": "test"},
        }))
        self.config = root / "config.json"
        self.config.write_text(json.dumps({
            "project": {"id": "p"},
            "service": {"name": "cs2-demo-parser", "source": {}, "build": {}, "deploy": {}, "networking": {},
                        "variables": [{"name": "PARSER_TOKEN", "secret": True},
                                      {"name": "ENVIRONMENT", "secret": False}]},
            "valuesCaptured": False,
        }))

    def fake_dependencies(self, out: Path) -> None:
        deps = out / "dependencies"
        (deps / "wheelhouse").mkdir(parents=True)
        wheel = deps / "wheelhouse" / "demoparser2-0.42.2-cp312-cp312-manylinux2014_x86_64.whl"
        wheel.write_bytes(b"wheel-bytes")
        digest = hashlib.sha256(b"wheel-bytes").hexdigest()
        lock = f"demoparser2==0.42.2 --hash=sha256:{digest}\n"
        (deps / "requirements.lock.txt").write_text(lock)
        (deps / "dependency-manifest.json").write_text(json.dumps({
            "python": "3.12", "baseImage": "x", "packages": {"demoparser2": "0.42.2"},
            "wheels": {wheel.name: digest}, "lockSha256": hashlib.sha256(lock.encode()).hexdigest()}))

    def backup(self, name: str = "backup") -> Path:
        out = self.root / name
        br.code_backup(self.repo, self.commit, out)
        self.fake_dependencies(out)
        br.config_snapshot(self.config, out)
        br.build_manifest(out, self.runtime, "test-backup")
        return out


class BackupRecoveryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="br-test-"))
        self.fx = Fixture(self.tmp)

    def tearDown(self) -> None:
        shutil.rmtree(self.tmp, ignore_errors=True)

    # ------------------------------------------------------------ happy path
    def test_backup_verify_and_restore_code_round_trip(self) -> None:
        out = self.fx.backup()
        self.assertEqual(br.verify(out)["commit"], self.fx.commit)
        result = br.restore_code(out, self.tmp / "restored")
        self.assertEqual(result["commit"], self.fx.commit)
        self.assertEqual((self.tmp / "restored" / br.WORKER_DIR / "app.py").read_text(), "print('worker')\n")
        manifest = json.loads((out / "backup-manifest.json").read_text())
        self.assertEqual(manifest["schema"], br.SCHEMA)
        self.assertEqual(manifest["validation"]["state"], "CREATED_NOT_RESTORED")
        self.assertIn("secrets", manifest["components"]["excluded"])

    def test_backup_is_repeatable(self) -> None:
        first = json.loads((self.fx.backup("a") / "code" / "code-manifest.json").read_text())
        second = json.loads((self.fx.backup("b") / "code" / "code-manifest.json").read_text())
        self.assertEqual(first["files"], second["files"])
        self.assertEqual(first["workerTreeId"], second["workerTreeId"])
        # The temporary bundle ref never stays in the source repository.
        self.assertEqual(git(self.fx.repo, "for-each-ref", "refs/backup"), "")

    # ------------------------------------------------------------ failures
    def test_incomplete_backup_is_rejected(self) -> None:
        out = self.fx.backup()
        (out / "config" / "railway-config.json").unlink()
        with self.assertRaisesRegex(br.BackupError, "missing:config/railway-config.json"):
            br.verify(out)

    def test_wrong_checksum_is_rejected(self) -> None:
        out = self.fx.backup()
        lock = out / "dependencies" / "requirements.lock.txt"
        lock.write_text(lock.read_text().replace("demoparser2", "demoparser3"))
        with self.assertRaisesRegex(br.BackupError, "sha256:dependencies/requirements.lock.txt"):
            br.verify(out)

    def test_unlisted_file_is_rejected(self) -> None:
        out = self.fx.backup()
        (out / "code" / "extra.bin").write_bytes(b"x")
        with self.assertRaisesRegex(br.BackupError, "unlisted:code/extra.bin"):
            br.verify(out)

    def test_invalid_manifest_is_rejected(self) -> None:
        out = self.fx.backup()
        manifest = json.loads((out / "backup-manifest.json").read_text())
        manifest["schema"] = "other"
        manifest["components"]["included"].remove("dependencies")
        (out / "backup-manifest.json").write_text(json.dumps(manifest))
        with self.assertRaisesRegex(br.BackupError, "schema.*component:dependencies"):
            br.verify(out)
        (out / "backup-manifest.json").write_text("{not json")
        with self.assertRaisesRegex(br.BackupError, "invalid JSON"):
            br.verify(out)

    def test_missing_dependency_tool_fails_closed(self) -> None:
        with mock.patch.dict(os.environ, {"PATH": str(self.tmp / "empty")}):
            with self.assertRaisesRegex(br.BackupError, "missing dependency: git"):
                br.code_backup(self.fx.repo, self.fx.commit, self.tmp / "nogit")

    def test_wheelhouse_mismatch_fails_closed(self) -> None:
        def fake_run(cmd, **_kwargs):  # pip "downloads" a different wheel than production used
            dest = Path(cmd[cmd.index("--dest") + 1])
            (dest / "demoparser2-0.42.3-cp312-cp312-manylinux2014_x86_64.whl").write_bytes(b"x")
            return ""
        with mock.patch.object(br, "run", side_effect=fake_run):
            with self.assertRaisesRegex(br.BackupError, "wheelhouse differs"):
                br.deps_lock(self.fx.runtime, self.tmp / "deps", "python3")

    def test_missing_configuration_fails_closed(self) -> None:
        config = json.loads(self.fx.config.read_text())
        del config["service"]["deploy"]
        self.fx.config.write_text(json.dumps(config))
        with self.assertRaisesRegex(br.BackupError, "service.deploy missing"):
            br.config_snapshot(self.fx.config, self.tmp / "cfg")

    def test_secret_values_are_refused(self) -> None:
        config = json.loads(self.fx.config.read_text())
        config["service"]["variables"][0]["value"] = "anything"
        self.fx.config.write_text(json.dumps(config))
        with self.assertRaisesRegex(br.BackupError, "secret value present for PARSER_TOKEN"):
            br.config_snapshot(self.fx.config, self.tmp / "cfg")
        self.fx.config.write_text(json.dumps({"service": {"note": "ghp_" + "a" * 30}}))
        with self.assertRaisesRegex(br.BackupError, "secret-like value"):
            br.config_snapshot(self.fx.config, self.tmp / "cfg2")

    def test_overwrite_is_refused(self) -> None:
        out = self.fx.backup()
        with self.assertRaisesRegex(br.BackupError, "refusing to reuse existing directory"):
            br.code_backup(self.fx.repo, self.fx.commit, out)
        with self.assertRaisesRegex(br.BackupError, "refusing to overwrite existing file"):
            br.write_new(out / "backup-manifest.json", "{}")

    def test_repeated_restore_is_refused(self) -> None:
        out = self.fx.backup()
        br.restore_code(out, self.tmp / "restored")
        with self.assertRaisesRegex(br.BackupError, "refusing to restore into existing path"):
            br.restore_code(out, self.tmp / "restored")

    def test_interrupted_restore_leaves_no_target(self) -> None:
        out = self.fx.backup()
        real_run = br.run

        def failing_run(cmd, **kwargs):
            if cmd[:2] == ["git", "checkout"]:
                raise br.BackupError("simulated interruption")
            return real_run(cmd, **kwargs)
        with mock.patch.object(br, "run", side_effect=failing_run):
            with self.assertRaisesRegex(br.BackupError, "simulated interruption"):
                br.restore_code(out, self.tmp / "restored")
        self.assertFalse((self.tmp / "restored").exists())
        self.assertFalse((self.tmp / "restored.partial").exists())
        # A clean retry then succeeds.
        self.assertEqual(br.restore_code(out, self.tmp / "restored")["commit"], self.fx.commit)

    def test_restore_from_corrupted_backup_is_refused(self) -> None:
        out = self.fx.backup()
        bundle = out / "code" / "repository.bundle"
        bundle.write_bytes(bundle.read_bytes()[:-10])
        with self.assertRaisesRegex(br.BackupError, "size:code/repository.bundle"):
            br.restore_code(out, self.tmp / "restored")
        self.assertFalse((self.tmp / "restored").exists())

    def test_storage_failure_is_reported(self) -> None:
        # The backup destination is unusable (a file where a directory is expected): the
        # CLI must fail with a non-zero exit and must not leave a backup behind.
        not_a_dir = self.tmp / "storage-unavailable"
        not_a_dir.write_text("occupied")
        code = br.main(["code-backup", "--repo", str(self.fx.repo), "--commit", self.fx.commit,
                        "--out", str(not_a_dir / "backup")])
        self.assertEqual(code, 1)
        self.assertTrue(not_a_dir.is_file())
        self.assertEqual(git(self.fx.repo, "for-each-ref", "refs/backup"), "")

    def test_full_disk_or_write_error_never_leaves_a_complete_looking_file(self) -> None:
        target = self.tmp / "file.json"
        with mock.patch.object(br.os, "fsync", side_effect=OSError("No space left on device")):
            with self.assertRaisesRegex(OSError, "No space left"):
                br.write_new(target, "{}")
        self.assertFalse(target.exists())
        self.assertEqual(list(self.tmp.glob(".file.json.*")), [])

    def test_restore_validate_refuses_production_bridge(self) -> None:
        out = self.fx.backup()
        with mock.patch.dict(os.environ, {"DEMO_PIPELINE_BRIDGE_URL": "https://example.invalid"}):
            with self.assertRaisesRegex(br.BackupError, "must not reach production"):
                br.restore_validate(out, self.tmp, self.tmp, None, self.tmp / "report.json")

    def test_restore_validate_requires_complete_environment(self) -> None:
        out = self.fx.backup()
        br.restore_code(out, self.tmp / "restored")
        (self.tmp / "venv").mkdir()
        with self.assertRaisesRegex(br.BackupError, "environment restore is incomplete"):
            br.restore_validate(out, self.tmp / "restored", self.tmp / "venv", None, self.tmp / "r.json")

    def test_manifest_requires_matching_commit(self) -> None:
        out = self.tmp / "mismatch"
        br.code_backup(self.fx.repo, self.fx.commit, out)
        self.fx.fake_dependencies(out)
        br.config_snapshot(self.fx.config, out)
        runtime = json.loads(self.fx.runtime.read_text())
        runtime["commit"] = "f" * 40
        self.fx.runtime.write_text(json.dumps(runtime))
        with self.assertRaisesRegex(br.BackupError, "code commit differs"):
            br.build_manifest(out, self.fx.runtime, "x")

    def test_cli_reports_failure_with_non_zero_exit(self) -> None:
        code = br.main(["verify", "--backup", str(self.tmp / "does-not-exist")])
        self.assertEqual(code, 1)


class CommittedInputsTests(unittest.TestCase):
    """The committed production description must stay secret-free and consistent."""

    def test_runtime_and_config_inputs(self) -> None:
        inputs = HERE.parent / "inputs"
        runtime = json.loads((inputs / "production-runtime.json").read_text())
        self.assertTrue(br.is_full_sha(runtime["commit"]))
        self.assertEqual(runtime["packages"]["demoparser2"], "0.42.2")
        self.assertEqual(len(runtime["packages"]), len(runtime["wheelFiles"]))
        self.assertIn("@sha256:", runtime["baseImage"])
        raw = (inputs / "railway-config.json").read_text()
        br.scan_for_secrets(raw, "railway-config.json")
        config = json.loads(raw)
        self.assertFalse(config["valuesCaptured"])
        for variable in config["service"]["variables"]:
            self.assertNotIn("value", variable)

    def test_committed_lock_matches_runtime(self) -> None:
        lock = (HERE.parent / "locks" / "worker-4f7466ec.requirements.lock.txt").read_text()
        runtime = json.loads((HERE.parent / "inputs" / "production-runtime.json").read_text())
        pins = dict(line.split(" ", 1)[0].split("==") for line in lock.splitlines()
                    if line and not line.startswith("#"))
        self.assertEqual(pins, runtime["packages"])
        for line in lock.splitlines():
            if line and not line.startswith("#"):
                self.assertRegex(line, r" --hash=sha256:[0-9a-f]{64}$")


if __name__ == "__main__":
    unittest.main()
