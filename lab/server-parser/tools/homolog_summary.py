"""Server Parser Lab 1.1 — summarize the 8 vCPU homologation results (harness JSONL, numbers only).

Per demo and engine, measured rounds only (warm-up excluded): median/min/max of the full worker
job (child + parent: read, json.loads, HOT, RAW write with stub upload), child and parent CPU,
child peak RSS, parent peak, and whether every run of BOTH engines produced the same child output,
HOT, RAW chunks and RAW root. Usage: python homolog_summary.py RESULTS.jsonl [MORE.jsonl ...]
"""
import json, statistics as st, sys
from collections import defaultdict

rows = [json.loads(l) for path in sys.argv[1:] for l in open(path) if l.strip()]
probes = [r for r in rows if r.get("op") == "probe"]
by = defaultdict(list)
for r in probes:
    by[(r["demo"], r["engine"])].append(r)
demos = sorted({r["demo"] for r in probes}, key=lambda d: next(r["demo_bytes"] for r in probes if r["demo"] == d))
print("| Demo | MB | Motor | n | Job mediana (s) | mín–máx (s) | CPU filho (s) | CPU pai (s) | Pico filho (MiB) | Pico pai (MiB) | Falhas |")
print("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |")
summary = {}
for d in demos:
    for e in ("engine_a", "engine_b"):
        m = [r for r in by[(d, e)] if not r["warmup"]]
        ok = [r for r in m if not r.get("tool_exit") and r.get("child_output_sha256")]
        if not m:
            continue
        w = [r["total_s"] for r in ok]
        summary[(d, e)] = st.median(w) if w else None
        print(f"| {d.replace('.dem','')} | {m[0]['demo_bytes']/1e6:.1f} | {e[-1].upper()} | {len(m)} | {st.median(w):.1f} | {min(w):.1f}–{max(w):.1f} | "
              f"{st.median(r['child_cpu_s'] for r in ok):.1f} | {st.median(r['parent_cpu_s'] for r in ok):.1f} | "
              f"{st.median(r['child_maxrss_mib'] for r in ok):.0f} | {st.median(r['parent_vmhwm_mib'] for r in ok):.0f} | {len(m) - len(ok)} |")
print()
print("| Demo | Job B vs A (mediana) | Saídas do filho, HOT, chunks e raiz RAW idênticos em todas as execuções de A e B (aquecimento incluído) |")
print("| --- | --- | --- |")
for d in demos:
    runs = [r for r in probes if r["demo"] == d]
    keys = ("child_output_sha256", "hot_sha256", "raw_chunks_sha256", "raw_root_digest")
    same = all(len({r.get(k) for r in runs}) == 1 and runs[0].get(k) for k in keys)
    a, b = summary.get((d, "engine_a")), summary.get((d, "engine_b"))
    delta = f"{(b / a - 1) * 100:+.1f}%" if a and b else "—"
    print(f"| {d.replace('.dem','')} | {delta} | {'sim' if same else 'NÃO'} ({len(runs)} execuções) |")
for r in rows:
    if r.get("op") == "concurrency":
        print(f"\nconcurrency {r['demo']} {r['engine']} jobs={r['jobs']} makespan={r['makespan_s']} per_hour={r['demos_per_hour']} "
              f"job_wall={r['job_wall_s']} peaks={r['job_peak_rss_mib']} sum={r['sum_peak_rss_mib']} all_ok={r['all_ok']} identical={r['outputs_identical']}")
