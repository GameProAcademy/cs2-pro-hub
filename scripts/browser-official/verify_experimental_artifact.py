"""Browser Parser (EXPERIMENTAL) — fail-closed provenance and separation gate.

Runs after two CI builds of the browser-official variant
(build_demoparser2_wasm_0422.py --variant browser-official). Passes only if:

1. provenance: both builds are byte-identical to each other and to the committed files in
   scripts/browser-official/artifact/demoparser2-0.42.2/, whose manifest declares the same
   sizes/SHA-256, the pinned upstream tag/commit and toolchain (same rules as the P1.1
   verifier, applied to this directory);
2. code <-> artifact: the manifest names variant "browser-official" and records, for every
   patch source (p3_official_frames.rs, stream_core/*.rs), the SHA-256 of the file in this
   checkout, so the artifact matches the reviewed source;
3. pins: browserOfficial.constants.ts pins exactly these bytes (glue, WASM, size);
4. separation: the production artifact (public/client-parser/demoparser2/0.42.2) is a
   different file, exposes none of the experimental exports, and its manifest is not the
   browser-official variant; the experimental artifact is never under public/.

Prints one JSON decision line. It reads files only; it never receives a demo or a secret.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import sys

REPO = pathlib.Path(__file__).resolve().parents[2]
EXPERIMENTAL = REPO / "scripts/browser-official/artifact/demoparser2-0.42.2"
PRODUCTION = REPO / "public/client-parser/demoparser2/0.42.2"
CONSTANTS = REPO / "src/lib/browser-official/browserOfficial.constants.ts"
P3_SOURCE = REPO / "scripts/client-parser/p3_official_frames.rs"
STREAM_DIR = REPO / "scripts/client-parser/stream_core"
EXPERIMENTAL_MARKERS = (
    "parseEventFrame", "parseTicksFrame", "parseGrenadesFrame", "parsePlayerInfoFrame",
    "parseEventFramesBin", "parseTicksFrameBin", "Stream = function", "streamStats",
)


def sha(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--build", action="append", default=[])
    options = parser.parse_args()
    problems: list[str] = []

    # 1. provenance (reuses the P1.1 verifier unchanged, on the experimental directory)
    cmd = [sys.executable, str(REPO / "scripts/client-parser/verify_demoparser2_wasm_0422.py"),
           "--committed", str(EXPERIMENTAL)]
    for build in options.build:
        cmd += ["--build", build]
    if len(options.build) < 2:
        problems.append("two_builds_required")
    proc = subprocess.run(cmd, capture_output=True, text=True)
    try:
        provenance = json.loads(proc.stdout.strip().splitlines()[-1])
    except (IndexError, ValueError):
        provenance = {"status": "FAIL", "problems": ["verifier_output"]}
    if proc.returncode != 0 or provenance.get("status") != "PASS":
        problems += [f"provenance:{p}" for p in provenance.get("problems", ["failed"])]

    # 2. code <-> artifact
    manifest = json.loads((EXPERIMENTAL / "artifact-manifest.json").read_text())
    if manifest.get("variant") != "browser-official":
        problems.append("manifest_variant")
    patches = manifest.get("patches") or {}
    if (patches.get("p3Wrapper") or {}).get("sourceSha256") != sha(P3_SOURCE):
        problems.append("manifest_p3_source_sha256")
    declared = (patches.get("streamCore") or {}).get("sourceSha256") or {}
    for path in sorted(STREAM_DIR.glob("*.rs")):
        if declared.get(path.name) != sha(path):
            problems.append(f"manifest_stream_source_sha256:{path.name}")
    if set(declared) != {p.name for p in STREAM_DIR.glob("*.rs")}:
        problems.append("manifest_stream_source_set")

    # 3. pins
    constants = CONSTANTS.read_text()

    def pinned(name: str) -> str | None:
        m = re.search(rf'export const {name} =\s*"([0-9a-f]{{64}})"', constants)
        return m.group(1) if m else None

    glue, wasm = EXPERIMENTAL / "demoparser2.js", EXPERIMENTAL / "demoparser2_bg.wasm"
    if pinned("BROWSER_OFFICIAL_BINDING_SHA256") != sha(glue):
        problems.append("pin_binding")
    if pinned("BROWSER_OFFICIAL_WASM_SHA256") != sha(wasm):
        problems.append("pin_wasm")
    size = re.search(r"BROWSER_OFFICIAL_WASM_BYTES = ([0-9_]+) as const", constants)
    if not size or int(size.group(1).replace("_", "")) != wasm.stat().st_size:
        problems.append("pin_wasm_bytes")

    # 4. separation
    prod_glue, prod_wasm = PRODUCTION / "demoparser2.js", PRODUCTION / "demoparser2_bg.wasm"
    if sha(prod_wasm) == sha(wasm) or sha(prod_glue) == sha(glue):
        problems.append("production_equals_experimental")
    prod_text = prod_glue.read_text()
    leaked = [m for m in EXPERIMENTAL_MARKERS if m in prod_text]
    if leaked:
        problems.append("production_has_experimental_exports:" + ",".join(leaked))
    prod_manifest = json.loads((PRODUCTION / "artifact-manifest.json").read_text())
    if prod_manifest.get("variant") == "browser-official" or "p3Wrapper" in (prod_manifest.get("patches") or {}):
        problems.append("production_manifest_is_experimental")
    in_public = [str(p.relative_to(REPO)) for p in (REPO / "public").rglob("*.wasm")
                 if p.is_file() and sha(p) == sha(wasm)]
    if in_public:
        problems.append("experimental_artifact_in_public:" + ",".join(in_public))

    decision = {
        "status": "PASS" if not problems else "FAIL",
        "experimental": {"glue": sha(glue), "wasm": sha(wasm), "bytes": wasm.stat().st_size},
        "production": {"glue": sha(prod_glue), "wasm": sha(prod_wasm)},
        "provenance": provenance.get("status"),
        "problems": problems,
    }
    print(json.dumps(decision, sort_keys=True))
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
