#!/usr/bin/env python3
"""P2 laboratory: per-step, per-phase memory table from driver.mjs `steps` runs.

Usage: python3 phases.py RESULT.json [RESULT.json ...]
For each parser call: duration, WebAssembly.Memory size after preload and after the
call (linear memory never shrinks, so after-call = the call's WASM high-water mark), the
parser's own page probe for the grenade call (after parse / after serialization), and the
renderer RSS peak in each phase window (instantiate+preload, call, summary, transfer).
WASM sizes and RSS are different instruments and are reported side by side, never summed.
"""
import json
import sys

MIB = 2**20


def peak(step, key):
    window = step.get(key)
    return round(window["rendererPeak"] / MIB) if window else None


for path in sys.argv[1:]:
    report = json.load(open(path))
    print(f"## {report['label']} ({report['demo']}, {report['demoBytes']} bytes) peakRenderer={report['peakRenderer'] // MIB} MiB baselineRenderer={report['baseline']['renderer'] // MIB} MiB")
    print("| Call | s | WASM after preload | WASM after call | parser pages: after parse / after output | transport | RSS peak preload | RSS peak call | RSS peak summary | RSS peak transfer |")
    print("|---|---|---|---|---|---|---|---|---|---|")
    for step in report["outcome"].get("steps", []):
        phases = step.get("phases") or {}
        pages = phases.get("parserPages")
        probe = (
            f"{pages[4] * 65536 // MIB} / {pages[6] * 65536 // MIB}"
            if pages and len(pages) >= 7 and pages[4]
            else "—"
        )
        print(
            f"| {step['api']} | {step['durationMs'] / 1000:.1f} | {phases.get('wasmBytesAfterPreload', 0) // MIB} | {phases.get('wasmBytesAfterCall', 0) // MIB} | {probe} | {phases.get('transport', '—')} | {peak(step, 'windowPreload')} | {peak(step, 'windowCall')} | {peak(step, 'windowSummary')} | {peak(step, 'windowTransfer')} |"
        )
