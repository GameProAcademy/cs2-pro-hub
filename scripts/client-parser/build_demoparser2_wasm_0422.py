#!/usr/bin/env python3
"""P1.1 — pinned, hermetic build of the browser demoparser2 WASM artifact (v0.42.2).

What this script guarantees, and what it does not:

* Source: upstream https://github.com/LaihoE/demoparser at the exact commit of tag
  v0.42.2 (``dd71c09b...``). Both the checked-out commit and the tag object are
  verified before anything is built; a moved tag or a different commit fails closed.
* Patches: exactly ``scripts/a91/wasm_patches.apply_all`` (the A9.1 recipe that was
  executed on the real 473,748,061-byte demo). Those patches make the build hermetic:
  the generated protobuf sources committed upstream are used byte for byte and the
  build scripts that would clone GameTracking-CS2 HEAD and invoke protoc become no-ops.
* Toolchain: rustc, wasm-pack and wasm-bindgen versions are checked against the pins
  below. A mismatch fails closed unless ``--allow-unpinned-toolchain`` is passed, and
  then the output is marked ``UNPINNED_LOCAL_BUILD`` and must never be committed.
* Dependencies: ``cargo --locked`` against the upstream ``src/wasm/Cargo.lock``.
* Paths: the source and cargo-home prefixes are remapped so the build directory does
  not leak into the binary.

Bit-for-bit reproducibility is claimed only for what CI demonstrates: two CI builds
with the pinned toolchain producing the same SHA-256 as the committed artifact.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts" / "a91"))
import wasm_patches  # noqa: E402

REPOSITORY = "https://github.com/LaihoE/demoparser.git"
UPSTREAM_TAG = "v0.42.2"
UPSTREAM_COMMIT = "dd71c09b32fb7ada7597bd83390a2ec3d3cd3812"
PINS = {
    "rustc": "1.91.1",
    "wasm-pack": "0.13.1",
    "wasm-bindgen": "0.2.100",
}
REQUIRED_EXPORTS = (
    "parseHeader",
    "listGameEvents",
    "listUpdatedFields",
    "parseEvents",
    "parseGrenadesColumns",
    "parseTicks",
)


def apply_p11_wrapper_patches(work: pathlib.Path) -> dict[str, object]:
    """P1.1 F12: make the WASM `listUpdatedFields` wrapper return what Python
    `list_updated_fields` returns (the parser core is not touched).

    Upstream v0.42.2 wrapper (src/wasm/src/lib.rs) builds ParserInputs with
    `parse_ents: false` and returns `output.game_events_counter` (the game-event names,
    i.e. the same items as listGameEvents). The Python wrapper (src/python/src/lib.rs,
    `list_updated_fields`) uses `parse_ents: true` and returns `output.uniq_prop_names`.
    These two exact edits align the WASM wrapper with the Python one. Fail closed if the
    pinned text is not found exactly once inside listUpdatedFields.
    """
    source_path = work / "src" / "wasm" / "src" / "lib.rs"
    source = source_path.read_text()
    start = source.find("pub fn listUpdatedFields(")
    end = source.find("#[wasm_bindgen]", start)
    if start < 0 or end < 0:
        raise RuntimeError("p11_list_updated_fields_not_found")
    body = source[start:end]
    edits = (
        ("        parse_ents: false,\n", "        parse_ents: true,\n"),
        (
            "    let v = Vec::from_iter(output.game_events_counter.iter());\n",
            "    let v = output.uniq_prop_names.clone();\n",
        ),
    )
    for old, new in edits:
        if body.count(old) != 1:
            raise RuntimeError(f"p11_wrapper_patch_target_mismatch:{old.strip()}")
        body = body.replace(old, new, 1)
    source_path.write_text(source[:start] + body + source[end:])
    return {
        "listUpdatedFieldsMirrorsPython": True,
        "listUpdatedFieldsEdits": ["parse_ents: false -> true", "game_events_counter -> uniq_prop_names"],
        "parserCoreTouched": False,
    }


def run(*args: str, cwd: pathlib.Path | None = None, env: dict[str, str] | None = None) -> str:
    print("+", " ".join(args), flush=True)
    return subprocess.run(
        args, cwd=cwd, env=env, check=True, text=True, stdout=subprocess.PIPE
    ).stdout.strip()


def sha256(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def tool_version(command: list[str], pattern: str) -> str | None:
    try:
        output = subprocess.run(command, check=True, text=True, stdout=subprocess.PIPE).stdout
    except (OSError, subprocess.CalledProcessError):
        return None
    match = re.search(pattern, output)
    return match.group(1) if match else None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--work-dir", default="/tmp/cs2pro-demoparser-0422")
    parser.add_argument("--out-dir", required=True)
    parser.add_argument("--allow-unpinned-toolchain", action="store_true")
    options = parser.parse_args()

    tools = {
        "rustc": tool_version(["rustc", "--version"], r"rustc (\d+\.\d+\.\d+)"),
        "wasm-pack": tool_version(["wasm-pack", "--version"], r"wasm-pack (\d+\.\d+\.\d+)"),
        "wasm-bindgen": tool_version(["wasm-bindgen", "--version"], r"wasm-bindgen (\d+\.\d+\.\d+)"),
    }
    mismatched = {name: value for name, value in tools.items() if value != PINS[name]}
    if mismatched and not options.allow_unpinned_toolchain:
        print(json.dumps({"status": "BLOCKED", "reason": "toolchain_not_pinned", "observed": tools, "pins": PINS}))
        return 1

    work = pathlib.Path(options.work_dir).resolve()
    out = pathlib.Path(options.out_dir).resolve()
    shutil.rmtree(work, ignore_errors=True)
    run("git", "clone", "--quiet", "--filter=blob:none", REPOSITORY, str(work))
    run("git", "checkout", "--quiet", "--detach", UPSTREAM_COMMIT, cwd=work)
    head = run("git", "rev-parse", "HEAD", cwd=work)
    tag_commit = run("git", "rev-list", "-n", "1", UPSTREAM_TAG, cwd=work)
    if head != UPSTREAM_COMMIT or tag_commit != UPSTREAM_COMMIT:
        print(json.dumps({"status": "BLOCKED", "reason": "upstream_identity_mismatch", "head": head, "tag": tag_commit}))
        return 1

    patches = wasm_patches.apply_all(work)
    if patches.get("gametrackingNetworkRequired") is not False or patches.get("protocRequired") is not False:
        print(json.dumps({"status": "BLOCKED", "reason": "build_not_hermetic", "patches": patches}))
        return 1
    patches = {**patches, "p11Wrapper": apply_p11_wrapper_patches(work)}

    cargo_home = pathlib.Path(os.environ.get("CARGO_HOME", pathlib.Path.home() / ".cargo")).resolve()
    rustflags = [
        "-C", "link-arg=-z", "-C", "link-arg=stack-size=8388608",
        f"--remap-path-prefix={work}=/demoparser",
        f"--remap-path-prefix={cargo_home}=/cargo",
    ]
    config = work / ".cargo" / "config.toml"
    config.parent.mkdir(parents=True, exist_ok=True)
    config.write_text(
        "[target.wasm32-unknown-unknown]\nrustflags = " + json.dumps(rustflags) + "\n"
    )

    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    env = dict(os.environ, SOURCE_DATE_EPOCH="0", CARGO_INCREMENTAL="0")
    run(
        "wasm-pack", "build", "src/wasm", "--target", "no-modules", "--release",
        "--out-dir", str(out), "--mode", "no-install", "--", "--locked",
        cwd=work, env=env,
    )
    binding = out / "demoparser2.js"
    wasm = out / "demoparser2_bg.wasm"
    text = binding.read_text()
    missing = [name for name in REQUIRED_EXPORTS if f"__exports.{name} = function" not in text]
    if missing:
        print(json.dumps({"status": "BLOCKED", "reason": "required_export_missing", "missing": missing}))
        return 1
    shutil.copyfile(work / "LICENSE", out / "LICENSE") if (work / "LICENSE").is_file() else None
    for extra in (".gitignore", "package.json", "demoparser2.d.ts", "demoparser2_bg.wasm.d.ts"):
        (out / extra).unlink(missing_ok=True)

    report = {
        "status": "BUILT" if not mismatched else "UNPINNED_LOCAL_BUILD",
        "upstream": {"repository": REPOSITORY, "tag": UPSTREAM_TAG, "commit": UPSTREAM_COMMIT},
        "patches": patches,
        "toolchain": tools,
        "pins": PINS,
        "rustflags": ["-C link-arg=-z", "-C link-arg=stack-size=8388608", "--remap-path-prefix <src>=/demoparser", "--remap-path-prefix <cargo>=/cargo"],
        "command": "wasm-pack build src/wasm --target no-modules --release --mode no-install -- --locked",
        "binding": {"file": "demoparser2.js", "bytes": binding.stat().st_size, "sha256": sha256(binding)},
        "wasm": {"file": "demoparser2_bg.wasm", "bytes": wasm.stat().st_size, "sha256": sha256(wasm)},
    }
    (out / "build-report.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
