#!/usr/bin/env python3
"""Lab 5.2 — equivalence fingerprint of a run's digest trees (same algorithm as browser/page.ts):
SHA-256 over the sorted lines "path=leaf" of every digest leaf whose path is not an environment path
(compare.py's ENVIRONMENT). Equal fingerprints <=> no semantic difference in parsed, prepared_evidence
and hot (digest trees, depth 4). usage: fingerprint.py <expected.json>  (prints {sha: fingerprint})"""
import hashlib, json, re, sys
ENV = re.compile(r"installed_runtime_surface\.(module_path|runtime_surface_digest)$|forensic_contract_v2\.(catalog_digest|capability_inventory_digest|unsigned_contract_digest|deterministic_digest)$|capability_catalog\.catalog_digest$")

def fingerprint(tree):
    lines = []
    def walk(n, p):
        if isinstance(n, dict) and "$sha256" not in n:
            for k, v in n.items():
                walk(v, f"{p}.{k}")
            return
        if not ENV.search(p):
            lines.append(f"{p}={json.dumps(n, separators=(',', ':'), ensure_ascii=False)}")
    walk(tree, "$")
    return hashlib.sha256("\n".join(sorted(lines)).encode()).hexdigest()

if __name__ == "__main__":
    d = json.load(open(sys.argv[1]))
    for sha, e in d.items():
        e["fingerprint"] = fingerprint(e["digests"])
    json.dump(d, open(sys.argv[1], "w"), separators=(",", ":"))
    print({sha[:12]: (e["name"], e["fingerprint"][:16]) for sha, e in d.items()})
