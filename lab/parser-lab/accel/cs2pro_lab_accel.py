"""CS2 PRO PARSER LAB 4.0 — experimental acceleration layer (laboratory only, never production).

The official modules (`services/cs2-demo-parser`, pinned by SHA-256) are NOT edited. When the lab
asks for it, `install()` replaces a few of their functions IN MEMORY with rewrites that must
return exactly the same values (same types, same order, same float/int choices):

* ``raw_evidence.field_coverage`` — one pass per property instead of four passes plus a full
  sort of every tick (the official version calls ``_int``/``_num`` ~10 M times on test60);
* ``parser._parse_round_state_transitions`` — the same state machine, fed from column lists and
  a per-team dict instead of ``DataFrame.iterrows()`` (one pandas Series built per tick) and
  ``DataFrame.at`` lookups;
* ``parser._records`` / ``raw_evidence._records`` — ``to_dict(orient="records")`` rebuilt from
  column lists with the same boxing rule pandas applies (native scalars; ``maybe_box_native``
  for object columns).

Equivalence is proven three ways (docs/parser-lab/PARSER_LAB_4_EQUIVALENCE_REPORT.md): property
tests against the official functions on adversarial inputs (CPython and Pyodide); the whole runner
output compared field by field with the baseline run; and leaf-by-leaf against the CPython
reference with the lab comparator.
``uninstall()`` restores the originals.
"""
from __future__ import annotations

import math
from typing import Any, Iterable, Sequence

_ORIGINALS: dict[tuple[str, str], Any] = {}
_PLAIN = frozenset({str, int, float, bool, type(None)})
_CHUNK = 65_536


# ----------------------------------------------------------------------------- field_coverage
def _make_field_coverage(raw_evidence: Any):
    """v2 (Lab 4.0 E-PY-1b): one column extraction per property, builtin min()/max(), and a
    type fast path (`type(v) is int` / finite `float`) in front of the official `_num`/`_int`
    checks. Values that are not a plain int/float go through the official helpers unchanged."""
    _safe = raw_evidence._safe
    _num = raw_evidence._num
    _int = raw_evidence._int
    isfinite = math.isfinite
    big = 1 << 1000  # beyond this an int may not convert to float: official path (same error)

    original = raw_evidence.field_coverage

    def field_coverage(rows: Sequence[dict[str, Any]], properties: Iterable[str]) -> list[dict[str, Any]]:
        props = sorted(set(properties))
        if not props:
            return []  # official: the loop never runs (and never touches the rows)
        result: list[dict[str, Any]] = []
        total = len(rows)
        # tick of every row decoded ONCE (official: _range() re-decodes and sorts per property).
        # The official code only decodes the ticks of rows that HAVE the property, so a tick it
        # would never look at must not change the outcome: if decoding any tick fails (non-dict
        # row, int too large for a float...), the official function runs instead (review M1).
        try:
            ticks = [v if type(v) is int and -big < v < big else _int(v)
                     for v in [row.get("tick") for row in rows]]
        except Exception:  # noqa: BLE001 - the official path decides what happens
            return original(rows, props)
        for prop in props:
            col = [row.get(prop) for row in rows]
            # identity test only (`None in col` would call __eq__, e.g. on ndarray values)
            idx = [i for i, v in enumerate(col) if v is not None]
            if len(idx) != total:
                values = [col[i] for i in idx]
                tks = [t for t in (ticks[i] for i in idx) if t is not None]
            else:
                values = col
                tks = [t for t in ticks if t is not None]
            # official: numeric = [float(v) for v in values if _num(v) is not None]
            numeric = [float(v) for v in values
                       if ((t := type(v)) is int and -big < v < big) or (t is float and isfinite(v))
                       or (t is not float and not (t is int and -big < v < big) and _num(v) is not None)]
            result.append({
                "property": prop,
                "available": bool(values),
                "rows": len(values),
                "null_percent": round(((total - len(values)) / total) * 100, 3) if total else None,
                "min": min(numeric) if numeric else None,
                "max": max(numeric) if numeric else None,
                "sample": _safe(values[0]) if values else None,
                # official: sorted(...)[0] / [-1] over ints == min()/max()
                "first_tick": min(tks) if tks else None, "last_tick": max(tks) if tks else None,
                "success": True, "error": None,
            })
        return result

    return field_coverage


