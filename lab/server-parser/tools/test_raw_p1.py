"""Server Parser Lab 1.1 — P1/P4 unit test (engine A raw_artifact vs engine B raw_artifact).

P1: the worst-case bound must hold for gzip.compress(data, mtime=0) on incompressible (random)
    data and on compressible data, at many sizes including right around the safe threshold.
P4: engine B's _stable must return exactly engine A's bytes, or raise the same exception type,
    for random structures with NaN, +/-inf, -0.0, tuples, nested dicts/lists, unicode,
    non-string keys, unsupported objects and circular references.
Usage: python test_raw_p1.py ENGINE_A_DIR ENGINE_B_DIR
"""
import gzip, importlib.util, math, os, random, sys

a_dir, b_dir = sys.argv[1:3]


def load(name, folder):
    sys.path.insert(0, folder)
    try:
        spec = importlib.util.spec_from_file_location(name, os.path.join(folder, "raw_artifact.py"))
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module  # dataclasses look the module up while the class is built
        spec.loader.exec_module(module)
        return module
    finally:
        sys.path.remove(folder)


A, B = load("raw_a", a_dir), load("raw_b", b_dir)
rng = random.Random(20261214)
fail = 0

# --- P1: bound ---
sizes = [0, 1, 2, 7, 63, 64, 65, 1000, 16383, 16384, 65535, 65536, 1 << 20, 5_000_000,
         B._P1_SAFE_LINE_BYTES - 1, B._P1_SAFE_LINE_BYTES, B._P1_SAFE_LINE_BYTES + 1]
checked = 0
for n in sizes:
    for kind in ("random", "zeros", "text"):
        data = (rng.randbytes(n) if kind == "random" else bytes(n) if kind == "zeros"
                else (b"{\"tick\":123,\"x\":1.5}\n" * (n // 22 + 1))[:n])
        got = len(gzip.compress(data, mtime=0))
        checked += 1
        if got > B._gzip_worst_case(n):
            fail += 1
            print("BOUND FAIL", n, kind, got, B._gzip_worst_case(n))
if B._gzip_worst_case(B._P1_SAFE_LINE_BYTES) > B.CHUNK_HARD_MAX_BYTES or \
        B._gzip_worst_case(B._P1_SAFE_LINE_BYTES + 1) <= B.CHUNK_HARD_MAX_BYTES:
    fail += 1
    print("THRESHOLD FAIL")
print("p1_bound_cases", checked)

# --- P4: _stable ---
SCALARS = [0, 1, -7, 2 ** 70, 0.0, -0.0, 1.5, float("nan"), float("inf"), -float("inf"), True, False,
           None, "", "a", "ExΩ-ü", "\u0000", "\ud800x"]


def value(depth):
    if depth > 3 or rng.random() < 0.4:
        return rng.choice(SCALARS)
    kind = rng.random()
    if kind < 0.4:
        return {rng.choice(["a", "b", "tick", "Ω", "z"]) + str(rng.randrange(5)): value(depth + 1)
                for _ in range(rng.randrange(5))}
    if kind < 0.75:
        return [value(depth + 1) for _ in range(rng.randrange(5))]
    return tuple(value(depth + 1) for _ in range(rng.randrange(4)))


def outcome(fn, v):
    try:
        return ("ok", fn(v))
    except RecursionError:
        return ("err", "RecursionError")
    except Exception as exc:  # noqa: BLE001
        return ("err", type(exc).__name__)


cases = [value(0) for _ in range(3000)]
cases += [{1: 2, "a": 3}, {"x": object()}, [float("nan")] * 3, {"k": (1, float("inf"))}]
loop = []
loop.append(loop)
cases.append({"loop": loop})


def deep(depth, leaf):
    v = leaf
    for i in range(depth):
        v = {"k": v} if i % 2 else [v]
    return {"row": v}


# deep nesting (independent review MAJOR-1): engine A's recursive _json_safe raises RecursionError
# around the interpreter's recursion limit, the C encoder alone would go deeper.
for depth in (10, 500, 990, 1000, 1500, 3000, 6000):
    cases.append(deep(depth, 1.5))
    cases.append(deep(depth, float("nan")))
for v in cases:
    if outcome(A._stable, v) != outcome(B._stable, v):
        fail += 1
        print("P4 MISMATCH", repr(v)[:120], outcome(A._stable, v)[1], outcome(B._stable, v)[1])
print("p4_cases", len(cases), "failures", fail)
sys.exit(1 if fail else 0)
