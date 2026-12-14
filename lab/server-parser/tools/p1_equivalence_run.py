"""Server Parser Lab 1.1 — P1/P4 over every demo of an inventory.

Per demo (ascending size): one engine B child run (its output SHA-256 must equal engine A's
recorded output, so both parents get the exact bytes engine A's parent gets in production),
then parent_compare.py with engine A's parent and with engine B's parent, in alternating order,
on that same file. Verdict EQUIVALENT only if HOT, every RAW chunk (section, index, rows,
size, SHA-256, chain), the manifest and the root digest are identical. The child file is
deleted after each demo. Usage: python p1_equivalence_run.py INVENTORY DEMOS A_RESULTS_JSONL[,..] OUT_JSONL
"""
import json, os, subprocess, sys
inv, demos, a_logs, log = sys.argv[1:5]
here = os.path.dirname(os.path.abspath(__file__)); lab = os.path.dirname(here)
a_sha = {}
for path in a_logs.split(","):
    for line in open(path):
        r = json.loads(line)
        sha = (r.get("engine_a") or {}).get("output_sha256") or r.get("engine_a_output_sha256")
        if sha: a_sha[r["demo"]] = sha
child = os.path.join(os.path.dirname(os.path.abspath(log)), "p1_child.json")
keys = ("hot_sha256", "raw_chunks", "raw_chunks_sha256", "raw_manifest_sha256", "raw_root_digest")
for i, r in enumerate(sorted(json.load(open(inv)), key=lambda x: x["bytes"])):
    p = subprocess.run([sys.executable, os.path.join(here, "run_engine.py"), "--engine", os.path.join(lab, "engine_b"),
                        "--demo", os.path.join(demos, r["name"]), "--sha256", r["sha256"], "--out", child, "--label", "p1child"],
                       capture_output=True, text=True)
    rec = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {}
    row = {"demo": r["name"], "bytes": r["bytes"], "child_sha256": rec.get("output_sha256"), "child_equals_a": rec.get("output_sha256") is not None and rec.get("output_sha256") == a_sha.get(r["name"])}
    order = ("engine_a", "engine_b") if i % 2 == 0 else ("engine_b", "engine_a")
    for eng in order:
        q = subprocess.run([sys.executable, os.path.join(here, "parent_compare.py"), os.path.join(lab, eng), child, r["sha256"], str(r["bytes"])],
                           capture_output=True, text=True)
        row[eng] = json.loads(q.stdout.strip().splitlines()[-1]) if q.stdout.strip() else {"error": q.stderr[-300:]}
    if os.path.exists(child): os.remove(child)
    same = all(row["engine_a"].get(k) == row["engine_b"].get(k) and row["engine_a"].get(k) is not None for k in keys)
    row["verdict"] = "EQUIVALENT" if same and row["child_equals_a"] else "DIFFERENT"
    with open(log, "a") as f: f.write(json.dumps(row) + "\n")
    print(json.dumps({"demo": r["name"][:30], "verdict": row["verdict"], "A_raw_s": row["engine_a"].get("raw_write_s"), "B_raw_s": row["engine_b"].get("raw_write_s")}), flush=True)
