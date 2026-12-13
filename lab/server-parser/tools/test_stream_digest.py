"""Server Parser Lab 1.0 — B4 streaming digest must equal the original one-shot digest."""
import hashlib, json, random, sys
sys.path.insert(0, sys.argv[1])
import forensic_audit as F  # noqa: E402

def original(v):
    return hashlib.sha256(json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()

rng = random.Random(1)
leaves = [0, -0.0, 1.5, float("nan"), float("inf"), None, True, "é😀 \"", "", [], {}]
bad = 0
cases = 0
for n in (0, 1, 4095, 4096, 4097, 8192, 8193, 20000):
    for _ in range(5):
        v = [rng.choice(leaves) if rng.random() < .5 else {"z": rng.choice(leaves), "a": [rng.choice(leaves)], "m": rng.random()} for _ in range(n)]
        cases += 1
        bad += F.deterministic_digest(v) != original(v)
for v in ({"b": 1, "a": [1] * 9000}, "x", 3, None, [[1] * 5000] * 3):
    cases += 1
    bad += F.deterministic_digest(v) != original(v)
# errors must be the same type: lone surrogate (UnicodeEncodeError) and mixed keys (TypeError)
for v in ([{"a": "\ud800"}] * 5000, [{1: 1, "a": 2}] * 5000):
    cases += 1
    try:
        original(v); o = None
    except Exception as e:  # noqa: BLE001
        o = type(e)
    try:
        F.deterministic_digest(v); b = None
    except Exception as e:  # noqa: BLE001
        b = type(e)
    bad += o != b
print(json.dumps({"cases": cases, "mismatches": bad}))
sys.exit(1 if bad else 0)
