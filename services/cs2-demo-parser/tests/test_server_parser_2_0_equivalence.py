"""Server Parser 2.0 — the optimized code paths must reproduce the original ones exactly.

Ported from the Server Parser Lab 1.0/1.1 (PR #635), where the same checks compared engine A (a
byte-exact copy of 4f7466ec) with engine B. Each optimization is compared with an independent
oracle, never with itself:

* B5/B6 ``parser._fast_records``  vs ``DataFrame.to_dict(orient="records")`` (keys, order, types, repr);
* B1 ``parser._prefetch_plain_event_frames`` fault paths (fallback to the per-event path vs propagation);
* B3 ``parser_child._dump_streaming``  vs ``json.dump(..., ensure_ascii=False, allow_nan=True)``;
* B4 ``forensic_audit.deterministic_digest``  vs the original one-shot SHA-256 of the stable JSON;
* P1 ``raw_artifact._gzip_worst_case`` bound vs real ``gzip.compress(mtime=0)`` sizes;
* P4 ``raw_artifact._stable``  vs the original ``raw_artifact.py`` of 4f7466ec (tests/fixtures/
  reference_4f7466ec_raw_artifact.py, git blob c889ff65), bytes or exception type.

These are unit-level guards; the end-to-end equivalence (child output, HOT, RAW chunks, manifest and
root digest identical on 28 real demos and 46 runs on 8 vCPU) is recorded in
docs/server-parser/SERVER_PARSER_2_0_RELEASE.md.
"""
from __future__ import annotations

import gzip
import hashlib
import importlib.util
import io
import json
import math
import random
import sys
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

import forensic_audit
import parser as parser_module
import parser_child
import raw_artifact

FIXTURES = Path(__file__).resolve().parent / "fixtures"


def _reference_raw_artifact():
    spec = importlib.util.spec_from_file_location("reference_4f7466ec_raw_artifact", FIXTURES / "reference_4f7466ec_raw_artifact.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module  # dataclasses look the module up while the class is built
    spec.loader.exec_module(module)
    return module


def test_reference_raw_artifact_is_the_released_blob() -> None:
    data = (FIXTURES / "reference_4f7466ec_raw_artifact.py").read_bytes()
    assert hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest() == "c889ff65d9a5f8580aa1dbfde1223cc938b1b809"


# --- B5/B6: column-wise records -----------------------------------------------------------------

HARD_FLOATS = [0.0, -0.0, float("nan"), float("inf"), -float("inf"), 1.5, -2.25, 1e300]


def _column(kind: str, n: int, rng: random.Random):
    if kind == "bool":
        return np.array([rng.random() < 0.5 for _ in range(n)], dtype=bool)
    if kind in ("int32", "int64"):
        return np.array([rng.choice([0, -1, 1, 7, 255, 257, 100000, -100000]) for _ in range(n)], dtype=kind)
    if kind == "uint64":
        return np.array([rng.choice([0, 76561198258044111, 76561198000000000, 2**64 - 1]) for _ in range(n)], dtype=np.uint64)
    if kind in ("float32", "float64"):
        return np.array([rng.choice(HARD_FLOATS) for _ in range(n)], dtype=kind)
    if kind == "str":
        return pd.array([rng.choice(["a", "Ωmega-ü", "", None, "a"]) for _ in range(n)], dtype="str")
    # a pandas object Series keeps dtype object (a numpy object array of strings would be inferred as str)
    return pd.Series([rng.choice([1, "x", None, object()]) for _ in range(n)], dtype=object)


def _same(a, b) -> bool:
    if type(a) is not type(b):
        return False
    if isinstance(a, float):
        return repr(a) == repr(b) or (math.isnan(a) and math.isnan(b))
    return a == b


def test_optimized_paths_are_active_with_the_locked_dependencies() -> None:
    # CI and the production image install exactly the lock; if this fails the optimized paths are
    # off (engine A behaviour, correct but slow) and the release would not deliver the gain.
    assert parser_module._dependency_versions_proven() is True


def test_fast_records_equals_to_dict() -> None:
    rng = random.Random(20261213)
    mismatches = []
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)  # 1e300 -> float32 overflows to inf on purpose
        for case in range(300):
            n = rng.choice([0, 1, 2, 5, 50, 500])
            kinds = [rng.choice(["bool", "int32", "int64", "uint64", "float32", "float64", "str"]) for _ in range(rng.randint(0, 6))]
            if case % 10 == 9:
                kinds.append("object")
            frame = pd.DataFrame({f"c{i}_{k}": _column(k, n, rng) for i, k in enumerate(kinds)})
            fast = parser_module._fast_records(frame)
            if any(dtype == object for dtype in frame.dtypes):
                if fast is not None:
                    mismatches.append((case, "object column accepted"))
                continue
            reference = frame.to_dict(orient="records")
            if fast is None or len(fast) != len(reference):
                mismatches.append((case, "length or None"))
                continue
            for got, want in zip(fast, reference):
                if list(got) != list(want) or not all(_same(got[k], want[k]) for k in got):
                    mismatches.append((case, kinds))
                    break
    assert mismatches == []


