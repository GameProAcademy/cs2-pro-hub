#!/usr/bin/env python3
"""CI only: assert that run_a2.sh and negative_tests.sh work end to end on the SYNTHETIC lab archive.

The synthetic source deliberately contains queue anomalies, so reconciliation must report exactly the
seeded findings (on a real export, run_a2.sh itself requires CONSISTENT or an explanation).
"""
import json
import sys

summary, negative = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
scan = json.load(open(sys.argv[3]))
expected_findings = {"messagesWithoutJob", "pendingWithoutMessage", "processingLeaseExpired"}
failed = [k for k, v in summary["checks"].items() if not v and k != "reconcileConsistent"]
if set(summary["reconcile"]["findings"]) != expected_findings:
    failed.append("reconcile findings differ from the seeded anomalies")
failed += [f"negative:{k}" for k, v in negative.items() if not v["pass"]]
if scan["result"] != "PASS":
    failed.append(f"shareable reports failed the scan: {scan['hits']}")
print(json.dumps({"a2Checks": summary["checks"], "negativeTests": len(negative), "failed": failed}, indent=1))
sys.exit(1 if failed else 0)
