#!/usr/bin/env python3
"""Lab 5.1 — call-by-call, cell-exact diff of adapter answers vs demoparser2 answers.

usage: frame_diff.py <golden.json> <adapter.json> [report.json]
No tolerance: floats are compared as the JSON values the bridge sends (f32 printed by JS/serde).
"""
import json, sys, math
from collections import Counter

def cells_equal(a, b):
    if isinstance(a, float) and isinstance(b, float):
        return a == b or (math.isnan(a) and math.isnan(b))
    if type(a) is not type(b):
        # ints vs floats in JSON: 1 vs 1.0 is a type difference for i32 vs f32, report it
        return False
    return a == b

def summarize(g, a):
    rep = {}
    if g.get('error') or a.get('error'):
        rep['error'] = {'golden': g.get('error'), 'adapter': a.get('error')}
        return rep
    gv, av = g['value'], a['value']
    if not isinstance(gv, dict) or 'columns' not in gv:
        if isinstance(gv, list) and isinstance(av, list):
            gs, as_ = set(gv), set(av)
            rep['list'] = {'golden': len(gv), 'adapter': len(av), 'onlyGolden': sorted(gs - as_)[:40], 'onlyAdapter': sorted(as_ - gs)[:40], 'nOnlyGolden': len(gs - as_), 'nOnlyAdapter': len(as_ - gs), 'orderEqual': gv == av}
        else:
            rep['value'] = 'EQUAL' if gv == av else {'golden': gv, 'adapter': av}
        return rep
    rep['columnsEqual'] = gv['columns'] == av['columns']
    if not rep['columnsEqual']:
        rep['onlyGolden'] = [c for c in gv['columns'] if c not in av['columns']]
        rep['onlyAdapter'] = [c for c in av['columns'] if c not in gv['columns']]
    grows = len(gv['data'][0]) if gv['data'] else 0
    arows = len(av['data'][0]) if av['data'] else 0
    rep['rows'] = {'golden': grows, 'adapter': arows}
    cols = {}
    for i, c in enumerate(gv['columns']):
        if c not in av['columns']:
            continue
        j = av['columns'].index(c)
        gk, ak = gv['kinds'][i], av['kinds'][j]
        gd, ad = gv['data'][i], av['data'][j]
        n = min(len(gd), len(ad))
        diff = [k for k in range(n) if not cells_equal(gd[k], ad[k])]
        st = {'kind': [gk, ak]} if gk != ak else {}
        if diff or len(gd) != len(ad):
            st['diffCells'] = len(diff) + abs(len(gd) - len(ad))
            st['examples'] = [(k, gd[k], ad[k]) for k in diff[:4]]
        if st:
            cols[c] = st
    rep['columns'] = cols
    rep['equal'] = rep['columnsEqual'] and grows == arows and not cols and gv['kinds'] == av['kinds'] and gv.get('emptyList') == av.get('emptyList')
    return rep

def main():
    gold = json.load(open(sys.argv[1])); ad = json.load(open(sys.argv[2]))
    report = []
    neq = 0
    for i, (g, a) in enumerate(zip(gold, ad)):
        assert g['method'] == a['method'] and g['args'] == a['args'], i
        r = summarize(json.loads(g['out']), json.loads(a['out']))
        args = json.loads(g['args'])
        label = f"{i:02d} {g['method']} {args.get('event_name','')}"
        ok = r.get('equal') or r.get('value') == 'EQUAL' or (r.get('list', {}).get('nOnlyGolden') == 0 and r.get('list', {}).get('nOnlyAdapter') == 0 and r['list'].get('orderEqual'))
        # A list with the same elements in another order is reported apart: it is equal only for a
        # consumer that reads it as a set (parser.py _available_events/_discover_updated_fields do).
        as_set = not ok and r.get('list', {}).get('nOnlyGolden') == 0 and r.get('list', {}).get('nOnlyAdapter') == 0 and r['list'].get('golden') == r['list'].get('adapter')
        neq += 0 if ok or as_set else 1
        status = 'EQUAL' if ok else ('EQUAL_AS_SET' if as_set else 'DIFF')
        report.append({'call': label, 'equal': bool(ok), 'status': status, **r})
        print(f'{status:<13}' + label, '' if ok or as_set else json.dumps({k: v for k, v in r.items() if k != 'equal'}, default=str)[:900])
    n_set = sum(1 for x in report if x['status'] == 'EQUAL_AS_SET')
    print(f'calls={len(report)} equal={len(report)-neq-n_set} equal_as_set={n_set} diff={neq}')
    if len(sys.argv) > 3:
        json.dump(report, open(sys.argv[3], 'w'), indent=1, default=str)

main()
