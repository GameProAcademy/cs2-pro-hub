#!/usr/bin/env python3
"""Writes lab/parser-lab/engine_a/MANIFEST.json: the identity of the official engine clone.

usage: make_manifest.py [--check]

- sourceCommit / sourceDeployment: the production deployment the clone reproduces (Railway
  deployment c372485e…, commit 4f7466ec…, read-only evidence).
- files: SHA-256 of every copied official module (byte-identical to the commit; verified by
  tests/test_engine_a_clone.py against `git show <commit>:services/cs2-demo-parser/<file>`).
- cloneDigest: SHA-256 over the official files, the engine A runner and the shared digest
  module, so any change of the clone changes its identity.
- python / packages: the exact production environment (base image digest, Python 3.12.16,
  requirements.lock.txt = the packages Railway resolved for that deployment).
- browserPins: the pins of engine B (WASM, glue, Pyodide), read from the repository constants.
With --check the file is recomputed and compared (CI provenance test).
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path

LAB = Path(__file__).resolve().parents[1]
REPO = LAB.parents[1]
SOURCE_COMMIT = "4f7466ec448ed5736ca337224890cd56aae10b85"
SOURCE_DEPLOYMENT = "c372485e-b6b4-4209-8c6b-c4d16678b52d"
BASE_IMAGE = "docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b"
RUNNER = REPO / "src/lib/browser-official/python/cs2pro_browser_runner.py"
CONSTANTS = REPO / "src/lib/browser-official/browserOfficial.constants.ts"


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build() -> dict:
    official = LAB / "engine_a" / "official"
    files = {p.name: sha(p) for p in sorted(official.iterdir()) if p.is_file()}
    extra = {"engine_a/run_engine_a.py": sha(LAB / "engine_a" / "run_engine_a.py"),
             "src/lib/browser-official/python/cs2pro_browser_runner.py": sha(RUNNER)}
    lines = [f"official/{k}:{v}" for k, v in files.items()] + [f"{k}:{v}" for k, v in sorted(extra.items())]
    clone = hashlib.sha256("\n".join(lines).encode()).hexdigest()
    text = CONSTANTS.read_text()

    def const(name: str) -> str | None:
        m = re.search(rf"export const {name}\s*=\s*\n?\s*\"([^\"]+)\"", text)
        return m.group(1) if m else None

    packages = [line.strip() for line in (LAB / "requirements.lock.txt").read_text().splitlines() if line.strip()]
    return {
        "schema": "cs2pro.parser-lab-engine-a-manifest/1",
        "label": "CS2 PRO PARSER LAB — OFFICIAL ENGINE CLONE",
        "sourceRepo": "GameProAcademy/cs2-pro-hub",
        "sourceDirectory": "services/cs2-demo-parser",
        "sourceCommit": SOURCE_COMMIT,
        "sourceDeployment": SOURCE_DEPLOYMENT,
        "files": files,
        "labFiles": extra,
        "cloneDigest": clone,
        "python": {"version": "3.12.16", "baseImage": BASE_IMAGE},
        "packages": packages,
        "demoparser2": "0.42.2 (native wheel, PyPI)",
        "processing": {"boundary": "parser_isolated.parse_demo_file_isolated (official child process)",
                       "evidence": "raw_evidence.prepare_evidence", "hot": "hot_payload.build_hot_payload",
                       "uploadId": "browser-local (placeholder shared with engine B)"},
        "browserPins": {
            "wasmSha256": const("BROWSER_OFFICIAL_WASM_SHA256"),
            "bindingSha256": const("BROWSER_OFFICIAL_BINDING_SHA256"),
            "pyodideVersion": const("PYODIDE_VERSION"),
            "pyodideHeapCapPatchSha256": const("PYODIDE_ASM_HEAP_CAP_SHA256"),
        },
    }


def main() -> int:
    target = LAB / "engine_a" / "MANIFEST.json"
    doc = build()
    text = json.dumps(doc, indent=1, sort_keys=True) + "\n"
    if "--check" in sys.argv:
        if not target.exists() or target.read_text() != text:
            print("MANIFEST.json is stale: run lab/parser-lab/tools/make_manifest.py", file=sys.stderr)
            return 1
        print("manifest OK", doc["cloneDigest"])
        return 0
    target.write_text(text)
    print(doc["cloneDigest"])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
