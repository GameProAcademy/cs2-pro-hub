#!/usr/bin/env python3
"""Fail-closed check of the lab frontend bundle: every Pyodide runtime file, every wheel and
the experimental demoparser2 artifact copied next to the page must match the SHA-256 pins of
src/lib/browser-official/browserOfficial.constants.ts (the Worker checks them again at runtime).

usage: verify_frontend_assets.py <repo_root> <frontend_dist>
"""
from __future__ import annotations

import hashlib
import re
import sys
from pathlib import Path


def main(argv: list[str]) -> int:
    repo, dist = Path(argv[1]), Path(argv[2])
    text = (repo / "src/lib/browser-official/browserOfficial.constants.ts").read_text()
    pins = dict(re.findall(r'file:\s*"([^"]+)",\s*sha256:\s*"([0-9a-f]{64})"', text))
    wasm = re.search(r'BROWSER_OFFICIAL_WASM_SHA256\s*=\s*"([0-9a-f]{64})"', text).group(1)
    glue = re.search(r'BROWSER_OFFICIAL_BINDING_SHA256\s*=\s*"([0-9a-f]{64})"', text).group(1)
    version = re.search(r'PYODIDE_VERSION\s*=\s*"([^"]+)"', text).group(1)
    expected = {f"client-parser/pyodide/{version}/{name}": sha for name, sha in pins.items()}
    expected["browser-official/demoparser2/0.42.2/demoparser2_bg.wasm"] = wasm
    expected["browser-official/demoparser2/0.42.2/demoparser2.js"] = glue
    bad = []
    for rel, sha in sorted(expected.items()):
        path = dist / rel
        got = hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else "missing"
        if got != sha:
            bad.append(f"{rel}: {got[:12]} != {sha[:12]}")
    if bad or len(expected) < 8:
        print("frontend assets do not match the pins:\n  " + "\n  ".join(bad or ["too few pins found"]))
        return 1
    print(f"frontend assets OK ({len(expected)} pinned files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
