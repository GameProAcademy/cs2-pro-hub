#!/usr/bin/env python3
"""Lab 5.1 — per-prop equivalence matrix from golden (demoparser2) and adapter answers.

usage: equivalence_matrix.py <out.md> <name>=<golden.json>,<adapter.json>,<callIndex> ...
Only counts are written (rows, None cells, zero cells, equal cells): no player data.
"""
import json, sys, math

SEM = json.load(open(__file__.replace('equivalence_matrix.py', 'prop_sources.json')))

def frame(path, idx):
    c = json.load(open(path))[idx]
    v = json.loads(c['out'])['value']
    return {k: (v['kinds'][i], v['data'][i]) for i, k in enumerate(v['columns'])}, json.loads(c['args'])['props']

def same(a, b):
    if isinstance(a, float) and isinstance(b, float):
        return a == b or (math.isnan(a) and math.isnan(b))
    return type(a) is type(b) and a == b

out = sys.argv[1]
demos = []
for spec in sys.argv[2:]:
    name, rest = spec.split('=')
    g, a, idx = rest.split(',')
    gf, props = frame(g, int(idx))
    af, _ = frame(a, int(idx))
    demos.append((name, gf, af, props))

props = demos[0][3]
lines = ['| Prop | Fonte oficial (demoparser2 0.42.2) | Campo cs2parser 3.1.1 | Transformação no adaptador | ' + ' | '.join(f'{d[0]}: linhas / None / zero / iguais' for d in demos) + ' | Equivalência |', '|' + '---|' * (5 + len(demos))]
for p in props:
    src = SEM.get(p, {})
    cells = []
    verdicts = []
    for name, gf, af, _ in demos:
        if p not in gf and p not in af:
            cells.append('sem coluna nos dois (ausente do esquema ou sem valor)')
            verdicts.append('EQUAL')
            continue
        if (p in gf) != (p in af):
            cells.append('coluna só em ' + ('demoparser2' if p in gf else 'adaptador'))
            verdicts.append('FAIL')
            continue
        gk, gd = gf[p]
        ak, ad = af[p]
        eq = sum(1 for x, y in zip(gd, ad) if same(x, y)) if len(gd) == len(ad) else 0
        none = sum(1 for x in gd if x is None)
        zero = sum(1 for x in gd if x == 0 and not isinstance(x, bool))
        ok = gk == ak and len(gd) == len(ad) and eq == len(gd)
        verdicts.append('EQUAL' if ok else 'FAIL')
        cells.append(f'{len(gd)} / {none} / {zero} / {eq}' + ('' if gk == ak else f' (tipo {gk}≠{ak})'))
    v = 'EQUAL' if all(x == 'EQUAL' for x in verdicts) else 'FAIL'
    lines.append(f"| `{p}` | {src.get('official', '?')} | {src.get('cs2parser', '?')} | {src.get('transform', '?')} | " + ' | '.join(cells) + f' | **{v}** |')
open(out, 'w').write('\n'.join(lines) + '\n')
print(len(props), 'props')
