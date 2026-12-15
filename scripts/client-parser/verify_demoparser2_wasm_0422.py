#!/usr/bin/env python3
"""P1.1 — fail-closed provenance check for the committed browser WASM artifact.

Passes only if every given build directory contains byte-identical demoparser2.js and
demoparser2_bg.wasm, those bytes equal the committed files, and the committed
artifact-manifest.json declares exactly those sizes and SHA-256 values together with
the pinned upstream identity and toolchain. Prints one JSON decision line.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import sys

FILES = ("demoparser2.js", "demoparser2_bg.wasm")
UPSTREAM_COMMIT = "dd71c09b32fb7ada7597bd83390a2ec3d3cd3812"
UPSTREAM_TAG = "v0.42.2"
TOOLCHAIN = {"rustc": "1.91.1", "wasm-pack": "0.13.1", "wasm-bindgen": "0.2.100"}


def digest(path: pathlib.Path) -> dict[str, object]:
    data = path.read_bytes()
    return {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="append", default=[])
    parser.add_argument("--committed", required=True)
    options = parser.parse_args()
    problems: list[str] = []
    committed = pathlib.Path(options.committed)
    observed: dict[str, dict[str, object]] = {}
    for name in FILES:
        target = committed / name
        if not target.is_file():
            problems.append(f"committed_missing:{name}")
            continue
        observed[name] = digest(target)
    builds = []
    for directory in options.build:
        entry = {}
        for name in FILES:
            target = pathlib.Path(directory) / name
            if not target.is_file():
                problems.append(f"build_missing:{directory}:{name}")
                continue
            entry[name] = digest(target)
        builds.append(entry)
    for index, entry in enumerate(builds):
        for name in FILES:
            if name in entry and builds[0].get(name) != entry[name]:
                problems.append(f"builds_not_reproducible:{name}:build{index + 1}")
            if name in entry and observed.get(name) != entry[name]:
                problems.append(f"committed_differs_from_build:{name}:build{index + 1}")
    manifest_path = committed / "artifact-manifest.json"
    if not manifest_path.is_file():
        problems.append("manifest_missing")
    else:
        manifest = json.loads(manifest_path.read_text())
        if manifest.get("sourceCommit") != UPSTREAM_COMMIT or manifest.get("sourceTag") != UPSTREAM_TAG:
            problems.append("manifest_upstream_identity")
        if manifest.get("toolchain") != TOOLCHAIN:
            problems.append("manifest_toolchain")
        for key, name in (("binding", "demoparser2.js"), ("wasm", "demoparser2_bg.wasm")):
            declared = manifest.get(key) or {}
            if name in observed and (
                declared.get("bytes") != observed[name]["bytes"]
                or declared.get("sha256") != observed[name]["sha256"]
            ):
                problems.append(f"manifest_hash_mismatch:{name}")
    decision = {
        "status": "PASS" if not problems else "FAIL",
        "committed": observed,
        "builds": builds,
        "problems": problems,
    }
    print(json.dumps(decision, sort_keys=True))
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
