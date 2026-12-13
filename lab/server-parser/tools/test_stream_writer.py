"""Server Parser Lab 1.0 — the streaming writer (B3) must write exactly what json.dump writes."""
import io
import json
import random
import sys

sys.path.insert(0, sys.argv[1] if len(sys.argv) > 1 else "engine_b")
import parser_child as C  # noqa: E402

LEAVES = [1, -0.0, 0.1, float("nan"), float("inf"), -float("inf"), True, False, None,
          "é \"x\\\n\t", 10**30, 1e300, 5e-324, "", [], {}, "😀"]


def gen(depth: int, rng: random.Random, budget: list):
    budget[0] -= 1
    r = rng.random()
    if depth > 3 or r < 0.35 or budget[0] <= 0:
        return rng.choice(LEAVES)
    if r < 0.7:
        n = rng.choice([0, 1, 3, 2049, 4097, 9000]) if depth == 0 else rng.choice([0, 1, 3, 2049])
        return [gen(depth + 1, rng, budget) for _ in range(n)]
    n = rng.choice([0, 2, 2100]) if depth < 2 else rng.choice([0, 2, 5])
    keys = [rng.choice(["a", "ñ", 1, 2.5, True, None, -0.0, f"k{i}"]) for i in range(n)]
    return {k: gen(depth + 1, rng, budget) for k in keys}


bad = 0
for seed in range(200):
    rng = random.Random(seed)
    o = gen(0, rng, [40000])
    b = io.StringIO()
    C._dump_streaming(o, b.write)
    a = io.StringIO()
    json.dump(o, a, ensure_ascii=False, allow_nan=True)
    if a.getvalue() != b.getvalue():
        bad += 1
        print("MISMATCH seed", seed)
print(json.dumps({"cases": 200, "mismatches": bad}))
sys.exit(1 if bad else 0)
