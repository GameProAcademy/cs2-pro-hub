"""Server Parser 2.0 — the worker builds from a complete, hash-pinned dependency lock.

The lock (requirements.lock.txt) is the 30-distribution set of the R5.8.32 production build
(Railway c372485e, PR #619). The optimized code paths in parser.py are proven only for its
versions of demoparser2, pandas and numpy, so the lock, requirements.txt, the version gate in
parser.py and the Dockerfile must agree.
"""
from __future__ import annotations

import hashlib
import importlib.metadata as metadata
import re
from pathlib import Path

import parser as parser_module

ROOT = Path(__file__).resolve().parents[1]
PIN = re.compile(r"^([A-Za-z0-9_.-]+)(?:\[[^]]*\])?==([^\s;]+)", re.M)
LOCK_SHA256 = "2a34a9e833ede42a574c894d8486d24844faa8afaeb1bc935de260d67d448d69"
BASE_IMAGE = "docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b"


def _normalize(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def _pins(name: str) -> dict[str, str]:
    return {_normalize(a): b for a, b in PIN.findall((ROOT / name).read_text())}


def test_lock_is_the_approved_file() -> None:
    assert hashlib.sha256((ROOT / "requirements.lock.txt").read_bytes()).hexdigest() == LOCK_SHA256


def test_every_lock_line_is_pinned_with_one_sha256() -> None:
    lines = [line for line in (ROOT / "requirements.lock.txt").read_text().splitlines() if line and not line.startswith("#")]
    assert len(lines) == 30
    for line in lines:
        assert re.fullmatch(r"[A-Za-z0-9_.-]+==[^\s]+ --hash=sha256:[0-9a-f]{64}", line), line


def test_requirements_pins_are_the_locked_versions() -> None:
    lock = _pins("requirements.lock.txt")
    for name, version in _pins("requirements.txt").items():
        assert lock.get(name) == version, name


def test_version_gate_matches_the_lock() -> None:
    lock = _pins("requirements.lock.txt")
    for name, version in parser_module._PROVEN_DEPENDENCY_VERSIONS.items():
        assert lock[_normalize(name)] == version, name


def test_installed_environment_is_the_lock() -> None:
    lock = _pins("requirements.lock.txt")
    installed = {_normalize(dist.metadata["Name"]): dist.version for dist in metadata.distributions()}
    assert {name: installed.get(name) for name in lock} == lock


def test_dockerfile_installs_only_the_lock_on_a_pinned_base() -> None:
    dockerfile = (ROOT / "Dockerfile").read_text()
    assert f"FROM {BASE_IMAGE}\n" in dockerfile
    assert "pip install --no-cache-dir --no-deps --require-hashes -r requirements.lock.txt" in dockerfile
    assert "&& pip check" in dockerfile
    assert "lock verified:" in dockerfile
    assert "-r requirements.txt" not in dockerfile
