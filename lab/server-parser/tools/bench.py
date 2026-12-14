"""Server Parser Lab 1.0 — repeated A x B benchmark (no shadow checks).

For each demo: one warm-up run per engine (not counted), then ROUNDS measured rounds, each round
running both engines on the same bytes, in alternating order (A,B / B,A), each run timestamped (SHA-256 checked by run_engine before every run). Every run
goes through the production child path (parser_child.run). Every measured run's output SHA-256
is recorded, so a benchmark round is also an equivalence check. Writes one JSON line per run.

Usage: python bench.py INVENTORY DEMOS_DIR OUT_JSONL ROUNDS NAME[,NAME...] [ENGINE[,ENGINE]]
(default engines: engine_a,engine_b; pass engine_b alone to re-measure only B after a change to B)
"""
import datetime, json, os, subprocess, sys
inv, demos, log, rounds, names = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5].split(",")
engines = sys.argv[6].split(",") if len(sys.argv) > 6 else ["engine_a", "engine_b"]
here = os.path.dirname(os.path.abspath(__file__))
lab = os.path.dirname(here)
by_name = {r["name"]: r for r in json.load(open(inv))}
tmp = os.path.join(os.path.dirname(os.path.abspath(log)), "bench_out.json")


def run(engine: str, r: dict) -> dict:
    p = subprocess.run([sys.executable, os.path.join(here, "run_engine.py"), "--engine", os.path.join(lab, engine),
                        "--demo", os.path.join(demos, r["name"]), "--sha256", r["sha256"], "--out", tmp,
                        "--label", engine], capture_output=True, text=True)
    rec = json.loads(p.stdout.strip().splitlines()[-1]) if p.stdout.strip() else {"exit_code": None, "stderr_tail": p.stderr[-300:]}
    rec.pop("rss_timeline_kib", None)
    if os.path.exists(tmp):
        os.remove(tmp)
    return rec


for name in names:
    r = by_name[name]
    for rnd in range(rounds + 1):
        # alternate the order every round (A,B then B,A ...) so neither engine always runs second
        for engine in (engines if rnd % 2 == 0 else list(reversed(engines))):
            started = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
            rec = run(engine, r)
            rec.update({"started_at": started, "demo": name, "bytes": r["bytes"], "engine": engine, "round": rnd, "warmup": rnd == 0})
            with open(log, "a") as f:
                f.write(json.dumps(rec) + "\n")
            print(json.dumps({k: rec.get(k) for k in ("demo", "engine", "round", "wall_s", "peak_rss_mib", "exit_code", "output_sha256")}), flush=True)
