"""Lab 4.0 — property tests: every accelerated copy must return EXACTLY what the official function
returns (same values, same types, same key order), on adversarial inputs.

usage: python lab/parser-lab/accel/test_accel_equivalence.py [iterations]
Runs under CPython (production-exact venv) and under Pyodide (node harness, same file).
"""
from __future__ import annotations

import json
import math
import pathlib
import random
import sys

HERE = pathlib.Path(__file__).resolve().parent
if (HERE.parents[2] / "services/cs2-demo-parser").is_dir():
    sys.path[:0] = [str(HERE.parents[2] / "services/cs2-demo-parser"), str(HERE)]

import numpy as np  # noqa: E402
import pandas as pd  # noqa: E402

import parser as P  # noqa: E402  (official module)
import raw_evidence as R  # noqa: E402
import cs2pro_lab_accel as A  # noqa: E402


def typed(value):
    """Deep structure with the Python TYPE of every leaf: 1 vs 1.0 vs True must not collide."""
    if isinstance(value, dict):
        return [("dict", [(typed(k), typed(v)) for k, v in value.items()])]
    if isinstance(value, (list, tuple)):
        return [type(value).__name__, [typed(v) for v in value]]
    if isinstance(value, float) and math.isnan(value):
        return ["float", "nan"]
    return [type(value).__name__, repr(value)]


def same(a, b) -> bool:
    return typed(a) == typed(b)


SCALARS = [0, 1, -1, 7, 2**40, 1.0, 2.5, -0.0, 0.0, 1e308, float("inf"), float("-inf"), float("nan"),
           True, False, None, "x", "", [1, 2], {"b": 1, "a": 2.0}, np.int64(5), np.float64(3.0),
           np.float64("nan"), np.bool_(True), np.int32(-3), np.float32(1.5),
           np.array([1, 2]), 2**1100, -(2**1001), 2**999, 10**20, float(2**60)]


def rand_rows(rng: random.Random):
    props = [f"p{i}" for i in range(rng.randint(0, 6))] + ["tick"]
    rows = []
    for _ in range(rng.randint(0, 40)):
        row = {}
        for prop in props:
            if rng.random() < 0.25:
                continue  # key absent
            if prop == "tick" and rng.random() < 0.7:
                row[prop] = rng.choice([rng.randint(-5, 500), float(rng.randint(0, 500)), 3.5, None, True])
            else:
                row[prop] = rng.choice(SCALARS)
        rows.append(row)
    asked = props + (["missing"] if rng.random() < 0.5 else []) + (props[:1] if props and rng.random() < 0.3 else [])
    return rows, asked


def outcome(fn, *args):
    """Result, or the exception (type and message) — both must match."""
    try:
        return fn(*args)
    except Exception as exc:  # noqa: BLE001
        return ["raised", type(exc).__name__, str(exc)]


def check_field_coverage(rng, n):
    fast = A._make_field_coverage(R)
    for _ in range(n):
        rows, asked = rand_rows(rng)
        if rng.random() < .3:
            asked = [a for a in asked if a != "tick"]  # ticks decoded only through other props
        assert same(outcome(R.field_coverage, rows, asked), outcome(fast, rows, asked)), (rows, asked)
    # review M1: a tick the official code never decodes must not change the outcome
    for rows, asked in (
        ([{"tick": 2**1100, "a": None}, {"tick": 5, "a": 1}], ["a"]),
        ([{"tick": 1}, [1, 2]], []),
        ([{"tick": 1}, [1, 2]], ["tick"]),
        ([{"tick": 1, "a": 2}, "row"], ["a"]),
        ([], ["a"]),
        ([{"a": 1}], ("a", "a")),
    ):
        assert same(outcome(R.field_coverage, rows, iter(asked)), outcome(fast, rows, iter(asked))), (rows, asked)


