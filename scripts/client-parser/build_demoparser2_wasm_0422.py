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
    "parseGrenadesColumnsCompact",
    "parseTicks",
)

# Browser-official variant only (experimental, laboratory): never part of the production
# artifact under public/client-parser, which stays byte-identical to the P2 build.
BROWSER_OFFICIAL_EXPORTS = (
    "parseEventFrame",
    "parseTicksFrame",
    "parseGrenadesFrame",
    "parsePlayerInfoFrame",
    "listUpdatedFieldsNormal",
    "listGameEventsNormal",
    # GPF1 binary frames (performance hardening): same frames, packed arrays.
    "parseEventFrameBin",
    "parseEventFramesBin",
    "parseTicksFrameBin",
    "parseGrenadesFrameBin",
    # Streaming input (performance hardening): the demo is read through a JS source.
    "parseHeaderStream",
    "parseEventFrameStream",
    "parseTicksFrameStream",
    "parseGrenadesFrameStream",
    "listGameEventsNormalStream",
    "listUpdatedFieldsNormalStream",
    "parsePlayerInfoFrameStream",
    "parseEventFrameBinStream",
    "parseEventFramesBinStream",
    "parseTicksFrameBinStream",
    "parseGrenadesFrameBinStream",
    "streamStats",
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


P2_CORE_EDITS = (
    (
        "src/parser/src/second_pass/parser_settings.rs",
        "    pub uniq_prop_names: AHashSet<String>,\n",
        "    pub uniq_prop_names: AHashSet<String>,\n"
        "    /// P2: raw field names already examined by list_props (memo of a pure function).\n"
        "    pub p2_listed_raw_names: AHashSet<String>,\n",
    ),
    (
        "src/parser/src/second_pass/parser_settings.rs",
        "            uniq_prop_names: AHashSet::default(),\n",
        "            uniq_prop_names: AHashSet::default(),\n"
        "            p2_listed_raw_names: AHashSet::default(),\n",
    ),
    (
        "src/parser/src/second_pass/entities.rs",
        "                if let Field::Value(_v) = field {\n"
        "                    if should_emit_prop_to_listen(&_v.full_name) {\n"
        "                        self.uniq_prop_names.insert(convert_weapon_prefix_to_general(&_v.full_name));\n"
        "                    }\n"
        "                }\n",
        "                if let Field::Value(_v) = field {\n"
        "                    // P2: should_emit_prop_to_listen and convert_weapon_prefix_to_general are\n"
        "                    // pure functions of full_name and the insert is idempotent, so each raw\n"
        "                    // name is examined once instead of on every decoded update.\n"
        "                    if !self.p2_listed_raw_names.contains(_v.full_name.as_str()) {\n"
        "                        self.p2_listed_raw_names.insert(_v.full_name.clone());\n"
        "                        if should_emit_prop_to_listen(&_v.full_name) {\n"
        "                            self.uniq_prop_names.insert(convert_weapon_prefix_to_general(&_v.full_name));\n"
        "                        }\n"
        "                    }\n"
        "                }\n",
    ),
)


def apply_p2_core_patches(work: pathlib.Path) -> dict[str, object]:
    """P2 time (F12 cost): `list_props` bookkeeping in the parser core.

    With list_props, every decoded entity field update re-ran should_emit_prop_to_listen
    and convert_weapon_prefix_to_general (string splits, joins and allocations) and hashed
    the result into a set: on a 416 MB demo the native single-threaded parse goes from
    5.6 s (list_props false) to 37.8 s (list_props true). Both functions depend only on
    the field's full name and the insert is idempotent, so memoizing on the raw name
    yields exactly the same set. Three exact edits in two parser-core files; fail closed if
    any target text is not found exactly once.
    """
    touched: list[str] = []
    for relative, old, new in P2_CORE_EDITS:
        path = work / relative
        source = path.read_text()
        if source.count(old) != 1:
            raise RuntimeError(f"p2_core_patch_target_mismatch:{relative}")
        path.write_text(source.replace(old, new, 1))
        touched.append(relative)
    return {
        "function": "apply_p2_core_patches (scripts/client-parser/build_demoparser2_wasm_0422.py)",
        "files": sorted(set(touched)),
        "edits": len(P2_CORE_EDITS),
        "parserCoreTouched": True,
        "semantics": "memoization of pure functions; same uniq_prop_names set (verified against Python 0.42.2 on 3 demos)",
        "reason": "P2 F12 cost: listUpdatedFields time",
    }


P2_COMPACT_SOURCE = pathlib.Path(__file__).with_name("p2_grenade_columns_compact.rs")


def apply_p2_wrapper_patches(work: pathlib.Path) -> dict[str, object]:
    """P2 memory: add `parseGrenadesColumnsCompact`, a wrapper-only twin of
    `parseGrenadesColumns` (same ParserInputs, same parse, same columns) whose result
    crosses to JS as typed arrays and string dictionaries instead of one JS value per
    cell, releasing the demo bytes and each encoded column early inside WASM.

    The function is appended verbatim from p2_grenade_columns_compact.rs; nothing else in
    src/wasm/src/lib.rs and nothing under src/parser (the parser core) is changed.
    Fails closed if the export already exists or if the anchors it relies on are absent.
    """
    source_path = work / "src" / "wasm" / "src" / "lib.rs"
    source = source_path.read_text()
    if "parseGrenadesColumnsCompact" in source:
        raise RuntimeError("p2_compact_already_present")
    for anchor_text in ("pub fn parseGrenadesColumns(", "fn a91_mark(", "fn a91_rows<"):
        if source.count(anchor_text) != 1:
            raise RuntimeError(f"p2_anchor_mismatch:{anchor_text}")
    addition = P2_COMPACT_SOURCE.read_text()
    source_path.write_text(source.rstrip("\n") + "\n" + addition)
    return {
        "function": "apply_p2_wrapper_patches (scripts/client-parser/build_demoparser2_wasm_0422.py)",
        "addedExport": "parseGrenadesColumnsCompact",
        "source": "scripts/client-parser/p2_grenade_columns_compact.rs",
        "sourceSha256": hashlib.sha256(addition.encode()).hexdigest(),
        "parserCoreTouched": False,
        "reason": "P2 G8: same grenade column table, compact transport, early release of the demo bytes and of each column",
    }


P3_FRAMES_SOURCE = pathlib.Path(__file__).with_name("p3_official_frames.rs")


def apply_p3_wrapper_patches(work: pathlib.Path) -> dict[str, object]:
    """P3 compatibility: add the column-frame exports that mirror the demoparser2 0.42.2
    PYTHON binding (`parseEventFrame`, `parseTicksFrame`, `parseGrenadesFrame`,
    `parsePlayerInfoFrame`): the same ParserInputs, ParsingMode::Normal (the multi-threaded
    algorithm, which rayon runs on the current thread on wasm32) and the same column
    assembly as src/python/src/lib.rs. The browser runs the official Python parser against
    these exports. Every upstream/P1.1/P2 export is unchanged; nothing under src/parser
    changes. The source is appended verbatim; fail closed on any anchor mismatch.
    """
    source_path = work / "src" / "wasm" / "src" / "lib.rs"
    source = source_path.read_text()
    if "parseEventFrame" in source:
        raise RuntimeError("p3_frames_already_present")
    for anchor_text in (
        "use std::collections::HashMap;\n",
        "use parser::parse_demo::Parser;\n",
        "use parser::first_pass::parser_settings::ParserInputs;\n",
        "use parser::first_pass::parser_settings::rm_user_friendly_names;\n",
        "use parser::second_pass::parser_settings::create_huffman_lookup_table;\n",
    ):
        if source.count(anchor_text) != 1:
            raise RuntimeError(f"p3_anchor_mismatch:{anchor_text.strip()}")
    addition = P3_FRAMES_SOURCE.read_text()
    source_path.write_text(source.rstrip("\n") + "\n" + addition)
    return {
        "function": "apply_p3_wrapper_patches (scripts/client-parser/build_demoparser2_wasm_0422.py)",
        "addedExports": ["parseEventFrame", "parseTicksFrame", "parseGrenadesFrame", "parsePlayerInfoFrame",
                         "listUpdatedFieldsNormal", "listGameEventsNormal"],
        "source": "scripts/client-parser/p3_official_frames.rs",
        "sourceSha256": hashlib.sha256(addition.encode()).hexdigest(),
        "parsingMode": "Normal (as the Python binding)",
        "parserCoreTouched": False,
        "reason": "P3: the official Python parser runs in the browser against frames equal to the Python binding's",
    }


STREAM_CORE_DIR = pathlib.Path(__file__).resolve().parent / "stream_core"
# Core files as they are before the stream patch (after every earlier patch of this build).
STREAM_CORE_BASES = {
    "src/parser/src/first_pass/mod.rs": "18a403ffa43095af970dfc0273d96d008f2b414c0558972b3092bedd60c5ffcc",
    "src/parser/src/first_pass/parser.rs": "ea408aa4ce23fbb78c1754131066f343c64b3b3aea925f47b631b80afe065072",
    "src/parser/src/second_pass/parser.rs": "ef9266ed91f6b1894e0ac1340a3d6651f5b7c466eb04effc25d5aa6c2daf10ab",
    "src/parser/src/parse_demo.rs": "3710a0e327595fa22cd7642a592f7f0e846de1f25592248cef4cdf5723c506ca",
}


def apply_stream_core_patches(work: pathlib.Path) -> dict[str, object]:
    """Performance hardening (browser-official variant only): streaming demo input.

    Adds parser/src/first_pass/stream.rs (DemoReader over a DemoSource) and APPENDS
    `*_stream` methods to FirstPassParser, SecondPassParser and Parser. No upstream line is
    edited: the whole-file functions stay as they are and the production variant never gets
    this patch. Every base file must have its recorded SHA-256 (fail closed otherwise)."""
    applied = {}
    for rel, expected in STREAM_CORE_BASES.items():
        actual = hashlib.sha256((work / rel).read_bytes()).hexdigest()
        if actual != expected:
            raise RuntimeError(f"stream_core_base_mismatch:{rel}:{actual}")
    target = work / "src/parser/src/first_pass/stream.rs"
    if target.exists():
        raise RuntimeError("stream_core_already_present")
    sources = {name: (STREAM_CORE_DIR / name).read_text() for name in (
        "stream.rs", "first_pass_append.rs", "second_pass_append.rs", "parse_demo_append.rs")}
    target.write_text(sources["stream.rs"])
    mod_rs = work / "src/parser/src/first_pass/mod.rs"
    mod_rs.write_text(mod_rs.read_text().rstrip("\n") + "\npub mod stream;\n")
    for rel, name in (
        ("src/parser/src/first_pass/parser.rs", "first_pass_append.rs"),
        ("src/parser/src/second_pass/parser.rs", "second_pass_append.rs"),
        ("src/parser/src/parse_demo.rs", "parse_demo_append.rs"),
    ):
        path = work / rel
        path.write_text(path.read_text().rstrip("\n") + "\n" + sources[name])
    for name, text in sources.items():
        applied[name] = hashlib.sha256(text.encode()).hexdigest()
    return {
        "function": "apply_stream_core_patches (scripts/client-parser/build_demoparser2_wasm_0422.py)",
        "sources": "scripts/client-parser/stream_core/",
        "sourceSha256": applied,
        "baseSha256": STREAM_CORE_BASES,
        "upstreamLinesEdited": 0,
        "parserCoreTouched": "append-only (stream.rs + *_stream methods)",
        "reason": "Performance hardening: the demo is read through a bounded window, never whole in memory",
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
    parser.add_argument(
        "--variant",
        choices=("production", "browser-official"),
        default="production",
        help="production = the artifact in public/client-parser (default); browser-official = "
        "the experimental laboratory artifact with the P3 frame exports",
    )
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
    patches = {**patches, "p2Wrapper": apply_p2_wrapper_patches(work)}
    patches = {**patches, "p2Core": apply_p2_core_patches(work)}
    if options.variant == "browser-official":
        patches = {**patches, "streamCore": apply_stream_core_patches(work)}
        patches = {**patches, "p3Wrapper": apply_p3_wrapper_patches(work)}

    cargo_home = pathlib.Path(os.environ.get("CARGO_HOME", pathlib.Path.home() / ".cargo")).resolve()
    rustflags = [
        "-C", "link-arg=-z", "-C", "link-arg=stack-size=8388608",
        f"--remap-path-prefix={work}=/demoparser",
        f"--remap-path-prefix={cargo_home}=/cargo",
    ]
    # Parser Lab 3.0, experiment E (laboratory builds only, never the pinned artifact):
    # extra codegen flags such as "-C target-feature=+simd128". Profile settings (LTO,
    # codegen units, opt-level) come from Cargo's CARGO_PROFILE_RELEASE_* environment.
    rustflags += os.environ.get("LAB_EXTRA_RUSTFLAGS", "").split()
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
    required = REQUIRED_EXPORTS + (BROWSER_OFFICIAL_EXPORTS if options.variant == "browser-official" else ())
    missing = [name for name in required if f"__exports.{name} = function" not in text]
    present_p3 = [name for name in BROWSER_OFFICIAL_EXPORTS if f"__exports.{name} = function" in text]
    if options.variant == "production" and present_p3:
        print(json.dumps({"status": "BLOCKED", "reason": "browser_official_export_in_production", "present": present_p3}))
        return 1
    if missing:
        print(json.dumps({"status": "BLOCKED", "reason": "required_export_missing", "missing": missing}))
        return 1
    shutil.copyfile(work / "LICENSE", out / "LICENSE") if (work / "LICENSE").is_file() else None
    for extra in (".gitignore", "package.json", "demoparser2.d.ts", "demoparser2_bg.wasm.d.ts"):
        (out / extra).unlink(missing_ok=True)

    report = {
        "status": "BUILT" if not mismatched else "UNPINNED_LOCAL_BUILD",
        "variant": options.variant,
        "upstream": {"repository": REPOSITORY, "tag": UPSTREAM_TAG, "commit": UPSTREAM_COMMIT},
        "patches": patches,
        "toolchain": tools,
        "pins": PINS,
        "rustflags": ["-C link-arg=-z", "-C link-arg=stack-size=8388608", "--remap-path-prefix <src>=/demoparser", "--remap-path-prefix <cargo>=/cargo"]
        + os.environ.get("LAB_EXTRA_RUSTFLAGS", "").split(),
        # Parser Lab 3.0: any lab-only codegen change is recorded, so a variant can never pass
        # for the pinned artifact (its hashes differ and the provenance gate rejects it anyway)
        "labVariant": {k: v for k, v in os.environ.items()
                       if k == "LAB_EXTRA_RUSTFLAGS" or k.startswith("CARGO_PROFILE_RELEASE_")} or None,
        "command": "wasm-pack build src/wasm --target no-modules --release --mode no-install -- --locked",
        "binding": {"file": "demoparser2.js", "bytes": binding.stat().st_size, "sha256": sha256(binding)},
        "wasm": {"file": "demoparser2_bg.wasm", "bytes": wasm.stat().st_size, "sha256": sha256(wasm)},
    }
    (out / "build-report.json").write_text(json.dumps(report, indent=2, sort_keys=True) + "\n")
    print(json.dumps(report, indent=2, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
