#!/usr/bin/env python3
"""P2 laboratory: aggregate driver.mjs results per variant (label prefix before _rN).

Usage: python3 summarize.py RESULTS_DIR PREFIX [PREFIX ...]
Prints one JSON line per variant: runs, valid runs (COMPLETE), median/min/max of the
renderer peak, Chrome-total peak, wall time and per-call durations, plus workers left.
All memory values are MiB (2^20) of Linux /proc RSS; nothing is mixed with WASM sizes.
"""
import glob
import json
import os
import re
import statistics
import sys

MIB = 2**20


def stats(values):
    values = [v for v in values if v is not None]
    if not values:
        return None
    return {
        "median": round(statistics.median(values), 1),
        "min": round(min(values), 1),
        "max": round(max(values), 1),
        "spread": round(max(values) - min(values), 1),
        "n": len(values),
    }


def main():
    directory, prefixes = sys.argv[1], sys.argv[2:]
    for prefix in prefixes:
        files = sorted(
            glob.glob(os.path.join(directory, f"{prefix}_r*.json")),
            key=lambda p: int(re.search(r"_r(\d+)\.json$", p).group(1)),
        )
        runs = [json.load(open(path)) for path in files]
        valid = [r for r in runs if (r.get("outcome") or {}).get("outcome") == "COMPLETE"]
        calls = {}
        for r in valid:
            for call in r["outcome"].get("calls") or []:
                if call[2] is not None:
                    calls.setdefault(call[0], []).append(call[2] / 1000)
            for step in r["outcome"].get("steps") or []:
                calls.setdefault(step["api"], []).append(step["durationMs"] / 1000)
        out = {
            "variant": prefix,
            "runs": len(runs),
            "complete": len(valid),
            "outcomes": sorted({(r.get("outcome") or {}).get("outcome") or "?" for r in runs}),
            "rendererPeakMiB": stats([r["peakRenderer"] / MIB for r in valid]),
            "chromeTotalPeakMiB": stats([r["peakTotal"] / MIB for r in valid]),
            "settledTotalMiB": stats([r["settled"]["total"] / MIB for r in valid]),
            "wallSeconds": stats([r["outcome"]["wallMs"] / 1000 for r in valid]),
            "callSeconds": {k: stats(v) for k, v in calls.items()},
            "workersAfterSettle": sorted({r.get("workersAfterSettle") for r in runs}),
            "crashes": sum(1 for r in runs if r.get("crashed")),
            "digests": sorted({(r["outcome"].get("resultDigest") or r["outcome"].get("digest") or "")[:16] for r in valid}),
        }
        print(json.dumps(out))


if __name__ == "__main__":
    main()