# ----------------------------------------------------------------------------- _records
def _fast_to_records(frame: Any) -> list[dict[str, Any]] | None:
    """``frame.to_dict(orient="records")`` for a pandas DataFrame, or None when the frame is not
    a plain DataFrame this rewrite covers (then the caller uses the official path)."""
    try:
        import pandas as pd
        from pandas.core.dtypes.cast import maybe_box_native
    except Exception:  # pragma: no cover - pandas is always there in both runtimes
        return None
    if type(frame) is not pd.DataFrame:
        return None
    columns = frame.columns.tolist()
    if not columns or len(set(columns)) != len(columns):
        # no columns (pandas versions differ here: 3.1.1 gives one {} per row) or duplicate
        # labels: keep the official path, whatever this pandas does
        return None
    import numpy as np
    from pandas.api.extensions import ExtensionDtype

    # E-MEM-1: rows are built CHUNK rows at a time, so only one chunk of column lists exists
    # next to the finished dicts (the whole-frame column lists cost ~8 bytes x rows x columns).
    readers = []
    for i in range(len(columns)):
        series = frame.iloc[:, i]
        raw = series._values
        dtype = series.dtype
        nd = getattr(raw, "_ndarray", None)
        box = dtype == np.dtype(object) or isinstance(dtype, ExtensionDtype)
        # itertuples() iterates each column: an ndarray yields .item() per element (== tolist()),
        # anything else (extension arrays, datetimes) yields its own scalars (== list()).
        if isinstance(raw, np.ndarray) and raw.dtype.kind in "biufc":
            readers.append((raw, "tolist", box))
        elif (isinstance(dtype, pd.StringDtype) and dtype.storage == "python"
              and isinstance(nd, np.ndarray) and nd.dtype == np.dtype(object)):
            # E-PY-3b: python-storage string array iterates element by element through
            # __getitem__; its backing object array holds the very same objects (str / NA value)
            readers.append((nd, "tolist", box))
        else:
            readers.append((series, "iter", box))
    out: list[dict[str, Any]] = []
    total = len(frame)
    for start in range(0, total, _CHUNK):
        stop = min(start + _CHUNK, total)
        lists = []
        for source, how, box in readers:
            values = source[start:stop].tolist() if how == "tolist" else list(source.iloc[start:stop])
            # same boxing rule as DataFrame.to_dict: object and extension dtypes ->
            # maybe_box_native, which returns plain str/int/float/bool/None unchanged
            if box:
                values = [v if type(v) in _PLAIN else maybe_box_native(v) for v in values]
            lists.append(values)
        out.extend(dict(zip(columns, row)) for row in zip(*lists))
        del lists
    return out


def _make_parser_records(original):
    def _records(frame: Any) -> list[dict[str, Any]]:
        if frame is None or isinstance(frame, list):
            return original(frame)
        rows = _fast_to_records(frame)
        if rows is None:
            return original(frame)
        return [row for row in rows if isinstance(row, dict)]

    return _records


def _make_raw_records(original, raw_evidence: Any):
    _safe = raw_evidence._safe

    def _records(frame: Any) -> list[dict[str, Any]]:
        if frame is None or isinstance(frame, list):
            return original(frame)
        rows = _fast_to_records(frame)
        if rows is None:
            return original(frame)
        return [_safe(row) for row in rows if isinstance(row, dict)]

    return _records


