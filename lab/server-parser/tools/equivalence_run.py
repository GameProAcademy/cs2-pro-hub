"""Server Parser Lab 1.0 — full A x B equivalence over every demo of an inventory.

For each demo (ascending size): SHA-256 checked, engine A run, engine B run (with the shadow
checks of tools/verify_records.py on), then the two production boundary files are compared
byte for byte. Results are appended as JSON lines. Output files are deleted after a byte-equal
comparison (their SHA-256 is kept) and kept when they differ, for diagnosis.
"""
import json, os, subprocess, sys, filecmp
inv, demos, out_dir, log = sys.argv[1:5]
here = os.path.dirname(os.path.abspath(__file__))
lab = os.path.dirname(here)
py = sys.executable
rows = sorted(json.load(open(inv)), key=lambda r: r["bytes"])
only = set(sys.argv[5].split(",")) if len(sys.argv) > 5 else None
os.makedirs(out_dir, exist_ok=True)
for r in rows:
    if only and r["name"] not in only:
        continue
    demo = os.path.join(demos, r["name"])
    res = {"demo": r["name"], "bytes": r["bytes"], "sha256": r["sha256"]}
    for eng, extra in (("engine_a", []), ("engine_b", ["--env", "LAB_VERIFY_RECORDS=1"])):
        out = os.path.join(out_dir, f"{eng}.json")
        p = subprocess.run([py, os.path.join(here, "run_engine.py"), "--engine", os.path.join(lab, eng),
                            "--demo", demo, "--sha256", r["sha256"], "--out", out, "--label", eng] + extra,
                           capture_output=True, text=True)
        rec = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {"ok": False, "stderr_tail": p.stderr[-300:]}
        rec.pop("rss_timeline_kib", None)
        res[eng] = rec
    a, b = res["engine_a"], res["engine_b"]
    fa, fb = os.path.join(out_dir, "engine_a.json"), os.path.join(out_dir, "engine_b.json")
    if a.get("exit_code") == 0 and b.get("exit_code") == 0:
        res["byte_identical"] = filecmp.cmp(fa, fb, shallow=False)
    else:
        res["byte_identical"] = None
    res["verdict"] = ("EQUIVALENT" if res["byte_identical"] else
                      "DIFFERENT" if res["byte_identical"] is False else "FAILED")
    if res["byte_identical"]:
        os.remove(fa); os.remove(fb)
    else:
        for f in (fa, fb):
            if os.path.exists(f):
                os.replace(f, f + "." + r["sha256"][:12])
    with open(log, "a") as h:
        h.write(json.dumps(res) + "\n")
    print(json.dumps({"demo": r["name"][:40], "verdict": res["verdict"], "A_s": a.get("wall_s"), "B_s": b.get("wall_s"),
                      "A_rss": a.get("peak_rss_mib"), "B_rss": b.get("peak_rss_mib")}), flush=True)