def rand_frame(rng: random.Random):
    n = rng.randint(0, 25)
    cols = {}
    kinds = ["int", "float", "bool", "obj", "str", "nan_float", "mixed", "nullable_int", "dt", "pystr", "pystr_nan"]
    for i in range(rng.randint(0, 6)):
        kind = rng.choice(kinds)
        name = rng.choice([f"c{i}", f"X{i}", "tick", "steamid"]) + str(i)
        if kind == "int":
            cols[name] = np.array([rng.randint(-9, 2**40) for _ in range(n)], dtype=np.int64)
        elif kind == "float":
            cols[name] = np.array([rng.random() * 100 for _ in range(n)], dtype=np.float32 if rng.random() < .3 else np.float64)
        elif kind == "nan_float":
            cols[name] = [rng.choice([1.0, float("nan"), 2.0, float("inf")]) for _ in range(n)]
        elif kind == "bool":
            cols[name] = [rng.random() < .5 for _ in range(n)]
        elif kind == "obj":
            cols[name] = pd.Series([rng.choice([None, 1, "a", [1], {"k": 1}, np.int64(3), 2.0]) for _ in range(n)], dtype=object)
        elif kind == "str":
            cols[name] = [rng.choice(["a", "bb", "", "ç"]) for _ in range(n)]
        elif kind == "mixed":
            cols[name] = [rng.choice([1, 2.5, None]) for _ in range(n)]
        elif kind == "nullable_int":
            cols[name] = pd.array([rng.choice([1, None, 3]) for _ in range(n)], dtype="Int64")
        elif kind == "pystr":  # Pyodide has no pyarrow: python-storage strings, NA = pd.NA
            cols[name] = pd.array([rng.choice(["a", None, "ç", ""]) for _ in range(n)], dtype=pd.StringDtype("python"))
        elif kind == "pystr_nan":  # pandas 3 default "str" dtype without pyarrow: NA = nan
            cols[name] = pd.array([rng.choice(["a", None, "zz"]) for _ in range(n)],
                                  dtype=pd.StringDtype("python", na_value=np.nan))
        elif kind == "dt":
            cols[name] = pd.to_datetime([1_600_000_000 + i for i in range(n)], unit="s")
    return pd.DataFrame(cols)


def check_records(rng, n):
    fast_p = A._make_parser_records(P._records)
    fast_r = A._make_raw_records(R._records, R)
    default_chunk = A._CHUNK
    for i in range(n):
        A._CHUNK = (1, 3, 7, default_chunk)[i % 4]  # chunk boundaries inside the small frames
        frame = rand_frame(rng)
        assert same(P._records(frame), fast_p(frame)), frame
        assert same(R._records(frame), fast_r(frame)), frame
    A._CHUNK = default_chunk
    for other in (None, [], [{"a": 1}, 3, {"b": 2}], pd.DataFrame(), pd.DataFrame(index=[0, 1])):
        assert same(P._records(other), fast_p(other))
        assert same(R._records(other), fast_r(other))


class FakeDemo:
    def __init__(self, frame):
        self.frame = frame

    def parse_ticks(self, props, players=None):
        if isinstance(self.frame, BaseException):
            raise self.frame
        return self.frame


def rand_state_frame(rng: random.Random):
    rows = []
    played = 0
    scores = {2: 0, 3: 0}
    warm = rng.random() < .5
    freeze = False
    for tick in sorted(rng.sample(range(0, 4000), rng.randint(0, 120))):
        r = rng.random()
        if r < .08:
            warm = not warm
        elif r < .25:
            freeze = not freeze
        elif r < .35:
            played += 1
            win = rng.choice([2, 3])
            if rng.random() < .85:
                scores[win] += 1
        elif r < .37:
            played = 0
            scores = {2: 0, 3: 0}
        for team in (2, 3) if rng.random() < .9 else (rng.choice([0, 1, 2, 3]),):
            rows.append({
                "tick": tick,
                "is_freeze_period": rng.choice([freeze, freeze, float(freeze), None]),
                "is_warmup_period": warm if rng.random() < .95 else None,
                "total_rounds_played": played if rng.random() < .97 else float("nan"),
                "round_win_status": rng.choice([0, 1, 2, 3, None]),
                "round_win_reason": rng.choice([1, 7, 8, 9, None, 2.5]),
                "team_rounds_total": scores.get(team, 0) if rng.random() < .97 else None,
                "team_num": team,
                "game_phase": rng.choice([2, 4, 5, None]),
                "steamid": rng.randint(1, 10),
            })
    frame = pd.DataFrame(rows)
    if len(frame) and rng.random() < .2:
        frame = frame.drop(columns=[rng.choice(["game_phase", "round_win_reason", "is_warmup_period"])])
    return frame


PLAYERS = [{"steamid": 1, "team_number": 2}, {"steamid": 2, "team_number": 3}]


def check_round_state(rng, n):
    fast = A._make_round_state(P)
    for _ in range(n):
        frame = rand_state_frame(rng)
        if rng.random() < .5 and len(frame):
            # real parse_ticks frames carry the player name (object/str column): fast path
            frame = frame.assign(name=["p" + str(v) for v in frame["steamid"]])
        if rng.random() < .1 and len(frame) and "game_phase" in frame:
            frame = pd.concat([frame, frame[["game_phase"]]], axis=1)  # duplicate label
        a = P._parse_round_state_transitions(FakeDemo(frame), PLAYERS)
        b = fast(FakeDemo(frame), PLAYERS)
        assert type(a[1]) is type(b[1]) and str(a[1]) == str(b[1]) and same(a[0], b[0]), frame
    for frame in (None, pd.DataFrame(), ValueError("x")):
        a = P._parse_round_state_transitions(FakeDemo(frame), PLAYERS)
        b = fast(FakeDemo(frame), PLAYERS)
        assert same(a[0], b[0]) and type(a[1]) is type(b[1]) and str(a[1]) == str(b[1])
    # review M3: all-numeric frame, int64 upcast to float64 by iterrows (2**53 collapses)
    big = pd.DataFrame({"tick": [1, 2, 3], "steamid": [1, 1, 1], "team_num": [2, 2, 2],
                        "total_rounds_played": [2**53, 2**53 + 1, 2**53 + 2],
                        "is_warmup_period": [0, 0, 0], "is_freeze_period": [0, 0, 0]})
    a = P._parse_round_state_transitions(FakeDemo(big), PLAYERS)
    b = fast(FakeDemo(big), PLAYERS)
    assert same(a[0], b[0]) and type(a[1]) is type(b[1])
    a = P._parse_round_state_transitions(FakeDemo(None), [])
    b = fast(FakeDemo(None), [])
    assert same(a[0], b[0]) and type(a[1]) is type(b[1])