# ----------------------------------------------------------------------------- round transitions
def _make_round_state(parser: Any):
    P = parser

    def _parse_round_state_transitions(demo: Any, players: list[dict[str, Any]]):
        method = getattr(demo, "parse_ticks", None)
        if not callable(method):
            return None, AttributeError("parse_ticks is unavailable")
        chosen = P._round_state_players(players)
        if not chosen:
            return None, ValueError("no observed player per side for the game-state round audit")
        candidates: list[dict[str, Any]] = []
        ends: list[dict[str, Any]] = []
        end_counters: dict[int, int] = {}
        counter_resets: list[dict[str, Any]] = []
        previous: dict[str, Any] | None = None
        import numpy as np

        side_teams = P._SIDE_TEAM_NUMBERS
        state_int = P._state_int
        state_bool = P._state_bool
        try:
            frame = method(list(P.ROUND_STATE_PROPERTIES), players=chosen)
            if frame is None or len(frame) == 0:
                return {"round_starts": [], "round_ends": []}, None
            frame = frame.sort_values("tick", kind="stable")
            heads = frame.groupby("tick", sort=True).first()
            sides = frame[frame["team_num"].isin(side_teams)]
            scores = (
                sides.groupby(["tick", "team_num"])["team_rounds_total"].max().unstack()
                if len(sides) else None
            )
            # official: `for tick, head in heads.iterrows()` + `head.get(col)`. iterrows() returns
            # each row as a Series of the frame's COMMON dtype. Real parse_ticks frames carry a
            # string `name` column, so that dtype is object and every cell keeps its own value:
            # then reading the columns directly gives the same values. Otherwise (all-numeric
            # frame: int64 -> float64 upcast; duplicate labels: head.get() returns a Series) the
            # values are taken through iterrows() exactly as the official code does (review M3).
            from pandas.core.dtypes.cast import find_common_type

            index = heads.index.tolist()
            exact = (not heads.columns.has_duplicates
                     and find_common_type(list(heads.dtypes)) == np.dtype(object))
            if exact:
                cols = set(heads.columns)

                def column(name: str) -> list[Any]:
                    return heads[name].tolist() if name in cols else [None] * len(index)
            else:
                head_rows = [head for _, head in heads.iterrows()]

                def column(name: str) -> list[Any]:
                    return [head.get(name) for head in head_rows]

            warm_c = column("is_warmup_period")
            freeze_c = column("is_freeze_period")
            played_c = column("total_rounds_played")
            phase_c = column("game_phase")
            reason_c = column("round_win_reason")
            status_c = column("round_win_status")
            team_cols: dict[int, dict[Any, Any]] = {}
            if scores is not None:
                for team in side_teams:
                    if team in scores.columns:
                        team_cols[team] = dict(zip(scores.index.tolist(), scores[team].tolist()))
            for i, raw_tick in enumerate(index):
                tick = int(raw_tick)
                warmup = state_bool(warm_c[i]) is True
                live_freeze = state_bool(freeze_c[i]) is True and not warmup
                played = state_int(played_c[i])
                team_scores: dict[int, int] = {}
                for team in side_teams:
                    by_tick = team_cols.get(team)
                    if by_tick is not None and tick in by_tick:
                        value = state_int(by_tick[tick])
                        if value is not None:
                            team_scores[team] = value
                phase = state_int(phase_c[i])
                state = {"live_freeze": live_freeze, "warmup": warmup, "played": played, "scores": team_scores}
                if previous is None:
                    if not warmup:
                        candidates.append({"tick": tick, "phase": phase,
                                           "derived_from": "game_state.first_observed_live_tick"})
                else:
                    if live_freeze and not previous["live_freeze"]:
                        candidates.append({"tick": tick, "phase": phase,
                                           "derived_from": "game_state.is_freeze_period"})
                    elif previous["warmup"] and not warmup:
                        candidates.append({"tick": tick, "phase": phase,
                                           "derived_from": "game_state.is_warmup_period"})
                    if (not warmup and played is not None and previous["played"] is not None
                            and played == previous["played"] + 1):
                        end: dict[str, Any] = {"tick": tick,
                                               "derived_from": "game_state.total_rounds_played"}
                        reason = state_int(reason_c[i])
                        if reason is not None:
                            end["reason"] = reason
                        status = state_int(status_c[i])
                        before = previous["scores"]
                        changed = [team for team in side_teams
                                   if team_scores.get(team) != before.get(team)]
                        increased = [team for team in side_teams
                                     if team in team_scores and team in before
                                     and team_scores[team] - before[team] == 1]
                        if status in side_teams and changed == [status] and increased == [status]:
                            end["winner"] = status
                            end["winner_check"] = "agree"
                        elif status in side_teams or changed or increased:
                            end["winner_check"] = "disagree"
                        else:
                            end["winner_check"] = "missing"
                        ends.append(end)
                        end_counters[tick] = played
                    if (played is not None and previous["played"] is not None
                            and played < previous["played"]):
                        counter_resets.append({"tick": tick, "rounds_after": played,
                                               "derived_from": "game_state.total_rounds_played"})
                previous = state
            del frame, heads, sides, scores
        except BaseException as exc:  # noqa: BLE001 - recorded as evidence
            P._reraise_non_demo_failure(exc)
            return None, exc
        out: dict[str, Any] = {"round_starts": P._segment_round_starts(candidates, ends), "round_ends": ends}
        if counter_resets:
            out["counter_resets"] = counter_resets
            out["end_counters"] = end_counters
        return out, None

    return _parse_round_state_transitions


