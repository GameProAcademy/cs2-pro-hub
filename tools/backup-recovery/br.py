#!/usr/bin/env python3
"""CS2 PRO — Production Parser Backup & Recovery 1.0 tool (stdlib only).

Backs up and restores the official demo worker (services/cs2-demo-parser) WITHOUT touching
production: it reads Git and PyPI, writes only into a new backup directory, and restores
only into new local directories. It never reads or writes secret values, never talks to
Railway, Lovable or the production database, and refuses to start a restored worker with
a bridge configured (which would attach it to the real queue).

Subcommands (each fails closed with a non-zero exit and never reports partial work as done):
  code-backup     git bundle of the exact commit + per-file SHA-256 of the worker tree
  deps-lock       download the exact production wheels, write a --require-hashes lock
  config-snapshot copy the non-secret Railway configuration, rejecting any secret value
  manifest        assemble backup-manifest.json with checksums of every artifact
  verify          re-check a backup directory against its manifest
  restore-code    restore the worker source from the bundle into a new directory
  restore-env     create a new Python 3.12 venv from the wheelhouse with hashes enforced
  restore-validate start the restored worker on 127.0.0.1 with test-only secrets, check
                  /health, /version and /v1/runtime/preflight, optionally parse a lab demo
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

SCHEMA = "cs2pro.br.backup-manifest.v1"
WORKER_DIR = "services/cs2-demo-parser"
REQUIRED_COMPONENTS = ("code", "dependencies", "config")
RESTORE_MARKER = ".br-restore-complete.json"
CHUNK = 1024 * 1024
# A restored worker must never reach production: these variables would attach it to the
# real bridge/queue or reuse production credentials.
FORBIDDEN_RESTORE_ENV = ("DEMO_PIPELINE_BRIDGE_URL", "DEMO_PIPELINE_BRIDGE_SECRET", "DEMO_PARSER_TOKEN")
# Values that look like credentials must never appear in a manifest or config snapshot.
SECRET_PATTERNS = (
    re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}"),  # JWT
    re.compile(r"\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{8,}"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
)


# Parses one demo through the production entrypoint (parse_demo_file_isolated) and reports
# two digests: the full output, and a location-independent one. The forensic contract embeds
# the absolute install path of demoparser2 (and digests derived from it), which differs
# between a venv restore and the production image (/usr/local/lib/python3.12/...).
PARSE_PROBE = """
import hashlib, json, sys
from parser_isolated import parse_demo_file_isolated
result = parse_demo_file_isolated(sys.argv[1], 900)
def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), default=str).encode()).hexdigest()
full = digest(result)
forensic = (result.get("raw_evidence") or {}).get("forensic_contract_v2")
if isinstance(forensic, dict):
    for key in ("capability_catalog", "catalog_digest", "capability_inventory_digest",
                "deterministic_digest", "unsigned_contract_digest"):
        forensic.pop(key, None)
print(json.dumps({"sha256": full, "locationIndependentSha256": digest(result),
                  "events": len(result.get("events") or []), "rounds": len(result.get("rounds") or []),
                  "keys": sorted(result)}))
