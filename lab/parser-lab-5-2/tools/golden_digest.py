#!/usr/bin/env python3
"""Lab 5.1 — per-call digests of the demoparser2 bridge answers recorded in a golden file.

usage: golden_digest.py <golden.json> <out.digests.json>
Only digests (SHA-256 of the exact JSON text) are written, never the frames: the file can be
committed for a public demo. listGameEventsNormal is digested sorted (its order is the iteration
order of demoparser2's AHashSet and the consumer reads it as a set: parser.py _available_events).
"""
import hashlib, json, sys

def digest(method, out):
    if method == 'listGameEventsNormal':
        o = json.loads(out)
        o['value'] = sorted(o['value'])
        out = json.dumps(o, separators=(',', ':'), ensure_ascii=False)
    return hashlib.sha256(out.encode('utf-8')).hexdigest()

g = json.load(open(sys.argv[1]))
rows = [{'i': i, 'method': c['method'], 'args_sha256': hashlib.sha256(c['args'].encode()).hexdigest(), 'out_sha256': digest(c['method'], c['out']), 'out_chars': len(c['out'])} for i, c in enumerate(g)]
json.dump({'producer': 'demoparser2 0.42.2 browser-official WASM via Lab 5.1 host (TRANSPORT=json, GOLDEN_OUT)', 'calls': rows}, open(sys.argv[2], 'w'), indent=1)
print(len(rows), 'calls')