# ----------------------------------------------------------------------------- mapping_inventory
def _skeleton(rows: Any) -> Any:
    """One stand-in per distinct key sequence. mapping_inventory only ever does `for key in row`
    on these rows, so the stand-ins give it the same set of observed keys."""
    if not isinstance(rows, list):
        return rows
    shapes = dict.fromkeys(tuple(row) for row in rows)
    # Keys of different types can be equal as dict keys (1, 1.0, True) but give different
    # f"{name}.{key}" strings: only plain str keys are deduplicated (review M2).
    for keys in shapes:
        for key in keys:
            if type(key) is not str:
                raise TypeError("non-str key")
    return [dict.fromkeys(keys) for keys in shapes]


def _make_mapping_inventory(original):
    def mapping_inventory(raw: dict[str, Any]) -> list[dict[str, Any]]:
        if type(raw) is not dict:
            return original(raw)
        try:
            light = dict(raw)
            for name in ("players", "tick_rows", "grenade_rows", "round_rows"):
                if name in raw:
                    light[name] = _skeleton(raw[name])
            tables = raw.get("event_tables")
            if isinstance(tables, dict):
                light["event_tables"] = {key: _skeleton(rows) for key, rows in tables.items()}
        except TypeError:  # an unhashable key/row shape: the official path, unchanged
            return original(raw)
        return original(light)

    return mapping_inventory


# ----------------------------------------------------------------------------- deterministic_digest
_DIGEST_BATCH = 4_096


def _make_deterministic_digest(original):
    """E-MEM-2: the official digest is sha256(json.dumps(value, sort_keys=True,
    separators=(",", ":"), ensure_ascii=False).encode()). For a long top-level list that text is
    built whole (the grenade samples: hundreds of MB of str + bytes + encoder fragments). The JSON
    of a list is "[" + ",".join(json of each item) + "]", so hashing the same encoder's output
    batch by batch gives the SAME bytes, hence the same digest, with batch-sized memory."""
    import hashlib
    import json

    def deterministic_digest(value: Any) -> str:
        if type(value) is not list or len(value) <= _DIGEST_BATCH:
            return original(value)
        encoder = json.JSONEncoder(sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        digest = hashlib.sha256(b"[")
        for start in range(0, len(value), _DIGEST_BATCH):
            text = encoder.encode(value[start:start + _DIGEST_BATCH])  # "[a,b,...]"
            if start:
                digest.update(b",")
            digest.update(text[1:-1].encode())
        digest.update(b"]")
        return digest.hexdigest()

    return deterministic_digest


# ----------------------------------------------------------------------------- install
def install(parts: Iterable[str] = ("field_coverage", "records", "round_state", "mapping_inventory",
                                    "digest")) -> list[str]:
    import parser as P  # the official module, already imported by the runner
    import raw_evidence as R

    if _ORIGINALS:
        return []  # already installed: never wrap the copies again (review M4)
    done = []
    parts = set(parts)

    def swap(module: Any, name: str, new: Any) -> None:
        _ORIGINALS.setdefault((module.__name__, name), getattr(module, name))
        setattr(module, name, new)
        done.append(f"{module.__name__}.{name}")

    if "field_coverage" in parts:
        fc = _make_field_coverage(R)
        swap(R, "field_coverage", fc)
        if getattr(P, "field_coverage", None) is _ORIGINALS[("raw_evidence", "field_coverage")]:
            swap(P, "field_coverage", fc)  # parser imported the name directly
    if "records" in parts:
        swap(P, "_records", _make_parser_records(_ORIGINALS.get(("parser", "_records"), P._records)))
        swap(R, "_records", _make_raw_records(_ORIGINALS.get(("raw_evidence", "_records"), R._records), R))
    if "mapping_inventory" in parts:
        mi = _make_mapping_inventory(R.mapping_inventory)
        swap(R, "mapping_inventory", mi)
        if getattr(P, "mapping_inventory", None) is _ORIGINALS[("raw_evidence", "mapping_inventory")]:
            swap(P, "mapping_inventory", mi)
    if "digest" in parts:
        import forensic_audit as F

        dd = _make_deterministic_digest(F.deterministic_digest)
        swap(F, "deterministic_digest", dd)
        if getattr(R, "deterministic_digest", None) is _ORIGINALS[("forensic_audit", "deterministic_digest")]:
            swap(R, "deterministic_digest", dd)  # raw_evidence imported the name directly
    if "round_state" in parts:
        swap(P, "_parse_round_state_transitions", _make_round_state(P))
    return done


def uninstall() -> None:
    import sys

    for (module_name, name), original in _ORIGINALS.items():
        module = sys.modules.get(module_name)
        if module is not None:
            setattr(module, name, original)
    _ORIGINALS.clear()
