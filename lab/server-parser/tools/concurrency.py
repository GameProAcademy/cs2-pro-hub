"""Server Parser Lab 1.0 — concurrency: N simultaneous jobs of one engine on one demo.

Each job is a separate run_engine.py process (the production child path), all started at the
same time. Records per level: makespan (first start to last end), throughput (demos/hour),
per-job wall and peak RSS, sum of peak RSS (upper bound of simultaneous memory), sampled
system-wide memory peak (MemTotal - MemAvailable) and whether every output is byte-identical.

Usage: python concurrency.py ENGINE_DIR DEMO SHA256 LEVELS(e.g. 1,2,4) OUT_JSONL
"""
import hashlib, json, os, subprocess, sys, threading, time
engine, demo, sha, levels, log = sys.argv[1], sys.argv[2], sys.argv[3], [int(x) for x in sys.argv[4].split(",")], sys.argv[5]
here = os.path.dirname(os.path.abspath(__file__))
work = os.path.join(os.path.dirname(os.path.abspath(log)), "conc_out")
os.makedirs(work, exist_ok=True)


def mem_used_mib() -> float:
    info = {}
    for line in open("/proc/meminfo"):
        k, v = line.split(":")
        info[k] = int(v.split()[0])
    return (info["MemTotal"] - info["MemAvailable"]) / 1024


for n in levels:
    peak = {"v": 0.0}
    stop = threading.Event()

    def sample():
        while not stop.is_set():
            peak["v"] = max(peak["v"], mem_used_mib())
            time.sleep(0.1)

    base = mem_used_mib()
    t = threading.Thread(target=sample); t.start()
    start = time.monotonic()
    procs = [subprocess.Popen([sys.executable, os.path.join(here, "run_engine.py"), "--engine", engine, "--demo", demo,
                               "--sha256", sha, "--out", os.path.join(work, f"j{i}.json"), "--label", f"j{i}"],
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True) for i in range(n)]
    jobs = []
    for p in procs:
        out, err = p.communicate()
        rec = json.loads(out.strip().splitlines()[-1]) if out.strip() else {"exit_code": None, "stderr_tail": err[-300:]}
        rec.pop("rss_timeline_kib", None)
        jobs.append(rec)
    makespan = time.monotonic() - start
    stop.set(); t.join()
    shas = {j.get("output_sha256") for j in jobs}
    for i in range(n):
        f = os.path.join(work, f"j{i}.json")
        if os.path.exists(f):
            os.remove(f)
    row = {"engine": os.path.basename(engine), "demo": os.path.basename(demo), "jobs": n,
           "makespan_s": round(makespan, 2), "demos_per_hour": round(3600 * n / makespan, 1),
           "job_wall_s": [j.get("wall_s") for j in jobs], "job_peak_rss_mib": [j.get("peak_rss_mib") for j in jobs],
           "sum_peak_rss_mib": round(sum(j.get("peak_rss_mib") or 0 for j in jobs), 1),
           "system_mem_peak_mib": round(peak["v"] - base, 1),
           "all_ok": all(j.get("exit_code") == 0 for j in jobs), "outputs_identical": len(shas) == 1,
           "output_sha256": sorted(s for s in shas if s)}
    with open(log, "a") as f:
        f.write(json.dumps(row) + "\n")
    print(json.dumps(row), flush=True)