def test_fast_records_refuses_duplicate_columns() -> None:
    frame = pd.DataFrame([[1, 2]], columns=["a", "a"])
    assert parser_module._fast_records(frame) is None


# --- B1: batched events, fault paths ------------------------------------------------------------

class _PanicException(BaseException):  # how pyo3 surfaces a Rust panic
    pass


class _FakeDemo:
    def __init__(self, behaviour):
        self.behaviour = behaviour
        self.calls: list[list[str]] = []

    def parse_events(self, names):
        self.calls.append(list(names))
        if isinstance(self.behaviour, type) and issubclass(self.behaviour, BaseException):
            raise self.behaviour("test")
        return self.behaviour


@pytest.mark.parametrize("error", [ValueError, RuntimeError, _PanicException])
def test_prefetch_ordinary_errors_fall_back_to_the_per_event_path(error) -> None:
    assert parser_module._prefetch_plain_event_frames(_FakeDemo(error), ["round_start"]) == {}


@pytest.mark.parametrize("error", [MemoryError, KeyboardInterrupt, SystemExit])
def test_prefetch_process_failures_propagate(error) -> None:
    with pytest.raises(error):
        parser_module._prefetch_plain_event_frames(_FakeDemo(error), ["round_start"])


def test_prefetch_omitted_names_and_position_events() -> None:
    demo = _FakeDemo([("round_start", "FRAME")])
    got = parser_module._prefetch_plain_event_frames(demo, ["round_start", "round_end", "player_death"])
    assert got == {"round_start": "FRAME", "round_end": []}
    assert not any("player_death" in call for call in demo.calls)


# --- B3: streaming writer -----------------------------------------------------------------------

LEAVES = [1, -0.0, 0.1, float("nan"), float("inf"), -float("inf"), True, False, None,
          "é \"x\\\n\t", 10**30, 1e300, 5e-324, "", [], {}, "😀"]


def _generate(depth: int, rng: random.Random, budget: list[int]):
    budget[0] -= 1
    r = rng.random()
    if depth > 3 or r < 0.35 or budget[0] <= 0:
        return rng.choice(LEAVES)
    if r < 0.7:
        n = rng.choice([0, 1, 3, 2049, 4097, 9000]) if depth == 0 else rng.choice([0, 1, 3, 2049])
        return [_generate(depth + 1, rng, budget) for _ in range(n)]
    n = rng.choice([0, 2, 2100]) if depth < 2 else rng.choice([0, 2, 5])
    keys = [rng.choice(["a", "ñ", 1, 2.5, True, None, -0.0, f"k{i}"]) for i in range(n)]
    return {k: _generate(depth + 1, rng, budget) for k in keys}


def test_streaming_writer_equals_json_dump() -> None:
    mismatches = []
    for seed in range(200):
        value = _generate(0, random.Random(seed), [40000])
        streamed = io.StringIO()
        parser_child._dump_streaming(value, streamed.write)
        reference = io.StringIO()
        json.dump(value, reference, ensure_ascii=False, allow_nan=True)
        if streamed.getvalue() != reference.getvalue():
            mismatches.append(seed)
    assert mismatches == []


# --- B4: streaming digest -----------------------------------------------------------------------

