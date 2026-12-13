#!/usr/bin/env python3
"""Summary of the Lab 3.0 environment matrix (CI artifacts of matrix.mjs).

usage: matrix_summary.py <artifacts_dir>

Prints a Markdown table: one line per environment (machine x browser x profile) with the
success rate, warm-up and measured timings (min / median / max / spread), the engine-B memory
split and whether every successful run's fingerprint is identical to engine A's fingerprint
from the Linux AB job. Exits 1 when a successful run differs from engine A (a faster or leaner
result that is not identical is never accepted). Inputs hold digests and timings only.
"""
from __future__ import annotations

import json
import statistics
import sys
from pathlib import Path


def stats(values: list[float]) -> str:
    if not values:
        return "—"
    med = statistics.median(values)
    spread = (max(values) - min(values)) / med * 100 if med else 0
    return f"{min(values)/1000:.1f} / {med/1000:.1f} / {max(values)/1000:.1f} s (±{spread:.0f}%)"


def mib(v) -> str:
    return f"{v/1048576:.0f}" if isinstance(v, (int, float)) and v else "—"


def main(root: Path) -> int:
    docs = []
    for f in sorted(root.rglob("*.json")):
        try:
            docs.append(json.loads(f.read_text()))
        except ValueError:
            continue
    reference = None
    for d in docs:
        for r in d.get("runs", []):
            fp = (r.get("fingerprints") or {}).get("A")
            if (r.get("engineRuns") or {}).get("A", {}).get("state") == "done" and fp and fp.get("ok"):
                reference = fp
                break
        if reference:
            break
    lines = [
        "# Lab 3.0 — environment matrix",
        "",
        "Reference: engine A (Linux AB job). Fingerprint = HOT sections + all RAW/parse digest leaves "
        "except identity/environment.",
        "",
        "| environment | browser | profile | ok / runs | warm-up | measured min / median / max | "
        "Python heap MiB | max WASM MiB | browser RSS peak MiB | B fingerprint = A |",
        "|---|---|---|---|---|---|---|---|---|---|",
    ]
    failed = False
    for d in docs:
        if d.get("failed"):
            lines.append(f"| {d.get('label')} | — | — | FAILED (driver) | | | | | | NOT TESTED |")
            failed = True
            continue
        if "runs" not in d:
            continue
        runs = d["runs"]
        # success = engine B itself finished (an AB run is "done" even when B failed)
        ok = [r for r in runs if (r.get("engineRuns") or {}).get("B", {}).get("state") == "done"]
        b_wall = [r["engineRuns"]["B"]["wall_ms"] for r in ok if r["engineRuns"].get("B", {}).get("wall_ms")]
        warm = [r for r in ok if r.get("warmup")]
        measured = [r["engineRuns"]["B"]["wall_ms"] for r in ok if not r.get("warmup") and r["engineRuns"]["B"].get("wall_ms")]
        heap = [(r["engineRuns"]["B"].get("memory") or {}).get("pythonHeapPeakBytes") for r in ok]
        wasm = [(r["engineRuns"]["B"].get("memory") or {}).get("maxWasmInstanceBytes") for r in ok]
        rss = [(r.get("browserProcesses") or {}).get("peakTotalBytes") for r in ok]
        equal = "—"
        if reference and ok:
            same = [(r.get("fingerprints") or {}).get("B") == reference for r in ok]
            equal = "YES" if all(same) else f"**NO** ({same.count(False)} differ)"
            failed |= not all(same)
        elif ok:
            equal = "no engine-A reference"
        b = d.get("browser") or {}
        prof = d.get("profile") or {}
        lines.append(
            f"| {d.get('label')} ({d['host']['platform']}, {d['host']['cpus']} vCPU, {d['host']['memGiB']} GiB) "
            f"| {b.get('kind')} {b.get('channel') or ''} {b.get('version') or ''} "
            f"| cpus={prof.get('cpus')} mem={prof.get('memoryMax')} "
            f"| {len(ok)} / {len(runs)} "
            f"| {stats([r['engineRuns']['B']['wall_ms'] for r in warm if r['engineRuns']['B'].get('wall_ms')])} "
            f"| {stats(measured)} "
            f"| {'/'.join(sorted({mib(h) for h in heap if h}))} "
            f"| {'/'.join(sorted({mib(w) for w in wasm if w}))} "
            f"| {mib(max([x for x in rss if x], default=0))} "
            f"| {equal} |"
        )
        if not ok:
            failed = True  # an environment with zero successful B runs never passes silently
        errors = {r.get("engineRuns", {}).get("B", {}).get("error_type") or r.get("error")
                  for r in runs if r not in ok}
        if errors - {None}:
            lines.append(f"|  ↳ failures | {', '.join(str(e)[:80] for e in errors if e)} | | | | | | | | |")
        del b_wall
    if reference is None:
        lines.append("")
        lines.append("**No engine-A reference: nothing was compared (FAIL).**")
        failed = True
    print("\n".join(lines))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1])))
