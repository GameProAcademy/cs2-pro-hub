"""Server Parser Lab 1.0 — B5/B6 unit test: engine B's _fast_records vs DataFrame.to_dict("records").

Random frames with the column types demoparser2 returns (numpy bool/int32/int64/uint64/float32/
float64, pandas str) and the hard values: -0.0, 0.0, NaN, inf, huge uint64, repeated values,
missing strings, empty frames. Strict comparison: same keys in the same order, same type of
every value, same repr (so -0.0 vs 0.0 and NaN are told apart). Frames with a type outside the
proven set must make _fast_records return None (to_dict is used).
Usage: python test_fast_records.py ENGINE_B_DIR
"""
import math, random, sys
sys.path.insert(0, sys.argv[1])
import warnings
warnings.simplefilter("ignore", RuntimeWarning)  # 1e300 -> float32 overflows to inf on purpose
import numpy as np, pandas as pd
import parser as P

rng = random.Random(20261213)
HARD_F = [0.0, -0.0, float("nan"), float("inf"), -float("inf"), 1.5, -2.25, 1e300]


def col(kind, n):
    if kind == "bool": return np.array([rng.random() < 0.5 for _ in range(n)], dtype=bool)
    if kind in ("int32", "int64"): return np.array([rng.choice([0, -1, 1, 7, 255, 257, 100000, -100000]) for _ in range(n)], dtype=kind)
    if kind == "uint64": return np.array([rng.choice([0, 76561198258044111, 76561198000000000, 2**64 - 1]) for _ in range(n)], dtype=np.uint64)
    if kind in ("float32", "float64"): return np.array([rng.choice(HARD_F) for _ in range(n)], dtype=kind)
    if kind == "str": return pd.array([rng.choice(["a", "Ωmega-ü", "", None, "a"]) for _ in range(n)], dtype="str")
    if kind == "object": return pd.Series([rng.choice([1, "x", None]) for _ in range(n)], dtype=object)


def same(a, b):
    if type(a) is not type(b): return False
    if isinstance(a, float): return repr(a) == repr(b) or (math.isnan(a) and math.isnan(b))
    return a == b


bad = 0
for case in range(300):
    n = rng.choice([0, 1, 2, 5, 50, 500])
    kinds = [rng.choice(["bool", "int32", "int64", "uint64", "float32", "float64", "str"]) for _ in range(rng.randint(0, 6))]
    with_object = case % 10 == 9
    if with_object: kinds.append("object")
    frame = pd.DataFrame({f"c{i}_{k}": col(k, n) for i, k in enumerate(kinds)})
    fast = P._fast_records(frame)
    if with_object:
        if fast is not None:
            bad += 1
            print("MISMATCH case", case, "object column accepted", {c: str(frame[c].dtype) for c in frame.columns})
        continue
    ref = frame.to_dict(orient="records")
    if fast is None or len(fast) != len(ref):
        bad += 1
        print("MISMATCH case", case, "fast is None" if fast is None else (len(fast), len(ref)), kinds)
        continue
    for x, y in zip(fast, ref):
        if list(x) != list(y) or not all(same(x[k], y[k]) for k in x):
            bad += 1
            diff = {k: (repr(x[k]), type(x[k]).__name__, repr(y[k]), type(y[k]).__name__, str(frame[k].dtype)) for k in x if not same(x[k], y.get(k))}
            print("MISMATCH case", case, diff if list(x) == list(y) else (list(x), list(y)))
            break
print("cases", 300, "mismatches", bad)
sys.exit(1 if bad else 0)
