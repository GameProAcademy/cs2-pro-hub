"""Summarize bench.jsonl: per demo and engine, measured rounds only (warm-up excluded).

Prints a Markdown table with median/mean/min/max/stdev of wall time, median CPU (user+sys),
median and max peak RSS, throughput (MB/s of demo at the median wall), success rate, distinct
output SHA-256 count across all A and B runs of the demo, and B vs A deltas of the medians.
"""
import json, statistics as st, sys
from collections import defaultdict
rows = [json.loads(l) for l in open(sys.argv[1])]
by = defaultdict(list)
for r in rows:
    by[(r["demo"], r["engine"])].append(r)
demos = sorted({r["demo"] for r in rows}, key=lambda d: next(r["bytes"] for r in rows if r["demo"] == d))
print("| Demo | MB | Motor | n | Tempo mediana (s) | média | mín | máx | desvio | CPU mediana (s) | Pico RSS mediana (MiB) | Pico RSS máx | MB/s | Sucesso | SHA distintos (A+B, todas as rodadas) |")
print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
deltas = []
for d in demos:
    all_runs = [r for r in rows if r["demo"] == d]
    shas = {r.get("output_sha256") for r in all_runs}
    med = {}
    for e in ("engine_a", "engine_b"):
        m = [r for r in by[(d, e)] if not r["warmup"]]
        if not m:
            continue
        ok = [r for r in m if r.get("exit_code") == 0]
        w = [r["wall_s"] for r in ok]
        cpu = [r["cpu_user_s"] + r["cpu_sys_s"] for r in ok]
        rss = [r["peak_rss_mib"] for r in ok]
        mb = m[0]["bytes"] / 1e6
        med[e] = (st.median(w), st.median(cpu), st.median(rss), max(rss))
        print(f"| {d[:40]} | {mb:.1f} | {e[-1].upper()} | {len(m)} | {st.median(w):.2f} | {st.mean(w):.2f} | {min(w):.2f} | {max(w):.2f} | "
              f"{(st.stdev(w) if len(w) > 1 else 0):.2f} | {st.median(cpu):.1f} | {st.median(rss):.0f} | {max(rss):.0f} | {mb / st.median(w):.2f} | "
              f"{len(ok)}/{len(m)} | {len(shas)} |")
    if len(med) == 2:
        a, b = med["engine_a"], med["engine_b"]
        deltas.append((d, a[1 - 1], b[0], (b[0] / a[0] - 1) * 100, (b[1] / a[1] - 1) * 100, (b[2] / a[2] - 1) * 100, (b[3] / a[3] - 1) * 100))
print()
print("| Demo | Tempo B vs A | CPU B vs A | Pico RSS (mediana) B vs A | Pico RSS (máx) B vs A |")
print("| --- | --- | --- | --- | --- |")
for d, _, _, t, c, r, rm in deltas:
    print(f"| {d[:40]} | {t:+.1f}% | {c:+.1f}% | {r:+.1f}% | {rm:+.1f}% |")
