"""Server Parser Lab 1.1 — P5 (ASCII transport file) over every demo of an inventory.

Per demo: engine_b_p5 child run, then engine_b_p5's parent (parent_compare.py) on that file. Its
HOT, RAW chunk list, manifest and root digest must equal engine A's parent digests recorded by
p1_equivalence_run.py (engine A's parent on engine A's exact child bytes). Also records the
parent's peak memory against engine B's parent on the original (non-ASCII) file.
Usage: python p5_equivalence_run.py INVENTORY DEMOS P1_RESULTS_JSONL OUT_JSONL
"""
import json, os, subprocess, sys
inv, demos, p1, log = sys.argv[1:5]
here = os.path.dirname(os.path.abspath(__file__)); lab = os.path.dirname(here)
ref = {json.loads(l)["demo"]: json.loads(l) for l in open(p1)}
child = os.path.join(os.path.dirname(os.path.abspath(log)), "p5_child.json")
keys = ("hot_sha256", "raw_chunks", "raw_chunks_sha256", "raw_manifest_sha256", "raw_root_digest")
for r in sorted(json.load(open(inv)), key=lambda x: x["bytes"]):
    p = subprocess.run([sys.executable, os.path.join(here, "run_engine.py"), "--engine", os.path.join(lab, "engine_b_p5"),
                        "--demo", os.path.join(demos, r["name"]), "--sha256", r["sha256"], "--out", child, "--label", "p5"],
                       capture_output=True, text=True)
    rec = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {}
    q = subprocess.run([sys.executable, os.path.join(here, "parent_compare.py"), os.path.join(lab, "engine_b_p5"), child,
                        r["sha256"], str(r["bytes"])], capture_output=True, text=True)
    out = json.loads(q.stdout.strip().splitlines()[-1]) if q.stdout.strip() else {"error": q.stderr[-300:]}
    if os.path.exists(child): os.remove(child)
    a, b = ref[r["name"]]["engine_a"], ref[r["name"]]["engine_b"]
    same = all(out.get(k) == a.get(k) and a.get(k) is not None for k in keys)
    row = {"demo": r["name"], "bytes": r["bytes"], "child_exit": rec.get("exit_code"), "child_output_bytes": rec.get("output_bytes"),
           "child_peak_rss_mib": rec.get("peak_rss_mib"), "p5_parent": out,
           "a_parent_hwm_mib": a.get("parent_hwm_mib"), "b_parent_hwm_mib": b.get("parent_hwm_mib"),
           "verdict": "EQUIVALENT" if same else "DIFFERENT"}
    with open(log, "a") as f: f.write(json.dumps(row) + "\n")
    print(json.dumps({"demo": r["name"][:30], "verdict": row["verdict"], "hwm_b": b.get("parent_hwm_mib"), "hwm_p5": out.get("parent_hwm_mib")}), flush=True)