def rand_raw(rng: random.Random):
    keys = list(P.PLAYER_PROPERTIES)[:12] + ["tick", "steamid", "name", "X", "weird key", "attacker_steamid"]
    events = list(R.EVENT_CANDIDATES)[:6] + ["custom_event"]

    def rows():
        if rng.random() < .1:
            return rng.choice([None, []])
        return [{k: 1 for k in rng.sample(keys, rng.randint(0, 6))} for _ in range(rng.randint(0, 30))]

    raw = {"header": {k: 1 for k in rng.sample(["map_name", "server_name", "x"], rng.randint(0, 3))}}
    for name in ("players", "tick_rows", "grenade_rows", "round_rows"):
        if rng.random() < .9:
            raw[name] = rows()
    raw["event_tables"] = {e: rows() for e in rng.sample(events, rng.randint(0, len(events)))}
    return raw


def check_mapping_inventory(rng, n):
    fast = A._make_mapping_inventory(R.mapping_inventory)
    for _ in range(n):
        raw = rand_raw(rng)
        assert same(outcome(R.mapping_inventory, raw), outcome(fast, raw)), raw
    for odd in ({"players": [("a", "b"), "xy"], "tick_rows": [[["unhashable"]]]},
                {"players": [{1: "x"}, {True: "y"}, {1.0: "z"}]},  # review M2
                {"players": [{"a": 1}, {b"a": 1}]},
                [("players", [])]):  # not a dict
        assert same(outcome(R.mapping_inventory, odd), outcome(fast, odd)), odd


def check_digest(rng, n):
    import forensic_audit as F

    fast = A._make_deterministic_digest(F.deterministic_digest)
    default_batch = A._DIGEST_BATCH
    for i in range(n):
        A._DIGEST_BATCH = (1, 2, 5, default_batch)[i % 4]
        value = [rng.choice([1, 1.0, -0.0, float("nan"), float("inf"), True, None, "ç", "a\"b",
                             {"b": [1, {"z": 2, "a": 3}], "a": "x"}, [], {}, 2**70])
                 for _ in range(rng.randint(0, 12))]
        if rng.random() < .3:
            value = {"k": value}  # not a list: official path
        assert outcome(F.deterministic_digest, value) == outcome(fast, value), value
    circular: list = [1, 2, 3]
    circular.append(circular)
    A._DIGEST_BATCH = 1
    assert outcome(F.deterministic_digest, circular) == outcome(fast, circular)
    surrogate = ["ok", "\ud800", "x"]
    assert outcome(F.deterministic_digest, surrogate)[1] == outcome(fast, surrogate)[1]
    A._DIGEST_BATCH = default_batch


def main(iterations: int = 400) -> dict:
    rng = random.Random(20261213)
    check_field_coverage(rng, iterations * 3)
    check_records(rng, iterations)
    check_round_state(rng, iterations)
    check_mapping_inventory(rng, iterations)
    check_digest(rng, iterations)
    import forensic_audit as F

    before = {(m.__name__, n): getattr(m, n) for m, n in (
        (R, "field_coverage"), (P, "field_coverage"), (P, "_records"), (R, "_records"),
        (R, "mapping_inventory"), (P, "mapping_inventory"), (F, "deterministic_digest"),
        (R, "deterministic_digest"), (P, "_parse_round_state_transitions"))}
    done = A.install()
    assert len(done) == len(before) and all(getattr(__import__(m), n) is not f for (m, n), f in before.items())
    assert A.install() == []  # review M4: idempotent
    assert P.mapping_inventory is R.mapping_inventory and R.deterministic_digest is F.deterministic_digest
    A.uninstall()
    assert all(getattr(__import__(m), n) is f for (m, n), f in before.items())
    return {"ok": True, "iterations": iterations, "installed": done,
            "python": sys.version.split()[0], "pandas": pd.__version__, "numpy": np.__version__}


if __name__ == "__main__":
    print(json.dumps(main(int(sys.argv[1]) if len(sys.argv) > 1 else 400)))