def _original_digest(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()


def _error_type(fn, value):
    try:
        fn(value)
    except Exception as exc:  # noqa: BLE001
        return type(exc)
    return None


def test_streaming_digest_equals_original() -> None:
    rng = random.Random(1)
    leaves = [0, -0.0, 1.5, float("nan"), float("inf"), None, True, "é😀 \"", "", [], {}]
    cases = []
    for n in (0, 1, 4095, 4096, 4097, 8192, 8193, 20000):
        for _ in range(5):
            cases.append([rng.choice(leaves) if rng.random() < 0.5 else {"z": rng.choice(leaves), "a": [rng.choice(leaves)], "m": rng.random()} for _ in range(n)])
    cases += [{"b": 1, "a": [1] * 9000}, "x", 3, None, [[1] * 5000] * 3]
    assert [forensic_audit.deterministic_digest(v) == _original_digest(v) for v in cases] == [True] * len(cases)
    # errors keep their type: a lone surrogate (UnicodeEncodeError) and mixed keys (TypeError)
    for value in ([{"a": "\ud800"}] * 5000, [{1: 1, "a": 2}] * 5000):
        assert _error_type(forensic_audit.deterministic_digest, value) is _error_type(_original_digest, value)
        assert _error_type(_original_digest, value) is not None


# --- P1: gzip worst-case bound ------------------------------------------------------------------

def test_p1_gzip_bound_holds_and_threshold_is_tight() -> None:
    rng = random.Random(20261214)
    safe = raw_artifact._P1_SAFE_LINE_BYTES
    sizes = [0, 1, 2, 7, 63, 64, 65, 1000, 16383, 16384, 65535, 65536, 1 << 20, 5_000_000, safe - 1, safe, safe + 1]
    for n in sizes:
        for kind in ("random", "zeros", "text"):
            data = (rng.randbytes(n) if kind == "random" else bytes(n) if kind == "zeros"
                    else (b"{\"tick\":123,\"x\":1.5}\n" * (n // 22 + 1))[:n])
            assert len(gzip.compress(data, mtime=0)) <= raw_artifact._gzip_worst_case(n), (n, kind)
    assert raw_artifact._gzip_worst_case(safe) <= raw_artifact.CHUNK_HARD_MAX_BYTES
    assert raw_artifact._gzip_worst_case(safe + 1) > raw_artifact.CHUNK_HARD_MAX_BYTES


# --- P4: _stable vs the released implementation ------------------------------------------------

SCALARS = [0, 1, -7, 2**70, 0.0, -0.0, 1.5, float("nan"), float("inf"), -float("inf"), True, False,
           None, "", "a", "ExΩ-ü", "\u0000", "\ud800x"]


def _value(depth: int, rng: random.Random):
    if depth > 3 or rng.random() < 0.4:
        return rng.choice(SCALARS)
    kind = rng.random()
    if kind < 0.4:
        return {rng.choice(["a", "b", "tick", "Ω", "z"]) + str(rng.randrange(5)): _value(depth + 1, rng) for _ in range(rng.randrange(5))}
    if kind < 0.75:
        return [_value(depth + 1, rng) for _ in range(rng.randrange(5))]
    return tuple(_value(depth + 1, rng) for _ in range(rng.randrange(4)))


def _outcome(fn, value):
    try:
        return ("ok", fn(value))
    except RecursionError:
        return ("err", "RecursionError")
    except Exception as exc:  # noqa: BLE001
        return ("err", type(exc).__name__)


def _deep(depth: int, leaf):
    value = leaf
    for i in range(depth):
        value = {"k": value} if i % 2 else [value]
    return {"row": value}


def test_p4_stable_equals_released_implementation() -> None:
    reference = _reference_raw_artifact()
    rng = random.Random(20261214)
    cases: list = [_value(0, rng) for _ in range(3000)]
    cases += [{1: 2, "a": 3}, {"x": object()}, [float("nan")] * 3, {"k": (1, float("inf"))}]
    loop: list = []
    loop.append(loop)
    cases.append({"loop": loop})
    # deep nesting (independent review MAJOR-1): the original recursive _json_safe raises
    # RecursionError near the recursion limit; the fast path must not go deeper than it.
    for depth in (10, 500, 990, 1000, 1500, 3000, 6000):
        cases += [_deep(depth, 1.5), _deep(depth, float("nan"))]
    mismatches = [repr(v)[:80] for v in cases if _outcome(reference._stable, v) != _outcome(raw_artifact._stable, v)]
    assert mismatches == []


# --- B2: field coverage and tick range vs the released raw_evidence.py ------------------------

def _reference_raw_evidence():
    spec = importlib.util.spec_from_file_location("reference_4f7466ec_raw_evidence", FIXTURES / "reference_4f7466ec_raw_evidence.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def test_reference_raw_evidence_is_the_released_blob() -> None:
    data = (FIXTURES / "reference_4f7466ec_raw_evidence.py").read_bytes()
    assert hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest() == "3890313eb4855fc58f9636d9688309e3356790b7"


def _canonical(value) -> str:
    return json.dumps(value, sort_keys=True, default=repr, allow_nan=True)


COVERAGE_VALUES = [None, 0, -0.0, 1, -3, 2.5, float("nan"), float("inf"), True, False, "", "x", "7", [1], {"a": 1}, 10**20]
TICK_VALUES = [None, 0, 1, 64, 63.9, -5, 128000, "12", "x", True, float("nan"), 2.0**53]


def test_b2_field_coverage_and_range_equal_released_implementation() -> None:
    # Ticks above ~1e308 are excluded: the released code converted them lazily, so a row whose
    # properties are all None never overflowed float(); demoparser2 ticks are int32 (review MINOR-1).
    from raw_evidence import _range, field_coverage

    reference = _reference_raw_evidence()
    rng = random.Random(20261214)
    properties = ["a", "b", "tick", "x_y", "z"]
    mismatches = []
    for case in range(400):
        rows = []
        for _ in range(rng.choice([0, 1, 2, 7, 60])):
            row = {}
            for prop in properties:
                if rng.random() < 0.75:
                    row[prop] = rng.choice(TICK_VALUES) if prop == "tick" else rng.choice(COVERAGE_VALUES)
            rows.append(row)
        wanted = rng.sample(properties + ["missing"], rng.randint(0, 6))
        got = (_canonical(field_coverage(rows, wanted)), _range(rows, "tick"), _range(rows, "a"))
        want = (_canonical(reference.field_coverage(rows, wanted)), reference._range(rows, "tick"), reference._range(rows, "a"))
        if got != want:
            mismatches.append(case)
    assert mismatches == []
