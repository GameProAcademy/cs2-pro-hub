#!/usr/bin/env python3
"""Fail unless the running interpreter holds exactly the parser worker lock (Server Parser 2.0).

Every distribution of ``services/cs2-demo-parser/requirements.lock.txt`` must be installed at the
locked version, and every pin of ``requirements.txt`` must be the locked one. ``--allow-extra``
tolerates additional distributions (test tooling such as pytest) but never a different version of
a locked one; without it, anything beyond the lock and pip/setuptools/wheel fails.

The production image runs the same check inline in its Dockerfile without ``--allow-extra``.
"""
from __future__ import annotations

import argparse
import importlib.metadata as metadata
import os
import re
import sys
from pathlib import Path

# PARSER_LOCK_SERVICE_DIR lets CI run this file inside the production image against a read-only mount.
SERVICE = Path(os.environ.get("PARSER_LOCK_SERVICE_DIR") or Path(__file__).resolve().parents[2] / "services" / "cs2-demo-parser")
PIN = re.compile(r"^([A-Za-z0-9_.-]+)(?:\[[^]]*\])?==([^\s;]+)", re.M)
BASE_TOOLS = {"pip", "setuptools", "wheel"}
LOCKED_DISTRIBUTIONS = 30


def normalize(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def pins(path: Path) -> dict[str, str]:
    return {normalize(name): version for name, version in PIN.findall(path.read_text())}


def problems(lock: dict[str, str], requirements: dict[str, str], installed: dict[str, str], allow_extra: bool) -> list[str]:
    found: list[str] = []
    if len(lock) != LOCKED_DISTRIBUTIONS:
        found.append(f"lock has {len(lock)} distributions, expected {LOCKED_DISTRIBUTIONS}")
    for name, version in sorted(lock.items()):
        if installed.get(name) != version:
            found.append(f"{name}: installed {installed.get(name)!r}, locked {version!r}")
    for name, version in sorted(requirements.items()):
        if lock.get(name) != version:
            found.append(f"requirements.txt pins {name}=={version}, lock has {lock.get(name)!r}")
    if not allow_extra:
        for name in sorted(set(installed) - set(lock) - BASE_TOOLS):
            found.append(f"{name}: installed but not in the lock")
    return found


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--allow-extra", action="store_true", help="tolerate distributions outside the lock (test tooling)")
    args = parser.parse_args(argv)
    lock = pins(SERVICE / "requirements.lock.txt")
    requirements = pins(SERVICE / "requirements.txt")
    installed = {normalize(dist.metadata["Name"]): dist.version for dist in metadata.distributions()}
    found = problems(lock, requirements, installed, args.allow_extra)
    if found:
        print("PARSER_LOCK_MISMATCH", file=sys.stderr)
        for line in found:
            print(f"  {line}", file=sys.stderr)
        return 1
    print(f"parser lock verified: {len(lock)} distributions at the locked versions (python {sys.version.split()[0]})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