"""


class BackupError(RuntimeError):
    """A failure that must stop the operation; never reported as success."""


# ---------------------------------------------------------------- helpers
def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(CHUNK), b""):
            digest.update(block)
    return digest.hexdigest()


def now_utc() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write_new(path: Path, data: bytes | str) -> None:
    """Atomic create; refuses to overwrite an existing file."""
    if path.exists():
        raise BackupError(f"refusing to overwrite existing file: {path}")
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = data.encode() if isinstance(data, str) else data
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.", suffix=".partial")
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        os.link(tmp, path)  # fails if path appeared meanwhile
    finally:
        os.unlink(tmp)


def write_json_new(path: Path, value: Any) -> None:
    write_new(path, json.dumps(value, indent=2, sort_keys=True) + "\n")


def new_dir(path: Path) -> Path:
    if path.exists():
        raise BackupError(f"refusing to reuse existing directory: {path}")
    path.mkdir(parents=True)
    return path


def run(cmd: list[str], *, cwd: Path | None = None, env: dict[str, str] | None = None,
        timeout: float = 1800) -> str:
    try:
        done = subprocess.run(cmd, cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout)
    except FileNotFoundError as exc:
        raise BackupError(f"missing dependency: {cmd[0]}") from exc
    except subprocess.TimeoutExpired as exc:
        raise BackupError(f"timeout: {' '.join(cmd[:3])}") from exc
    if done.returncode != 0:
        tail = (done.stderr or done.stdout).strip().splitlines()[-5:]
        raise BackupError(f"command failed ({done.returncode}): {' '.join(cmd[:4])}: {' | '.join(tail)}")
    return done.stdout


def scan_for_secrets(text: str, where: str) -> None:
    for pattern in SECRET_PATTERNS:
        if pattern.search(text):
            raise BackupError(f"secret-like value found in {where}; refusing")


def load_json(path: Path) -> Any:
    try:
        return json.loads(path.read_text())
    except FileNotFoundError as exc:
        raise BackupError(f"missing file: {path}") from exc
    except json.JSONDecodeError as exc:
        raise BackupError(f"invalid JSON: {path}: {exc}") from exc


def is_full_sha(value: str) -> bool:
    return bool(re.fullmatch(r"[0-9a-f]{40}", value or ""))


# ---------------------------------------------------------------- code backup
def code_backup(repo: Path, commit: str, out: Path) -> dict[str, Any]:
    if not is_full_sha(commit):
        raise BackupError("commit must be a full 40-hex SHA")
    resolved = run(["git", "rev-parse", "--verify", f"{commit}^{{commit}}"], cwd=repo).strip()
    if resolved != commit:
        raise BackupError("commit does not resolve to itself")
    code_dir = new_dir(out / "code")
    bundle = code_dir / "repository.bundle"
    ref = f"refs/backup/worker-{commit[:12]}"
    # Bundle the full history reachable from the commit under a dedicated ref.
    run(["git", "update-ref", ref, commit], cwd=repo)
    try:
        run(["git", "bundle", "create", str(bundle), ref], cwd=repo)
    finally:
        run(["git", "update-ref", "-d", ref], cwd=repo)
    run(["git", "bundle", "verify", str(bundle)], cwd=repo)
    files = worker_tree_hashes(repo, commit)
    if "Dockerfile" not in files or "requirements.txt" not in files:
        raise BackupError("worker tree incomplete at commit (Dockerfile/requirements.txt missing)")
    manifest = {
        "repository": repository_url(repo),
        "commit": commit,
        "bundleRef": ref,
        "workerDirectory": WORKER_DIR,
        "workerTreeId": run(["git", "rev-parse", f"{commit}:{WORKER_DIR}"], cwd=repo).strip(),
        "files": files,
    }
    write_json_new(code_dir / "code-manifest.json", manifest)
    return manifest


def repository_url(repo: Path) -> str | None:
    """origin URL without any user-info (credentials are never recorded)."""
    done = subprocess.run(["git", "config", "--get", "remote.origin.url"], cwd=repo,
                          capture_output=True, text=True)
    url = done.stdout.strip()
    return re.sub(r"//[^@/]*@", "//", url) or None


def worker_tree_hashes(repo: Path, commit: str) -> dict[str, str]:
    listing = run(["git", "ls-tree", "-r", "-z", commit, "--", WORKER_DIR + "/"], cwd=repo)
    files: dict[str, str] = {}
    for entry in filter(None, listing.split("\0")):
        meta, path = entry.split("\t", 1)
        mode, kind, blob = meta.split()
        if kind != "blob":
            continue
        content = subprocess.run(["git", "cat-file", "blob", blob], cwd=repo, capture_output=True, check=True).stdout
        files[path[len(WORKER_DIR) + 1:]] = hashlib.sha256(content).hexdigest()
    if not files:
        raise BackupError("no worker files at commit")
    return dict(sorted(files.items()))


# ---------------------------------------------------------------- dependency lock
def deps_lock(runtime_path: Path, out: Path, python: str) -> dict[str, Any]:
    runtime = load_json(runtime_path)
    packages: dict[str, str] = runtime.get("packages") or {}
    expected_files: list[str] = runtime.get("wheelFiles") or []
    if not packages or len(expected_files) != len(packages):
        raise BackupError("runtime description incomplete (packages/wheelFiles)")
    deps_dir = new_dir(out / "dependencies")
    wheelhouse = deps_dir / "wheelhouse"
    wheelhouse.mkdir()
    # Exact production wheels: CPython 3.12, linux x86_64 (the base image platform).
    run([python, "-m", "pip", "download", "--no-deps", "--only-binary=:all:", "--dest", str(wheelhouse),
         "--python-version", "3.12", "--implementation", "cp", "--abi", "cp312", "--abi", "abi3", "--abi", "none",
         "--platform", "manylinux_2_28_x86_64", "--platform", "manylinux_2_27_x86_64",
         "--platform", "manylinux_2_24_x86_64", "--platform", "manylinux_2_17_x86_64",
         "--platform", "manylinux2014_x86_64", "--platform", "manylinux_2_5_x86_64",
         "--platform", "manylinux1_x86_64", "--platform", "any",
         *[f"{name}=={version}" for name, version in sorted(packages.items())]], timeout=1800)
    found = sorted(p.name for p in wheelhouse.glob("*.whl"))
    missing = sorted(set(expected_files) - set(found))
    extra = sorted(set(found) - set(expected_files))
    if missing or extra:
        raise BackupError(f"wheelhouse differs from the production build: missing={missing} extra={extra}")
    wheels = {name: sha256_file(wheelhouse / name) for name in found}
    lines = [
        "# Production worker dependency lock (CS2 PRO Backup & Recovery 1.0).",
        f"# Source: Railway build log of deployment {runtime['source']['deployment']} (commit {runtime['commit']}).",
        "# Install with: pip install --no-deps --require-hashes -r this-file",
    ]
    for name, version in sorted(packages.items()):
        wheel = next(f for f in found if f.lower().replace("_", "-").startswith(f"{name.lower()}-{version}-"))
        lines.append(f"{name}=={version} --hash=sha256:{wheels[wheel]}")
    lock_text = "\n".join(lines) + "\n"
    write_new(deps_dir / "requirements.lock.txt", lock_text)
    manifest = {"python": runtime["python"], "baseImage": runtime["baseImage"], "packages": packages,
                "wheels": wheels, "lockSha256": hashlib.sha256(lock_text.encode()).hexdigest()}
    write_json_new(deps_dir / "dependency-manifest.json", manifest)
    return manifest


# ---------------------------------------------------------------- config snapshot
def config_snapshot(config_path: Path, out: Path) -> dict[str, Any]:
    raw = config_path.read_text()
    scan_for_secrets(raw, str(config_path))
    config = load_json(config_path)
    variables = (config.get("service") or {}).get("variables")
    if not isinstance(variables, list) or not variables:
        raise BackupError("config has no variable inventory")
    for variable in variables:
        if not isinstance(variable, dict) or not variable.get("name"):
            raise BackupError("malformed variable entry")
        if variable.get("secret") and "value" in variable:
            raise BackupError(f"secret value present for {variable['name']}; refusing")
    for key in ("build", "deploy", "networking", "source"):
        if key not in (config.get("service") or {}):
            raise BackupError(f"config incomplete: service.{key} missing")
    target = new_dir(out / "config")
    write_new(target / "railway-config.json", raw)
    return {"file": "config/railway-config.json", "variables": len(variables),
            "secretNames": sorted(v["name"] for v in variables if v.get("secret"))}


# ---------------------------------------------------------------- manifest / verify
def artifact_entries(root: Path) -> list[dict[str, Any]]:
    entries = []
    for path in sorted(p for p in root.rglob("*") if p.is_file()):
        rel = path.relative_to(root).as_posix()
        if rel == "backup-manifest.json" or path.name.endswith(".partial"):
            continue
        entries.append({"path": rel, "bytes": path.stat().st_size, "sha256": sha256_file(path)})
    return entries


def build_manifest(out: Path, runtime_path: Path, backup_id: str) -> dict[str, Any]:
    runtime = load_json(runtime_path)
    code = load_json(out / "code" / "code-manifest.json")
    deps = load_json(out / "dependencies" / "dependency-manifest.json")
    config = load_json(out / "config" / "railway-config.json")
    if code["commit"] != runtime["commit"]:
        raise BackupError("code commit differs from the production runtime commit")
    manifest = {
        "schema": SCHEMA,
        "backupId": backup_id,
        "createdAt": now_utc(),
        "commit": code["commit"],
        "repository": code.get("repository"),
        "python": deps["python"],
        "demoparser2": deps["packages"].get("demoparser2"),
        "dependencies": deps["packages"],
        "baseImage": runtime["baseImage"],
        "productionImage": runtime["productionImage"],
        "configuration": {"service": config["service"]["name"], "railwayProject": config["project"]["id"],
                          "valuesCaptured": bool(config.get("valuesCaptured"))},
        "components": {
            "included": ["code", "dependencies", "config"],
            "excluded": {
                "secrets": "values never stored here; see SECRETS_RECOVERY_PROCEDURE.md",
                "database": "Lovable Cloud; no access from this tool",
                "storage": "demos bucket; no access from this tool",
                "productionImage": "lives in the Railway registry; a reproduced image is built by CI",
            },
        },
        "artifacts": artifact_entries(out),
        "validation": {"state": "CREATED_NOT_RESTORED"},
    }
    text = json.dumps(manifest, indent=2, sort_keys=True)
    scan_for_secrets(text, "manifest")
    write_new(out / "backup-manifest.json", text + "\n")
    return manifest


def verify(out: Path) -> dict[str, Any]:
    manifest = load_json(out / "backup-manifest.json")
    problems: list[str] = []
    if manifest.get("schema") != SCHEMA:
        problems.append("schema")
    if not is_full_sha(manifest.get("commit", "")):
        problems.append("commit")
    for component in REQUIRED_COMPONENTS:
        if component not in manifest.get("components", {}).get("included", []):
            problems.append(f"component:{component}")
    listed = {entry["path"]: entry for entry in manifest.get("artifacts", [])}
    if not listed:
        problems.append("artifacts:none")
    for rel, entry in listed.items():
        path = out / rel
        if not path.is_file():
            problems.append(f"missing:{rel}")
        elif path.stat().st_size != entry["bytes"]:
            problems.append(f"size:{rel}")
        elif sha256_file(path) != entry["sha256"]:
            problems.append(f"sha256:{rel}")
    present = {e["path"] for e in artifact_entries(out)}
    for rel in sorted(present - set(listed)):
        problems.append(f"unlisted:{rel}")
    scan_for_secrets((out / "backup-manifest.json").read_text(), "manifest")
    if problems:
        raise BackupError("verify failed: " + ", ".join(problems))
    return {"verified": len(listed), "commit": manifest["commit"]}


# ---------------------------------------------------------------- restore
def restore_code(backup: Path, target: Path) -> dict[str, Any]:
    verify(backup)
    manifest = load_json(backup / "backup-manifest.json")
    code = load_json(backup / "code" / "code-manifest.json")
    if target.exists():
        raise BackupError(f"refusing to restore into existing path: {target}")
    # Restore into a sibling work directory; only a fully verified restore is renamed into
    # place, so an interrupted restore never leaves a directory that looks complete.
    work = target.with_name(target.name + ".partial")
    if work.exists():
        shutil.rmtree(work)
    try:
        work.mkdir(parents=True)
        run(["git", "init", "--quiet"], cwd=work)
        run(["git", "fetch", "--quiet", str(backup / "code" / "repository.bundle"),
             f"{code['bundleRef']}:{code['bundleRef']}"], cwd=work)
        run(["git", "checkout", "--quiet", "--detach", manifest["commit"]], cwd=work)
        head = run(["git", "rev-parse", "HEAD"], cwd=work).strip()
        if head != manifest["commit"]:
            raise BackupError("restored HEAD differs from the manifest commit")
        worker = work / WORKER_DIR
        mismatched = [rel for rel, digest in code["files"].items()
                      if not (worker / rel).is_file() or sha256_file(worker / rel) != digest]
        if mismatched:
            raise BackupError(f"restored worker files differ: {mismatched[:5]}")
        work.rename(target)
    except BaseException:
        shutil.rmtree(work, ignore_errors=True)
        raise
    return {"commit": head, "files": len(code["files"])}


def restore_env(backup: Path, target: Path, python: str) -> dict[str, Any]:
    verify(backup)
    deps = load_json(backup / "dependencies" / "dependency-manifest.json")
    if target.exists():
        raise BackupError(f"refusing to restore into existing path: {target}")
    version = run([python, "-c", "import sys;print('%d.%d'%sys.version_info[:2])"]).strip()
    if version != deps["python"]:
        raise BackupError(f"python {version} differs from manifest {deps['python']}")
    try:
        _install_env(backup, deps, python, target)
        # Written last: a venv without this marker is an interrupted restore.
        write_json_new(target / RESTORE_MARKER, {"backupCommit": load_json(backup / "backup-manifest.json")["commit"],
                                                  "lockSha256": deps["lockSha256"], "completedAt": now_utc()})
    except BaseException:
        shutil.rmtree(target, ignore_errors=True)
        raise
    return {"python": version, "packages": len(deps["packages"])}


def _install_env(backup: Path, deps: dict[str, Any], python: str, target: Path) -> None:
    run([python, "-m", "venv", str(target)])
    pip = str(target / "bin" / "python")
    run([pip, "-m", "pip", "install", "--quiet", "--no-index", "--no-deps", "--require-hashes",
         "--find-links", str(backup / "dependencies" / "wheelhouse"),
         "-r", str(backup / "dependencies" / "requirements.lock.txt")], timeout=1800)
    run([pip, "-m", "pip", "check"])
    listing = json.loads(run([pip, "-m", "pip", "list", "--format=json"]))
    frozen = {item["name"].lower().replace("_", "-"): item["version"] for item in listing}
    expected = {k.lower(): v for k, v in deps["packages"].items()}
    differences = {k: (v, frozen.get(k)) for k, v in expected.items() if frozen.get(k) != v}
    unexpected = sorted(set(frozen) - set(expected) - {"pip", "setuptools", "wheel"})
    if differences or unexpected:
        raise BackupError(f"restored environment differs: {differences} unexpected={unexpected}")


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def http_json(url: str, token: str | None = None, timeout: float = 10) -> tuple[int, Any]:
    request = urllib.request.Request(url, headers={"Authorization": f"Bearer {token}"} if token else {})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as exc:
        return exc.code, None


def restore_validate(backup: Path, code_root: Path, venv: Path, demo: Path | None,
                     report_path: Path) -> dict[str, Any]:
    for name in FORBIDDEN_RESTORE_ENV:
        if os.environ.get(name):
            raise BackupError(f"{name} is set in this shell; a restored worker must not reach production")
    verify(backup)
    manifest = load_json(backup / "backup-manifest.json")
    commit = manifest["commit"]
    if not (venv / RESTORE_MARKER).is_file():
        raise BackupError("environment restore is incomplete (no completion marker)")
    if run(["git", "rev-parse", "HEAD"], cwd=code_root).strip() != commit:
        raise BackupError("restored code is not at the backup commit")
    worker = code_root / WORKER_DIR
    python = str(venv / "bin" / "python")
    timings: dict[str, float] = {}
    # Same build identity file the Dockerfile writes (commit from the restored HEAD).
    # Written for the run only and removed afterwards, so the restored tree stays identical
    # to the commit (the worker's own tests expect no embedded identity outside an image).
    build_info = worker / "BUILD_INFO.json"
    created_build_info = not build_info.exists()
    if created_build_info:
        build_info.write_text(json.dumps({"commit": commit, "source": "build-arg"}))
    token = secrets.token_urlsafe(32)  # test-only, never a production secret
    port = free_port()
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": os.environ.get("HOME", "/tmp"),
           "ENVIRONMENT": "production", "PARSER_TOKEN": token, "PARSER_REVISION": f"git:{commit}",
           "PARSER_BUILD_REVISION": f"git:{commit}", "TMPDIR": tempfile.mkdtemp(prefix="br-worker-")}
    started = time.monotonic()
    proc = subprocess.Popen([python, "-m", "uvicorn", "app:app", "--host", "127.0.0.1", "--port", str(port)],
                            cwd=worker, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                            start_new_session=True)
    base = f"http://127.0.0.1:{port}"
    report: dict[str, Any] = {"commit": commit, "startedAt": now_utc(), "checks": {}}
    try:
        while True:
            if proc.poll() is not None:
                raise BackupError("restored worker exited during startup")
            try:
                status, _ = http_json(base + "/health", timeout=2)
                if status == 200:
                    break
            except (urllib.error.URLError, ConnectionError, TimeoutError):
                pass
            if time.monotonic() - started > 60:
                raise BackupError("restored worker did not become healthy in 60 s")
            time.sleep(0.25)
        timings["startToHealthySeconds"] = round(time.monotonic() - started, 2)
        status, version = http_json(base + "/version")
        report["checks"]["version"] = {"status": status, "body": version}
        embedded = ((version or {}).get("build") or {})
        if status != 200 or embedded.get("declared_revision_matches") is not True:
            raise BackupError("/version does not confirm the restored build identity")
        status, _ = http_json(base + "/v1/runtime/preflight")
        report["checks"]["preflightWithoutToken"] = status
        if status not in (401, 403):
            raise BackupError("preflight without a token was not refused")
        status, preflight = http_json(base + "/v1/runtime/preflight", token=token, timeout=60)
        report["checks"]["preflight"] = {"status": status, "body": preflight}
        if status != 200:
            raise BackupError("preflight with the test token failed")
        report["checks"]["health"] = 200
    finally:
        os.killpg(proc.pid, signal.SIGTERM)
        try:
            proc.wait(timeout=15)
        except subprocess.TimeoutExpired:
            os.killpg(proc.pid, signal.SIGKILL)
        shutil.rmtree(env["TMPDIR"], ignore_errors=True)
        if created_build_info:
            build_info.unlink(missing_ok=True)
    if demo is not None:
        t0 = time.monotonic()
        code = PARSE_PROBE
        out = run([python, "-c", code, str(demo)], cwd=worker,
                  env={"PATH": env["PATH"], "HOME": env["HOME"]}, timeout=1200)
        timings["parseSeconds"] = round(time.monotonic() - t0, 2)
        report["checks"]["parse"] = json.loads(out.strip().splitlines()[-1])
        report["checks"]["parse"]["demoBytes"] = demo.stat().st_size
        report["checks"]["parse"]["demoSha256"] = sha256_file(demo)
    report["timings"] = timings
    report["result"] = "PASS"
    write_json_new(report_path, report)
    return report


# ---------------------------------------------------------------- CLI
def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("code-backup"); c.add_argument("--repo", type=Path, default=Path("."))
    c.add_argument("--commit", required=True); c.add_argument("--out", type=Path, required=True)
    d = sub.add_parser("deps-lock"); d.add_argument("--runtime", type=Path, required=True)
    d.add_argument("--out", type=Path, required=True); d.add_argument("--python", default=sys.executable)
    s = sub.add_parser("config-snapshot"); s.add_argument("--config", type=Path, required=True)
    s.add_argument("--out", type=Path, required=True)
    m = sub.add_parser("manifest"); m.add_argument("--out", type=Path, required=True)
    m.add_argument("--runtime", type=Path, required=True); m.add_argument("--backup-id", required=True)
    v = sub.add_parser("verify"); v.add_argument("--backup", type=Path, required=True)
    rc = sub.add_parser("restore-code"); rc.add_argument("--backup", type=Path, required=True)
    rc.add_argument("--target", type=Path, required=True)
    re_ = sub.add_parser("restore-env"); re_.add_argument("--backup", type=Path, required=True)
    re_.add_argument("--target", type=Path, required=True); re_.add_argument("--python", default="python3.12")
    rv = sub.add_parser("restore-validate"); rv.add_argument("--backup", type=Path, required=True)
    rv.add_argument("--code", type=Path, required=True); rv.add_argument("--venv", type=Path, required=True)
    rv.add_argument("--demo", type=Path); rv.add_argument("--report", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        if args.cmd == "code-backup":
            result: Any = code_backup(args.repo, args.commit, args.out)
            result = {"commit": result["commit"], "files": len(result["files"])}
        elif args.cmd == "deps-lock":
            result = deps_lock(args.runtime, args.out, args.python)
            result = {"packages": len(result["packages"]), "lockSha256": result["lockSha256"]}
        elif args.cmd == "config-snapshot":
            result = config_snapshot(args.config, args.out)
        elif args.cmd == "manifest":
            result = build_manifest(args.out, args.runtime, args.backup_id)
            result = {"artifacts": len(result["artifacts"]), "commit": result["commit"]}
        elif args.cmd == "verify":
            result = verify(args.backup)
        elif args.cmd == "restore-code":
            result = restore_code(args.backup, args.target)
        elif args.cmd == "restore-env":
            result = restore_env(args.backup, args.target, args.python)
        else:
            result = restore_validate(args.backup, args.code, args.venv, args.demo, args.report)
            result = {"result": result["result"], "timings": result["timings"]}
    except (BackupError, OSError) as exc:
        # Storage unavailable, permission denied, disk full: reported, never treated as done.
        print(json.dumps({"ok": False, "command": args.cmd, "error": f"{type(exc).__name__}: {exc}"}),
              file=sys.stderr)
        return 1
    print(json.dumps({"ok": True, "command": args.cmd, **result}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
