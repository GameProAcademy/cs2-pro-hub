"""Server Parser Lab 1.0 — re-check engine B against engine A's recorded output SHA-256.

Engine A is unchanged (byte-exact copy of 4f7466ec) and deterministic (every benchmark round
gave one output SHA-256 per demo), so after a change to engine B only B is re-run: with the
shadow checks on (LAB_VERIFY_RECORDS=1), and its output SHA-256 compared with engine A's from
a previous full run (equivalence.jsonl). Optional: B_PLAIN_NAMES=name,... runs those demos
without shadow checks (memory bound of the 8 GB container).

Usage: python equivalence_b_only.py INVENTORY DEMOS_DIR A_RESULTS_JSONL[,EXTRA_JSONL] OUT_JSONL
"""
import json, os, subprocess, sys
inv, demos, a_logs, log = sys.argv[1:5]
here = os.path.dirname(os.path.abspath(__file__))
lab = os.path.dirname(here)
a_sha = {}
for path in a_logs.split(","):
    for line in open(path):
        r = json.loads(line)
        sha = (r.get("engine_a") or {}).get("output_sha256") or r.get("engine_a_output_sha256")
        if sha:
            a_sha[r["demo"]] = sha
plain = set(filter(None, os.environ.get("B_PLAIN_NAMES", "").split(",")))
out = os.path.join(os.path.dirname(os.path.abspath(log)), "eqb_out.json")
for r in sorted(json.load(open(inv)), key=lambda x: x["bytes"]):
    extra = [] if r["name"] in plain else ["--env", "LAB_VERIFY_RECORDS=1"]
    p = subprocess.run([sys.executable, os.path.join(here, "run_engine.py"), "--engine", os.path.join(lab, "engine_b"),
                        "--demo", os.path.join(demos, r["name"]), "--sha256", r["sha256"], "--out", out, "--label", "engine_b"] + extra,
                       capture_output=True, text=True)
    rec = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {"exit_code": None, "stderr_tail": p.stderr[-300:]}
    rec.pop("rss_timeline_kib", None)
    if os.path.exists(out):
        os.remove(out)
    expected = a_sha.get(r["name"])
    verdict = ("EQUIVALENT" if rec.get("exit_code") == 0 and rec.get("output_sha256") == expected else
               "NO_A_REFERENCE" if expected is None else "DIFFERENT" if rec.get("exit_code") == 0 else "FAILED")
    row = {"demo": r["name"], "bytes": r["bytes"], "sha256": r["sha256"], "shadow_checks": not extra == [],
           "engine_a_output_sha256": expected, "engine_b": rec, "verdict": verdict}
    with open(log, "a") as f:
        f.write(json.dumps(row) + "\n")
    print(json.dumps({"demo": r["name"][:40], "verdict": verdict, "B_s": rec.get("wall_s"), "B_rss": rec.get("peak_rss_mib")}), flush=True)
