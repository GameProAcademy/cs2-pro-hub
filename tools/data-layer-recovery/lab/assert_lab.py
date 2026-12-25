#!/usr/bin/env python3
"""Assert the recovery laboratory summary. Exit 1 with the list of failed expectations."""
from __future__ import annotations

import json
import sys

SEEDED = {"pendingWithoutMessage", "processingLeaseExpired", "messagesWithoutJob"}


def main(path: str) -> int:
    s = json.load(open(path))
    checks: list[tuple[str, bool]] = []
    add = lambda name, ok: checks.append((name, bool(ok)))  # noqa: E731
    neg = s.get("negativeArchiveTests", {})
    add("corrupted and truncated archives are refused", neg and all(v.get("exit") == 1 for v in neg.values()))
    add("restore has no unexpected errors", s.get("restore", {}).get("result") == "PASS")
    add("pg_cron jobs and pg_net queue are not restored",
        {"cron.job"} <= set(s.get("restore", {}).get("excludedData", [])) or s.get("cronInRestored") == "absent")
    add("restored copy has no pg_cron", s.get("cronInRestored") == "absent")
    add("target container has no network", s.get("targetNetwork") == "none")
    c = s.get("compare", {})
    add("plain restore: every table's rows identical except the extension-owned queue registry",
        set(c.get("rowDiff", {})) <= {"pgmq.meta"})
    add("plain restore loses the queue registration (production layout)",
        s.get("queueRowsBeforeRepair", {}).get("meta") == 0)
    add("queue send+archive works after the repair", s.get("sendArchiveAfterRepair") == "worked")
    pr = s.get("pgmqRepair", {})
    add("pgmq repair restores identity and registration", pr.get("after") == {"identity": "a", "registered": True, "metaOwner": "postgres"})
    ca = s.get("compareAfterRepair", {})
    add("after repair: structure and rows identical to the source",
        ca.get("result") == "PASS" and not any(ca.get("strict", {}).values()) and ca.get("rowDiff") == {})
    r = s.get("reconcile", {})
    add("source anomalies detected", SEEDED <= set(r.get("sourceFindings", [])))
    add("same anomalies after restore (state preserved, queue included)",
        set(r.get("sourceFindings", [])) == set(r.get("restoredBefore", [])))
    add("consistent after lab recovery actions", not (SEEDED & set(r.get("restoredAfter", []))))
    add("stale sweep recovered the dead worker's job", s.get("sweep") == 1)
    add("repeated reconstruction refused", s.get("reconstructionRepeatRefused") is True)
    d = s.get("duplicateEnqueue", {})
    add("duplicate enqueue returns the same job and sends nothing",
        d.get("sameJob") is True and d.get("messagesBefore") == d.get("messagesAfter"))
    claims = s.get("drainClaims", {}).get("claimsPerJob", {})
    add("each live job claimed exactly once while draining", claims and all(v == 1 for v in claims.values()))
    st = s.get("storageCheck", {})
    add("storage check: simulated missing file detected, others verified by SHA-256",
        st.get("missingIsTheSimulatedOne") is True and st.get("hashMismatch") == 0 and st.get("sizeMismatch") == 0
        and st.get("unreferencedFiles") == 1)
    add("repeated restore into a used database refused", s.get("repeatRestoreRefused") is True)
    add("second restore into an empty database identical", s.get("secondRestore") == {"restore": "PASS", "compare": "PASS"})
    p = s.get("probes", {})
    add("queue semantics probe passes on the restored database", p.get("queueSemantics", {}).get("status") == "PASS")
    add("recovery protocol probe passes on the restored database", p.get("recoveryProtocol", {}).get("status") == "PASS")
    add("target removed", s.get("targetRemoved") is True)
    failed = [n for n, ok in checks if not ok]
    print(json.dumps({"checks": len(checks), "passed": len(checks) - len(failed), "failed": failed}, indent=1))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
