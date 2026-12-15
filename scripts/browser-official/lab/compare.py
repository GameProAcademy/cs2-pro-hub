#!/usr/bin/env python3
"""P6 laboratory comparator: browser official-pipeline run vs the CPython reference run.

usage: compare.py <cpython.json> <browser.json> <report.json>

Both inputs are runner JSON documents (cs2pro.browser-official-run/1), either full
(`parsed` + `prepared_evidence` + `hot`) or, for demos too large to hold twice in memory,
digest trees (`digests` + full `hot`; DIGESTS_ONLY=1). A digest leaf is the SHA-256 of the
canonical JSON text of that subtree, so equal digests mean equal values and types. The comparison is
exact and type-sensitive (int != float != bool; NaN == NaN), path by path, over the whole
document: `parsed` (parse_demo_file output), `prepared_evidence` (raw_evidence.prepare_evidence)
and `hot` (hot_payload.build_hot_payload, what the app consumes). `timings_ms` is excluded
(wall-clock). The report holds ONLY structural paths, counts and classifications: never a
value, a player name or a SteamID (the inputs stay on the lab machine).
"""
from __future__ import annotations

import json
import math
import re
import sys
from collections import Counter

EXCLUDED = ("$.timings_ms", "$.profile")  # wall-clock and laboratory memory profile
ENVIRONMENT = re.compile(
    r"installed_runtime_surface\.(module_path|runtime_surface_digest)$|"
    r"forensic_contract_v2\.(catalog_digest|capability_inventory_digest|unsigned_contract_digest|deterministic_digest)$|"
    r"capability_catalog\.catalog_digest$"
)


def pattern(path: str) -> str:
    return re.sub(r"\[\d+\]", "[]", path)


def same(a, b) -> bool:
    if isinstance(a, float) and isinstance(b, float) and math.isnan(a) and math.isnan(b):
        return True
    return type(a) is type(b) and a == b


def main() -> int:
    try:
        ref = json.load(open(sys.argv[1]))
        got = json.load(open(sys.argv[2]))
    except (OSError, ValueError) as exc:
        # A missing or unreadable run is FAILED (the comparison itself could not run).
        report = {"schema": "cs2pro.browser-official-comparison/1", "verdict": "FAILED",
                  "reason": type(exc).__name__}
        json.dump(report, open(sys.argv[3], "w"), indent=1, sort_keys=True)
        print(json.dumps(report))
        return 1
    diffs: Counter[str] = Counter()
    cells = Counter()

    def walk(a, b, path):
        if path in EXCLUDED:
            return
        if isinstance(a, dict) and isinstance(b, dict):
            for key in set(a) | set(b):
                sub = f"{path}.{key}"
                if key not in a or key not in b:
                    if sub not in EXCLUDED:
                        diffs[pattern(sub) + (" (only browser)" if key not in a else " (only cpython)")] += 1
                    continue
                walk(a[key], b[key], sub)
        elif isinstance(a, list) and isinstance(b, list):
            if len(a) != len(b):
                diffs[pattern(path) + " (length)"] += 1
            for i in range(min(len(a), len(b))):
                walk(a[i], b[i], f"{path}[{i}]")
        else:
            cells["leaf"] += 1
            if not same(a, b):
                diffs[pattern(path)] += 1

    walk(ref, got, "$")
    digest_leaves = 0
    if "digests" in ref or "digests" in got:
        def count(node):
            if isinstance(node, dict) and "$sha256" in node:
                return 1
            return sum(count(v) for v in node.values()) if isinstance(node, dict) else 0
        digest_leaves = count(ref.get("digests") or {})
    environment = {k: v for k, v in diffs.items() if ENVIRONMENT.search(k)}
    semantic = {k: v for k, v in diffs.items() if k not in environment}
    sections = {}
    for name in ("parsed", "prepared_evidence", "hot", "digests.parsed", "digests.prepared_evidence"):
        top, _, sub = name.partition(".")
        present = (sub in (ref.get(top) or {}) and sub in (got.get(top) or {})) if sub else (name in ref and name in got)
        sections[name] = {"present": present,
                          "differences": sum(v for k, v in semantic.items() if k.startswith(f"$.{name}"))}
    hot = got.get("hot") or {}
    report = {
        "schema": "cs2pro.browser-official-comparison/1",
        "ok": {"cpython": ref.get("ok"), "browser": got.get("ok")},
        "leafCellsCompared": cells["leaf"],
        "digestLeavesCompared": digest_leaves,
        "semanticDifferences": sum(semantic.values()),
        "environmentDifferences": sum(environment.values()),
        "semanticDifferencePaths": dict(sorted(semantic.items())),
        "environmentDifferencePaths": dict(sorted(environment.items())),
        "sections": sections,
        "counts": {
            "hotSections": sorted(hot.keys()),
            "players": len(hot.get("players") or []),
            "rounds": len(hot.get("rounds") or []),
            "combatEvents": len(hot.get("combat_events") or []),
            "utilityEvents": len(hot.get("utility_events") or []),
            "objectiveEvents": len(hot.get("objective_events") or []),
        },
        "timingsMs": {"cpython": ref.get("timings_ms"), "browser": got.get("timings_ms")},
        "errorTypes": {"cpython": ref.get("error_type"), "browser": got.get("error_type")},
        # EQUIVALENT: both runs ok and no semantic difference. DIFFERENT: a semantic
        # difference, or only one run ok. NOT_COMPARABLE: both runs failed (sameFailure tells
        # whether with the same official exception class) - never evidence of equivalence.
        "verdict": (
            ("EQUIVALENT" if not semantic else "DIFFERENT")
            if ref.get("ok") is True and got.get("ok") is True
            else "DIFFERENT" if (ref.get("ok") is True) != (got.get("ok") is True)
            else "NOT_COMPARABLE"
        ),
        "sameFailure": (ref.get("ok") is not True and got.get("ok") is not True
                        and ref.get("error_type") == got.get("error_type")),
    }
    json.dump(report, open(sys.argv[3], "w"), indent=1, sort_keys=True)
    print(json.dumps({k: report[k] for k in ("verdict", "leafCellsCompared", "semanticDifferences",
                                             "environmentDifferences", "sameFailure", "errorTypes")}))
    return 0 if report["verdict"] == "EQUIVALENT" else 1


if __name__ == "__main__":
    sys.exit(main())
