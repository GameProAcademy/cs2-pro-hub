"""demoparser2 execution boundary.

Only this module touches the parser library. Its job is narrow on purpose:

1. run demoparser2 0.42.2 and collect RAW material (header + event tables),
   preserving unreadable streams as unknown instead of empty;
2. enrich event rows with parser-native round/timing context when available;
3. remove warmup observations before they can enter the APP contract;
4. reject structurally truncated demos before any partial observations can be
   returned;
5. translate parser failures into semantic demo failures and let unrelated
   failures bubble to app.py as PARSER_ERROR;
6. hand the resulting raw material to adapter.py, which owns the final
   RawParserOutput translation.

The parser model and APP contract remain separate. No score/team identity is
invented, and every timing value comes from parser-native evidence or a real
header tickrate. Unknown is never converted to zero/false.

Known limitation: parse runs in a worker thread via asyncio.to_thread. A
PARSE_TIMEOUT frees the HTTP request but does not interrupt the native parser
call already in flight.
"""

from __future__ import annotations

import asyncio
from typing import Any

from adapter import build_raw_parser_output
from trajectory import parse_round_trajectories
from capability_catalog import catalog_payload
from demo_integrity import validate_demo_structure
from errors import CorruptedDemoError, InvalidDemoError, UnsupportedDemoError
from forensic_audit import (
    TICK_INTERVAL_SIZE,
    TICK_PROPERTY_BATCH_SIZE,
    build_tick_coverage,
    build_tick_domain_source,
    build_tick_intervals,
    merge_property_summaries,
    summarize_rows,
)
from raw_evidence import (
    EVENT_CANDIDATES,
    PLAYER_PROPERTIES,
    TICK_SAMPLE_LIMIT,
    build_gates,
    build_manifest,
    build_forensic_contract_v2,
    event_coverage,
    field_coverage,
    mapping_inventory,
    raw_events,
    safe_error,
)

_INVALID_SIGNATURES = (
    "not a valid demo",
    "invalid demo",
    "invalid header",
    "unknown magic",
    "wrong magic",
    "hl2demo",
    "failed to read header",
)
_CORRUPTED_SIGNATURES = (
    "unexpected eof",
    "unexpected end of file",
    "truncated",
    "corrupt",
    "malformed packet",
)
_UNSUPPORTED_SIGNATURES = (
    "unsupported demo",
    "csgo demo",
    "protocol version",
    "unsupported protocol",
)

_EVENT_TABLES = tuple(name for name in EVENT_CANDIDATES if name not in ("round_start", "round_end"))

# These are documented demoparser2 game-state properties and are used only as
# context. If a particular event stream cannot expose them, the parser falls
# back to the plain event stream rather than treating the whole demo as bad.
_EVENT_OTHER_PROPS = ("total_rounds_played", "is_warmup_period", "game_time")

# spatial-v1 layer A: the acting/affected player's position read by demoparser2 at the event's
# own tick. Only these events carry it; positions are never sampled per tick here.
_EVENT_POSITION_PROPS = ("X", "Y", "Z")
_POSITION_EVENTS = frozenset({"player_death"})


# Conditions that describe the PROCESS, not the demo: resource exhaustion and
# cancellation/shutdown. A capability handler must never record them as "this
# stream has no data" and carry on, because downstream that is indistinguishable
# from a demo that legitimately lacks the stream. They end the parse instead.
# (demoparser2 Rust panics surface as pyo3 PanicException, a BaseException that
# is NOT in this tuple: those remain capability-level evidence as before.)
NON_DEMO_FAILURES: tuple[type[BaseException], ...] = (
    MemoryError,
    KeyboardInterrupt,
    SystemExit,
    GeneratorExit,
    asyncio.CancelledError,
)


def _reraise_non_demo_failure(exc: BaseException) -> None:
    if isinstance(exc, NON_DEMO_FAILURES):
        raise exc


def classify_parser_exception(exc: BaseException) -> BaseException:
    """Return a semantic demo error when there is positive evidence, else exc."""
    if isinstance(exc, NON_DEMO_FAILURES):
        # Never relabel resource exhaustion or cancellation as a property of
        # the demo, whatever words its message happens to contain.
        return exc
    message = str(exc).lower()
    if any(token in message for token in _CORRUPTED_SIGNATURES):
        return CorruptedDemoError(str(exc))
    if any(token in message for token in _UNSUPPORTED_SIGNATURES):
        return UnsupportedDemoError(str(exc))
    if any(token in message for token in _INVALID_SIGNATURES):
        return InvalidDemoError(str(exc))
    return exc


#: Server Parser Lab 1.0: B1 (batched events) and B5/B6 (column-wise records) reproduce the
#: exact behaviour of these dependency versions, which is what the A x B equivalence proved.
#: With any other installed version both fall back to the original code paths of engine A.
_PROVEN_DEPENDENCY_VERSIONS = {"demoparser2": "0.42.2", "pandas": "3.1.1", "numpy": "2.5.5"}
_PROVEN_CACHE: list[bool] = []


def _dependency_versions_proven() -> bool:
    if not _PROVEN_CACHE:
        try:
            from importlib.metadata import version

            proven = all(version(name) == wanted for name, wanted in _PROVEN_DEPENDENCY_VERSIONS.items())
        except Exception:  # noqa: BLE001 - unknown versions are never trusted
            proven = False
        _PROVEN_CACHE.append(proven)
    return _PROVEN_CACHE[0]


_FAST_RECORD_KINDS = frozenset("biuf")  # numpy bool, signed int, unsigned int, float


def _fast_column_values(series: Any) -> list[Any] | None:
    """Python values of one column, as ``to_dict(orient="records")`` boxes them, or None.

    Only column types whose boxing is proven identical are accepted: numpy bool/int/uint/float
    (``tolist`` returns Python bool/int/float, NaN stays a float NaN) and pandas' string dtype
    with NaN as missing value (``tolist`` returns ``str`` or that same float NaN). Equal strings
    and equal non-zero, non-NaN numbers are shared as one object, which only lowers memory. Any
    other column type returns None and the caller uses ``to_dict`` for the whole frame.
    """
    import numpy as np  # demoparser2 already depends on numpy/pandas
    import pandas as pd

    dtype = series.dtype
    if isinstance(dtype, np.dtype) and dtype.kind in _FAST_RECORD_KINDS:
        values = series.tolist()
        if dtype.kind in "iuf":
            # Server Parser Lab 1.0 (B6): equal numbers of one column become one shared object
            # (memory only; values, types and order are unchanged). Zero (0.0 vs -0.0 compare
            # equal) and NaN (never equal to itself) are not shared: they stay the exact objects
            # tolist returned.
            numbers: dict[Any, Any] = {}
            return [value if value == 0 or value != value else numbers.setdefault(value, value) for value in values]
        return values
    if isinstance(dtype, pd.StringDtype) and dtype.na_value is not pd.NA and dtype.na_value != dtype.na_value:
        values = series.tolist()
        shared: dict[str, str] = {}
        return [shared.setdefault(value, value) if type(value) is str else value for value in values]
    return None


def _fast_records(frame: Any) -> list[dict[str, Any]] | None:
    """Server Parser Lab 1.0 (B5): the rows of ``frame.to_dict(orient="records")``, built column
    by column (~2x faster, fewer temporary objects). None when any column is outside the proven
    types, when the columns are not unique, or when the input is not a plain pandas DataFrame."""
    try:
        import pandas as pd
    except Exception:  # pragma: no cover - pandas ships with demoparser2
        return None
    if not _dependency_versions_proven() or type(frame) is not pd.DataFrame or not frame.columns.is_unique:
        return None
    names = frame.columns.tolist()
    columns: list[list[Any]] = []
    for position in range(len(names)):
        values = _fast_column_values(frame.iloc[:, position])
        if values is None:
            return None
        columns.append(values)
    if not names:
        return [{} for _ in range(len(frame.index))]
    return [dict(zip(names, row)) for row in zip(*columns)]


def _records(frame: Any) -> list[dict[str, Any]]:
    """Normalise a pandas DataFrame (or list) into plain records."""
    if frame is None:
        return []
    if isinstance(frame, list):
        return [row for row in frame if isinstance(row, dict)]
    fast = _fast_records(frame)
    if fast is not None:
        return fast
    to_dict = getattr(frame, "to_dict", None)
    if callable(to_dict):
        rows = to_dict(orient="records")
        return [row for row in rows if isinstance(row, dict)]
    return []


def _parse_event_with_context(
    demo: Any, name: str
) -> tuple[list[dict[str, Any]] | None, BaseException | None]:
    """Read one event stream and preserve its final parser failure.

    demoparser2 0.42.2 declares ``parse_event(event_name, *, player=None, other=None)``: the
    properties are keyword-only. The previous positional call always raised TypeError and fell
    back to the plain stream, so ``_EVENT_OTHER_PROPS`` never reached production rows. This call
    keeps that effective behaviour (no ``other`` props: enabling them changes round/tick
    inference and needs its own validation) and only adds the player's X/Y/Z for the events in
    ``_EVENT_POSITION_PROPS`` (spatial-v1 layer A). The adapter already maps ``attacker_X``/
    ``user_X`` to ``position``/``victim_position``.
    """
    try:
        player = list(_EVENT_POSITION_PROPS) if name in _POSITION_EVENTS else []
        frame = demo.parse_event(name, player=player) if player else demo.parse_event(name)
        return _records(frame), None
    except Exception as first:
        _reraise_non_demo_failure(first)
        try:
            frame = demo.parse_event(name)
            return _records(frame), None
        except Exception as exc:
            _reraise_non_demo_failure(exc)
            return None, exc


def _prefetch_plain_event_frames(demo: Any, names: list[str]) -> dict[str, Any]:
    """Server Parser Lab 1.0 (B1): read every plain event stream in ONE pass over the demo.

    ``parse_event`` walks the whole demo once per event (45-60 passes per match); demoparser2's
    ``parse_events`` returns the same frames from a single pass. Only events read WITHOUT extra
    properties are batched (``_POSITION_EVENTS`` keep their own call with player X/Y/Z), so each
    frame is the one ``parse_event(name)`` returns. Any failure of the batch returns nothing and
    the caller falls back to the original per-event path, which then behaves exactly as before.

    A requested name missing from a successful batch has no rows: demoparser2 0.42.2
    (src/python/src/lib.rs) skips an event with 0 rows in ``series_from_multiple_events``, while
    ``parse_event`` turns the same 0-row case (``DemoParserError::NoEvents``) into an empty list.
    Any other conversion error fails the whole batch (``?``), which takes the fallback above. So
    such a name gets ``[]``, exactly what ``parse_event(name)`` returns, without another pass over
    the demo. Process-level failures still end the parse.
    """
    method = getattr(demo, "parse_events", None)
    plain = [name for name in names if name not in _POSITION_EVENTS]
    if not callable(method) or not plain or not _dependency_versions_proven():
        return {}
    try:
        pairs = method(plain)
        frames: dict[str, Any] = {}
        for item in pairs:
            name, frame = item
            frames[str(name)] = frame
        for name in plain:
            frames.setdefault(name, [])  # 0 rows: what parse_event(name) returns
        return frames
    except BaseException as exc:  # noqa: BLE001 - the per-event path reproduces the original result
        _reraise_non_demo_failure(exc)
        return {}


def _parse_round_end_game_phase(demo: Any) -> list[dict[str, int]] | None:
    """PM6 C: CCSGameRules m_gamePhase at the tick of every round_end.

    Read in its own call so the governed RAW round_end rows keep their reviewed shape.
    ``game_phase`` = 5 (GAMEPHASE_MATCH_ENDED) on the final round_end is the HIGH-reliability
    official end signal of ``cs2.match-integrity.v1`` (docs/pm6/PM6_MATCH_INTEGRITY.md). None
    means the property could not be read (never guessed); rows without a finite phase are
    skipped, not zeroed.
    """
    try:
        frame = demo.parse_event("round_end", other=["game_phase"])
    except Exception as exc:  # noqa: BLE001 - absence is evidence, the gate fails closed
        _reraise_non_demo_failure(exc)
        return None
    out: list[dict[str, int]] = []
    for row in _records(frame):
        tick, phase = row.get("tick"), row.get("game_phase")
        if isinstance(tick, bool) or isinstance(phase, bool):
            continue
        try:
            tick_i, phase_i = int(tick), int(phase)
        except (TypeError, ValueError, OverflowError):
            continue
        if phase == phase and tick == tick:  # NaN-safe
            out.append({"tick": tick_i, "game_phase": phase_i})
    return out


def _available_events(demo: Any) -> tuple[set[str], BaseException | None]:
    method = getattr(demo, "list_game_events", None)
    if not callable(method):
        return set(EVENT_CANDIDATES), AttributeError("list_game_events is unavailable")
    try:
        return {str(name) for name in method()}, None
    except BaseException as exc:  # noqa: BLE001 - recorded as evidence
        _reraise_non_demo_failure(exc)
        return set(EVENT_CANDIDATES), exc


def _parse_ticks(
    demo: Any, sample_ticks: list[int]
) -> tuple[list[dict[str, Any]], BaseException | None]:
    method = getattr(demo, "parse_ticks", None)
    if not callable(method):
        return [], AttributeError("parse_ticks is unavailable")
    try:
        # The capability is intentionally sampled at deterministic round/event
        # ticks. Asking demoparser2 for every tick would produce an unbounded
        # response before the APP can enforce its payload ceiling.
        if not sample_ticks:
            return [], ValueError("no deterministic event ticks available for sampling")
        frame = method(list(PLAYER_PROPERTIES), ticks=sample_ticks)
        rows = _records(frame)
        if len(rows) <= TICK_SAMPLE_LIMIT:
            return rows, None
        step = max(1, len(rows) // TICK_SAMPLE_LIMIT)
        return rows[::step][:TICK_SAMPLE_LIMIT], None
    except BaseException as exc:  # noqa: BLE001 - recorded as evidence
        _reraise_non_demo_failure(exc)
        return [], exc


def _parse_round_sides(
    demo: Any, start_ticks: list[int]
) -> tuple[dict[int, dict[str, str]], BaseException | None]:
    """D29: each player's side at each round's start tick, read directly from the entity.

    The general tick sample is capped (TICK_SAMPLE_LIMIT) and thinned across ALL event
    ticks, so a round's start tick usually kept one or two players: per-round sides were
    missing and trades, KAST and clutches could not be evaluated (production Dust2/Mirage).
    This is ONE bounded read of the single `team_num` property at the round start ticks
    only. A player observed with two different sides at the same tick is dropped (no
    guess); spectators/unassigned (team_num not 2/3) are not sides.
    """
    method = getattr(demo, "parse_ticks", None)
    if not callable(method):
        return {}, AttributeError("parse_ticks is unavailable")
    ticks = sorted({tick for tick in start_ticks if isinstance(tick, int) and not isinstance(tick, bool)})
    if not ticks:
        return {}, ValueError("no round start ticks")
    try:
        rows = _records(method(["team_num"], ticks=ticks))
    except BaseException as exc:  # noqa: BLE001 - recorded as evidence
        _reraise_non_demo_failure(exc)
        return {}, exc
    wanted = set(ticks)
    sides: dict[int, dict[str, str]] = {}
    conflicts: set[tuple[int, str]] = set()
    for row in rows:
        tick = row.get("tick")
        if not isinstance(tick, int) or isinstance(tick, bool) or tick not in wanted:
            continue
        steam_id = _steam_id(row)
        side = _side_from_tick(row)
        if steam_id is None or side is None:
            continue
        previous = sides.setdefault(tick, {}).get(steam_id)
        if previous is not None and previous != side:
            conflicts.add((tick, steam_id))
        sides[tick][steam_id] = side
    for tick, steam_id in conflicts:
        sides[tick].pop(steam_id, None)
    return {tick: by_player for tick, by_player in sides.items() if by_player}, None


ECONOMY_START_PROPS = ("team_num", "balance", "start_balance", "current_equip_value", "round_start_equip_value")
# PM4 (R5.8.31): cash_spent_this_round at the round end tick is what the player spent in that
# round (purchases are only possible inside the buy window; 679/679 player-rounds identical to the
# value at buytime_ended in the corpus, and the only reading available on HLTV demos).
ECONOMY_END_PROPS = ("team_num", "balance", "cash_spent_this_round")


def _parse_round_economy(
    demo: Any, start_ticks: list[Any], end_ticks: list[Any]
) -> tuple[dict[str, dict[int, dict[str, dict[str, int | float]]]], BaseException | None]:
    """D33: each player's economy at each round boundary, read directly from the entity.

    Production evidence (2026-10-28, 630 player-rounds of Dust2/Mirage/Cache): money_start
    and equipment_value were stored for 9 and money_end for 13, because they were read from
    the capped, thinned general tick sample (the defect D29 fixed for sides). The Dust2 DEM
    holds all 10 players' balances at every round start tick.

    Two bounded reads: the start props at the round start ticks and the balance at the round
    end ticks. Semantics are the ones the contract already declares:
      * money_start     = start_balance (the game's own round-start account), else balance;
      * equipment_value = round_start_equip_value (equipment held when the round started,
                          before buying), else current_equip_value;
      * money_end       = balance at the round end tick.
      * money_spent     = cash_spent_this_round at the round end tick (PM4, R5.8.31): what the
                          player spent in that round; buying is only possible in the buy window.
    Only players on a side (team_num 2/3) are kept; a value that is missing or not finite is
    absent (never 0); zero is kept as zero. Two different values for one player at one tick
    drop that player's field at that tick (no guess).
    """
    method = getattr(demo, "parse_ticks", None)
    if not callable(method):
        return {}, AttributeError("parse_ticks is unavailable")

    def _ticks(values: list[Any]) -> list[int]:
        return sorted({t for t in values if isinstance(t, int) and not isinstance(t, bool) and t >= 0})

    starts, ends = _ticks(start_ticks), _ticks(end_ticks)
    if not starts and not ends:
        return {}, ValueError("no round boundary ticks")

    def _read(props: tuple[str, ...], ticks: list[int], fields: dict[str, tuple[str, ...]]):
        out: dict[int, dict[str, dict[str, int | float]]] = {}
        if not ticks:
            return out
        wanted = set(ticks)
        conflicts: set[tuple[int, str, str]] = set()
        for row in _records(method(list(props), ticks=ticks)):
            tick = row.get("tick")
            if not isinstance(tick, int) or isinstance(tick, bool) or tick not in wanted:
                continue
            steam_id = _steam_id(row)
            if steam_id is None or _side_from_tick(row) is None:
                continue
            by_field = out.setdefault(tick, {})
            for field, sources in fields.items():
                value = None
                for source in sources:
                    value = _finite_number(row.get(source))
                    if value is not None:
                        break
                if value is None:
                    continue
                previous = by_field.setdefault(field, {}).get(steam_id)
                if previous is not None and previous != value:
                    conflicts.add((tick, field, steam_id))
                by_field[field][steam_id] = value
        for tick, field, steam_id in conflicts:
            out[tick][field].pop(steam_id, None)
        return out

    try:
        start = _read(ECONOMY_START_PROPS, starts, {
            "money_start": ("start_balance", "balance"),
            "equipment_value": ("round_start_equip_value", "current_equip_value"),
        })
        end = _read(ECONOMY_END_PROPS, ends, {
            "money_end": ("balance",),
            "money_spent": ("cash_spent_this_round",),
        })
    except BaseException as exc:  # noqa: BLE001 - recorded as evidence
        _reraise_non_demo_failure(exc)
        return {}, exc
    return {"start": start, "end": end, "start_ticks": starts, "end_ticks": ends}, None


def _discover_updated_fields(demo: Any) -> tuple[list[str], BaseException | None]:
    """Use the versioned parser discovery API without pretending it is static metadata."""
    method = getattr(demo, "list_updated_fields", None)
    if not callable(method):
        return [], AttributeError("list_updated_fields is unavailable")
    try:
        discovered: set[str] = set()
        for item in method() or []:
            if isinstance(item, str) and item.strip():
                discovered.add(item.strip())
            elif isinstance(item, (list, tuple)):
                for value in item:
                    if isinstance(value, str) and value.strip():
                        discovered.add(value.strip())
            elif isinstance(item, dict):
                for key in ("name", "field", "property"):
                    value = item.get(key)
                    if isinstance(value, str) and value.strip():
                        discovered.add(value.strip())
        return sorted(discovered), None
    except BaseException as exc:  # noqa: BLE001 - retained as forensic evidence
        _reraise_non_demo_failure(exc)
        return [], exc


def _audit_full_tick_domain(
    demo: Any, properties: list[str], playback_ticks: int | None,
    *, tick_domain_source: dict[str, Any] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """Audit every tick for deterministic property batches with bounded DataFrames.

    The API is invoked only with explicit bounded tick intervals. When the
    installed runtime cannot provide an independently authoritative expected
    domain, the proof is BLOCKED and no unbounded fallback is attempted.
    """
    method = getattr(demo, "parse_ticks", None)
    source = tick_domain_source or build_tick_domain_source(playback_ticks)
    if not callable(method):
        error = AttributeError("parse_ticks is unavailable")
        unavailable = summarize_rows([], properties, attempted=False)
        for item in unavailable:
            item.update({"classification": "UNAVAILABLE", "parse_success": False, "reason": "demoparser2.parse_ticks API is unavailable."})
        return build_tick_coverage(batches=[], playback_ticks=playback_ticks, tick_domain_source=source), unavailable
    intervals = build_tick_intervals(source, TICK_INTERVAL_SIZE)
    if not intervals:
        unavailable = summarize_rows([], properties, attempted=False)
        for item in unavailable:
            item.update({"classification": "UNAVAILABLE", "parse_success": False, "reason": "Authoritative expected tick domain is unavailable."})
        return build_tick_coverage(batches=[], playback_ticks=playback_ticks, tick_domain_source=source), unavailable
    batches: list[dict[str, Any]] = []
    interval_summaries: list[dict[str, Any]] = []
    for start in range(0, len(properties), TICK_PROPERTY_BATCH_SIZE):
        requested = properties[start:start + TICK_PROPERTY_BATCH_SIZE]
        for first_tick, last_tick in intervals:
            try:
                requested_ticks = list(range(first_tick, last_tick + 1))
                rows = _records(method(requested, ticks=requested_ticks))
                tick_values = sorted({row.get("tick") for row in rows if isinstance(row.get("tick"), int)})
                players = sorted({str(value) for row in rows for value in [row.get("steamid", row.get("player_steamid"))] if value is not None})
                batches.append({"properties": requested, "requested_interval": [first_tick, last_tick], "row_count": len(rows), "ticks": tick_values, "players": players})
                for summary in summarize_rows(rows, requested):
                    summary["interval_digest"] = [first_tick, last_tick, summary.get("property")]
                    interval_summaries.append(summary)
                del rows
            except BaseException as exc:  # noqa: BLE001 - fail-closed evidence
                # Do not keep issuing parse_ticks for the remaining intervals
                # after the process ran out of memory or was cancelled.
                _reraise_non_demo_failure(exc)
                kind, message = safe_error(exc)
                batches.append({"properties": requested, "requested_interval": [first_tick, last_tick], "row_count": 0, "ticks": [], "players": [], "error": f"{kind}: {message}"})
                for summary in summarize_rows([], requested, error=exc):
                    summary["interval_digest"] = [first_tick, last_tick, summary.get("property")]
                    interval_summaries.append(summary)
    summaries = merge_property_summaries(interval_summaries)
    return build_tick_coverage(batches=batches, playback_ticks=playback_ticks, tick_domain_source=source), summaries


def _parse_grenades(demo: Any) -> tuple[list[dict[str, Any]], BaseException | None]:
    method = getattr(demo, "parse_grenades", None)
    if not callable(method):
        return [], AttributeError("parse_grenades is unavailable")
    try:
        return _records(method()), None
    except BaseException as exc:  # noqa: BLE001 - recorded as evidence
        _reraise_non_demo_failure(exc)
        return [], exc


def _steam_id(row: dict[str, Any]) -> str | None:
    value = row.get("player_steamid", row.get("steamid"))
    if isinstance(value, int) and value > 0:
        return str(value)
    if isinstance(value, str) and value.isdigit() and int(value) > 0:
        return value
    return None


def _side_from_tick(row: dict[str, Any]) -> str | None:
    value = row.get("team_num", row.get("team_number"))
    if value in (2, "2", "T", "TERRORIST"):
        return "T"
    if value in (3, "3", "CT"):
        return "CT"
    return None


def _finite_number(value: Any) -> int | float | None:
    import math
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return value if math.isfinite(float(value)) else None


ROUND_STATE_PROPERTIES: tuple[str, ...] = (
    "is_freeze_period", "is_warmup_period", "total_rounds_played",
    "round_win_status", "round_win_reason", "team_rounds_total", "team_num", "game_phase",
)
# CCSGameRules::m_gamePhase value once the match has ended (demoparser2 game_phase).
GAME_PHASE_MATCH_ENDED = 5
# Game-rules values are identical for every player row of a tick. Reading them for
# a few players per side (in ONE pass over the demo) bounds rows and memory.
ROUND_STATE_PLAYERS_PER_SIDE = 2
_SIDE_TEAM_NUMBERS = (2, 3)


def _native(value: Any) -> Any:
    """numpy/pandas scalars -> Python scalars (np.int64 is not an int)."""
    item = getattr(value, "item", None)
    return item() if callable(item) and not isinstance(value, (list, dict, str)) else value


def _state_int(value: Any) -> int | None:
    value = _native(value)
    if isinstance(value, bool):
        return None
    number = _finite_number(value)
    return int(number) if number is not None and float(number).is_integer() else None


def _state_bool(value: Any) -> bool | None:
    value = _native(value)
    if isinstance(value, bool):
        return value
    number = _finite_number(value)
    return None if number is None else bool(number)


def _round_state_players(players: list[dict[str, Any]]) -> list[int]:
    """A few observed players per side (parse_player_info team_number 2/3)."""
    chosen: list[int] = []
    for team in _SIDE_TEAM_NUMBERS:
        ids = []
        for row in players:
            steam_id = _state_int(row.get("steamid"))
            if steam_id is not None and steam_id > 0 and _state_int(row.get("team_number")) == team:
                ids.append(steam_id)
        chosen += sorted(set(ids))[:ROUND_STATE_PLAYERS_PER_SIDE]
    return chosen


def _parse_round_state_transitions(
    demo: Any, players: list[dict[str, Any]],
) -> tuple[dict[str, list[dict[str, Any]]] | None, BaseException | None]:
    """Observe round boundaries from parser-native game-rules state, tick by tick.

    Used only when the demo does not advertise ``round_start``/``round_end``. Both
    boundaries are OBSERVED state transitions, never inferred or interpolated:

    * a round ends at the tick where ``total_rounds_played`` increases by
      exactly one outside warmup - the tick ``round_end`` fires on;
    * a round starts at the first observed start candidate inside its own
      segment, i.e. at or after the previous round's end tick and before its
      own end tick. Candidates are: play entering freeze time outside warmup
      (``is_freeze_period`` rising edge - the tick ``round_start`` fires on),
      play leaving warmup (the match going live straight into round 1), and
      the first observed tick when the recording already begins in live play;
    * after the last end, a candidate is kept (a round still in progress when
      the recording stops) unless the game state says the match has ended
      (``game_phase`` = 5): the freeze time entered at match end is not a round.

    The winner is recorded only when two independent observations agree:
    ``round_win_status`` (2 = T, 3 = CT, the ``round_end.winner`` code) and the
    single team whose ``team_rounds_total`` increased by exactly one at that
    tick. Otherwise it stays unknown. One pass over the demo.
    """
    method = getattr(demo, "parse_ticks", None)
    if not callable(method):
        return None, AttributeError("parse_ticks is unavailable")
    chosen = _round_state_players(players)
    if not chosen:
        return None, ValueError("no observed player per side for the game-state round audit")
    candidates: list[dict[str, Any]] = []
    ends: list[dict[str, Any]] = []
    end_counters: dict[int, int] = {}
    counter_resets: list[dict[str, Any]] = []
    previous: dict[str, Any] | None = None
    try:
        frame = method(list(ROUND_STATE_PROPERTIES), players=chosen)
        if frame is None or len(frame) == 0:
            return {"round_starts": [], "round_ends": []}, None
        frame = frame.sort_values("tick", kind="stable")
        heads = frame.groupby("tick", sort=True).first()
        sides = frame[frame["team_num"].isin(_SIDE_TEAM_NUMBERS)]
        scores = (
            sides.groupby(["tick", "team_num"])["team_rounds_total"].max().unstack()
            if len(sides) else None
        )
        for tick, head in heads.iterrows():
            tick = int(tick)
            warmup = _state_bool(head.get("is_warmup_period")) is True
            live_freeze = _state_bool(head.get("is_freeze_period")) is True and not warmup
            played = _state_int(head.get("total_rounds_played"))
            team_scores: dict[int, int] = {}
            if scores is not None and tick in scores.index:
                for team in _SIDE_TEAM_NUMBERS:
                    if team in scores.columns:
                        value = _state_int(scores.at[tick, team])
                        if value is not None:
                            team_scores[team] = value
            phase = _state_int(head.get("game_phase"))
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
                    reason = _state_int(head.get("round_win_reason"))
                    if reason is not None:
                        end["reason"] = reason
                    status = _state_int(head.get("round_win_status"))
                    before = previous["scores"]
                    changed = [team for team in _SIDE_TEAM_NUMBERS
                               if team_scores.get(team) != before.get(team)]
                    increased = [team for team in _SIDE_TEAM_NUMBERS
                                 if team in team_scores and team in before
                                 and team_scores[team] - before[team] == 1]
                    if status in _SIDE_TEAM_NUMBERS and changed == [status] and increased == [status]:
                        end["winner"] = status
                        end["winner_check"] = "agree"
                    elif status in _SIDE_TEAM_NUMBERS or changed or increased:
                        # R-07: the two observations exist but do not agree: inconclusive, no winner.
                        end["winner_check"] = "disagree"
                    else:
                        end["winner_check"] = "missing"
                    ends.append(end)
                    end_counters[tick] = played
                # D30: the game's own round counter going DOWN is a reset (match restart
                # after a knife round, mp_restartgame, backup restore). Observed, never inferred.
                if (played is not None and previous["played"] is not None
                        and played < previous["played"]):
                    counter_resets.append({"tick": tick, "rounds_after": played,
                                           "derived_from": "game_state.total_rounds_played"})
            previous = state
        del frame, heads, sides, scores
    except BaseException as exc:  # noqa: BLE001 - recorded as evidence
        _reraise_non_demo_failure(exc)
        return None, exc
    out: dict[str, Any] = {"round_starts": _segment_round_starts(candidates, ends), "round_ends": ends}
    if counter_resets:
        out["counter_resets"] = counter_resets
        out["end_counters"] = end_counters
    return out, None


def void_rounds_reset_by_game(
    starts: list[dict[str, Any]],
    ends: list[dict[str, Any]],
    resets: list[dict[str, Any]],
    end_counters: dict[int, int] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """D30: drop rounds that the game itself discarded by resetting its round counter.

    A knife round (or any pre-live round) ends, then the server restarts the match:
    ``total_rounds_played`` goes back to 0 and ``begin_new_match`` fires. That round is
    not part of the match the score counts. The rule uses only the game's own reset
    evidence, never a round number, a kill count or a weapon:

    * an end at tick ``t`` is voided by a reset at tick ``r > t`` when the match goes on
      after the reset (at least one end after ``r``) and either the reset returns the
      counter to 0 (new match) or the end's own counter value exceeds the value the
      reset returns to (a restore that replays those rounds);
    * a start is voided when the first end at/after it is voided (it opened that round);
    * a reset after the last end (e.g. the server starting a new match once this one is
      over) voids nothing.

    Returns (kept starts, kept ends, voided rounds). RAW event tables are untouched.
    """
    counters = end_counters or {}
    end_ticks = sorted(int(end["tick"]) for end in ends if isinstance(end.get("tick"), int))
    voided_ticks: dict[int, dict[str, Any]] = {}
    for reset in resets:
        reset_tick = reset.get("tick")
        after = reset.get("rounds_after")
        if not isinstance(reset_tick, int) or not isinstance(after, int):
            continue
        if not any(tick > reset_tick for tick in end_ticks):
            continue
        for tick in end_ticks:
            if tick >= reset_tick or tick in voided_ticks:
                continue
            counter = counters.get(tick)
            if after == 0 or (counter is not None and counter > after):
                voided_ticks[tick] = reset
    if not voided_ticks:
        return starts, ends, []

    def next_end(tick: int) -> int | None:
        return next((end_tick for end_tick in end_ticks if end_tick >= tick), None)

    kept_starts: list[dict[str, Any]] = []
    start_of: dict[int, int] = {}
    for start in starts:
        tick = start.get("tick")
        owner = next_end(tick) if isinstance(tick, int) else None
        if owner is not None and owner in voided_ticks:
            start_of.setdefault(owner, tick)
            continue
        kept_starts.append(start)
    voided = [
        {"start_tick": start_of.get(tick), "end_tick": tick, "reset_tick": reset["tick"],
         "rounds_after_reset": reset["rounds_after"], "derived_from": reset.get("derived_from")}
        for tick, reset in sorted(voided_ticks.items())
    ]
    kept_ends = [end for end in ends if end.get("tick") not in voided_ticks]
    return kept_starts, kept_ends, voided


def apply_match_reset_voiding(raw: dict[str, Any]) -> None:
    """Apply D30 to the final round streams of either boundary source.

    Resets come from the observed game-state counter (when the boundaries were observed
    from game state) and from ``begin_new_match`` (the game event for a new match). The
    voided rounds are recorded as evidence and a warning; their RAW events stay in RAW.
    """
    resets: list[dict[str, Any]] = []
    counters: dict[int, int] = {}
    observed = raw.get("round_state_transitions")
    if isinstance(observed, dict):
        resets += list(observed.get("counter_resets") or [])
        counters.update(observed.get("end_counters") or {})
    for row in raw.get("match_restart_rows") or []:
        tick = row.get("tick") if isinstance(row, dict) else None
        if isinstance(tick, int) and not isinstance(tick, bool):
            resets.append({"tick": tick, "rounds_after": 0, "derived_from": "begin_new_match"})
    if not resets:
        return
    starts, ends, voided = void_rounds_reset_by_game(
        list(raw.get("round_starts") or []), list(raw.get("round_ends") or []), resets, counters,
    )
    if not voided:
        return
    raw["round_starts"] = starts
    raw["round_ends"] = ends
    raw["voided_rounds"] = voided
    raw.setdefault("warnings", []).append(
        f"rounds_voided_by_match_reset: {len(voided)} round(s) ended before the game reset its "
        f"round counter (end ticks {[item['end_tick'] for item in voided]}); not part of the match"
    )


def _segment_round_starts(
    candidates: list[dict[str, Any]], ends: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """One start per round: the first candidate in [previous end, own end)."""
    end_ticks = [end["tick"] for end in ends]
    starts: list[dict[str, Any]] = []
    for index, end_tick in enumerate(end_ticks):
        low = end_ticks[index - 1] if index else None
        inside = [c for c in candidates if (low is None or c["tick"] >= low) and c["tick"] < end_tick]
        if inside:
            starts.append({"tick": inside[0]["tick"], "derived_from": inside[0]["derived_from"]})
    last = end_ticks[-1] if end_ticks else None
    trailing = [c for c in candidates if last is None or c["tick"] >= last]
    if trailing and trailing[0]["phase"] != GAME_PHASE_MATCH_ENDED:
        starts.append({"tick": trailing[0]["tick"], "derived_from": trailing[0]["derived_from"]})
    return starts


def derive_round_streams_from_tick_evidence(raw: dict[str, Any]) -> None:
    """Recover round boundaries only from parser-native game-state evidence.

    Some CS2 demos do not advertise ``round_start``/``round_end`` events even
    though ``parse_ticks`` returns ``total_rounds_played`` and
    ``round_start_time``. Distinct observed start times identify the round
    sequence. The tickrate is inferred from repeated samples sharing a start
    time and accepted only when all observed slopes agree; it is never assumed.
    End ticks remain unknown unless observed; no winner, score, or team is
    invented.
    """
    if raw.get("round_starts") or raw.get("round_ends"):
        return
    observed = raw.get("round_state_transitions")
    if isinstance(observed, dict) and observed.get("round_starts") and observed.get("round_ends"):
        raw["round_starts"] = list(observed["round_starts"])
        raw["round_ends"] = list(observed["round_ends"])
        raw["warnings"].append(
            "round_boundaries_observed_from_game_state: round_start/round_end events unavailable"
        )
        return
    candidates: dict[float, list[tuple[int, float]]] = {}
    for row in raw.get("tick_rows") or []:
        round_index = row.get("total_rounds_played")
        tick = row.get("tick")
        game_time = _finite_number(row.get("game_time"))
        round_start_time = _finite_number(row.get("round_start_time"))
        if (
            isinstance(round_index, bool)
            or not isinstance(round_index, (int, float))
            or not float(round_index).is_integer()
            or round_index < 0
            or not isinstance(tick, int)
            or game_time is None
            or round_start_time is None
            or game_time < round_start_time
        ):
            continue
        key = float(round_start_time)
        candidates.setdefault(key, []).append((tick, float(game_time)))

    inferred_rates: list[float] = []
    for rows in candidates.values():
        first_tick, first_time = rows[0]
        for tick, game_time in rows[1:]:
            if game_time != first_time:
                inferred_rates.append((tick - first_tick) / (game_time - first_time))
    valid_rates = [rate for rate in inferred_rates if rate > 0]
    if not valid_rates or max(valid_rates) - min(valid_rates) > 1e-6:
        return
    tickrate = sum(valid_rates) / len(valid_rates)

    starts: list[tuple[float, int]] = []
    for start_time, rows in candidates.items():
        derived = [round(tick - (game_time - start_time) * tickrate) for tick, game_time in rows]
        if max(derived) != min(derived):
            continue
        start_tick = derived[0]
        if start_tick >= 0:
            starts.append((start_time, start_tick))

    if not starts:
        return
    derived = [
        {"tick": start_tick, "round": number,
         "derived_from": "game_state.round_start_time"}
        for number, (start_time, start_tick) in enumerate(sorted(starts), start=1)
    ]
    raw["round_starts"] = derived
    raw["warnings"].append("round_boundaries_derived_from_game_state: end ticks and winners unavailable")


def enrich_rounds_from_tick_evidence(raw: dict[str, Any], output: dict[str, Any]) -> None:
    """Project only observed start/end snapshots into APP round evidence."""
    rows_by_tick: dict[int, list[dict[str, Any]]] = {}
    for row in raw.get("tick_rows") or []:
        tick = row.get("tick")
        if isinstance(tick, int):
            rows_by_tick.setdefault(tick, []).append(row)

    for round_row in output.get("rounds") or []:
        start_tick = round_row.get("start_tick")
        end_tick = round_row.get("end_tick")
        start_rows = rows_by_tick.get(start_tick, []) if isinstance(start_tick, int) else []
        end_rows = rows_by_tick.get(end_tick, []) if isinstance(end_tick, int) else []
        sides: dict[str, str] = {}
        money_start: dict[str, int | float] = {}
        money_end: dict[str, int | float] = {}
        equipment_value: dict[str, int | float] = {}
        for row in start_rows:
            steam_id = _steam_id(row)
            if steam_id is None:
                continue
            side = _side_from_tick(row)
            if side is not None:
                sides[steam_id] = side
            balance = _finite_number(row.get("start_balance", row.get("balance")))
            equipment = _finite_number(
                row.get("round_start_equip_value", row.get("current_equip_value"))
            )
            if balance is not None:
                money_start[steam_id] = balance
            if equipment is not None:
                equipment_value[steam_id] = equipment
        for row in end_rows:
            steam_id = _steam_id(row)
            if steam_id is None:
                continue
            balance = _finite_number(row.get("balance"))
            if balance is not None:
                money_end[steam_id] = balance
        # D33: the dedicated round-boundary economy read, when it covered this round's tick,
        # is the only source for that tick (the sample rows at the same tick are a subset of
        # the same entity state). Without it the sampled values above stay as before.
        economy = raw.get("round_economy") or {}
        if isinstance(start_tick, int) and start_tick in (economy.get("start_ticks") or ()):
            read = (economy.get("start") or {}).get(start_tick) or {}
            money_start = dict(read.get("money_start") or {})
            equipment_value = dict(read.get("equipment_value") or {})
        money_spent: dict[str, int | float] = {}
        if isinstance(end_tick, int) and end_tick in (economy.get("end_ticks") or ()):
            read = (economy.get("end") or {}).get(end_tick) or {}
            money_end = dict(read.get("money_end") or {})
            money_spent = dict(read.get("money_spent") or {})
        # D29: the dedicated round-start read is the primary source; the thinned general
        # sample may add a player it missed, but a disagreement between the two drops
        # that player for the round (no guess).
        observed = (raw.get("round_sides") or {}).get(start_tick) if isinstance(start_tick, int) else None
        if isinstance(observed, dict):
            for steam_id, side in observed.items():
                sampled = sides.get(steam_id)
                if sampled is not None and sampled != side:
                    sides.pop(steam_id, None)
                    raw.setdefault("round_side_conflicts", []).append((start_tick, steam_id))
                    continue
                sides[steam_id] = side
        if sides:
            round_row["sides"] = dict(sorted(sides.items()))
        if money_start:
            round_row["money_start"] = dict(sorted(money_start.items()))
        if money_end:
            round_row["money_end"] = dict(sorted(money_end.items()))
        if equipment_value:
            round_row["equipment_value"] = dict(sorted(equipment_value.items()))
        if money_spent:
            round_row["money_spent"] = dict(sorted(money_spent.items()))


def _human_steam_id(row: Any) -> str | None:
    """A player_disconnect row of a human (the BOT replacing a player carries networkid BOT)."""
    if not isinstance(row, dict):
        return None
    if str(row.get("networkid") or "").strip().upper() == "BOT":
        return None
    value = row.get("user_steamid")
    if isinstance(value, int) and not isinstance(value, bool) and value > 0:
        return str(value)
    if isinstance(value, str) and value.isdigit() and int(value) > 0:
        return value
    return None


def attach_round_end_context(raw: dict[str, Any], output: dict[str, Any]) -> None:
    """PM4 (R5.8.31): round-level facts observed at the round end, on that round's round_end event.

    * ``money_spent``  — the round's ``money_spent`` read (cash_spent_this_round at the end tick);
    * ``disconnected`` — humans whose ``player_disconnect`` fired inside the round window
      (start_tick <= tick <= end_tick), as ``{steam_id: tick}``; BOTs are never listed.

    Only the round_end event whose tick is the round's own end tick receives them, and only when the
    fact exists: no key is ever written with an empty or guessed value. The canonical contract keeps
    round/round-player metadata empty on the server path, so the event data is the carrier.
    """
    rounds = {r.get("number"): r for r in output.get("rounds") or [] if isinstance(r, dict)}
    disconnects = [
        (row.get("tick"), _human_steam_id(row))
        for row in (raw.get("event_tables") or {}).get("player_disconnect") or []
        if isinstance(row, dict)
    ]
    for event in output.get("events") or []:
        if not isinstance(event, dict) or event.get("type") != "round_end":
            continue
        round_row = rounds.get(event.get("round"))
        if not round_row or event.get("tick") != round_row.get("end_tick"):
            continue
        spent = round_row.get("money_spent")
        if spent:
            event["money_spent"] = dict(spent)
        start, end = round_row.get("start_tick"), round_row.get("end_tick")
        if isinstance(start, int) and isinstance(end, int):
            gone = {
                sid: tick
                for tick, sid in disconnects
                if sid is not None and isinstance(tick, int) and start <= tick <= end
            }
            if gone:
                event["disconnected"] = dict(sorted(gone.items()))


def _contextualize_rows(rows: list[dict[str, Any]], *, drop_warmup: bool = True) -> list[dict[str, Any]]:
    """Add canonical-friendly round context without inventing any values."""
    out: list[dict[str, Any]] = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        warmup = row.get("is_warmup_period")
        if drop_warmup and warmup is True:
            continue
        enriched = dict(row)
        round_number = enriched.get("total_rounds_played")
        if isinstance(round_number, bool):
            round_number = None
        if isinstance(round_number, (int, float)) and int(round_number) > 0:
            enriched["round"] = int(round_number)
        game_time = enriched.get("game_time")
        if isinstance(game_time, bool):
            game_time = None
        if isinstance(game_time, (int, float)) and game_time >= 0:
            enriched["time_seconds"] = float(game_time)
        out.append(enriched)
    return out


#: Two clock samples agree when their slopes differ by at most this fraction and their
#: offsets by at most this many seconds (CS2 game_time is tick * 1/64 exactly).
_GAME_CLOCK_RATE_TOLERANCE = 1e-6
_GAME_CLOCK_OFFSET_TOLERANCE_SECONDS = 1e-3


def infer_game_clock(tick_rows: Any) -> tuple[float, float] | None:
    """Prove the demo's tick -> game_time relation from its own sampled game state.

    D22 (production, 2026-10-21): CS2 headers carry no playback tickrate and the event
    streams fell back to rows without ``game_time``, so no event had a time; opening
    duels, trades and flash assists were then NULL for every demo. The sampled tick rows
    (``parse_ticks``) do carry ``game_time``. The relation is accepted only when it is
    exactly linear over EVERY distinct sampled tick: one rate (ticks per second) and one
    offset, within tight tolerances. Anything else (a single sample, a pause, a
    non-monotonic clock, conflicting values at one tick) returns None: never assumed.

    Returns (ticks_per_second, offset_seconds) with game_time = tick / rate + offset.
    """
    by_tick: dict[int, float] = {}
    for row in tick_rows or []:
        if not isinstance(row, dict):
            continue
        tick = row.get("tick")
        game_time = _finite_number(row.get("game_time"))
        if isinstance(tick, bool) or not isinstance(tick, int) or game_time is None or tick < 0:
            continue
        previous = by_tick.get(tick)
        if previous is not None and previous != game_time:
            return None
        by_tick[tick] = game_time
    samples = sorted(by_tick.items())
    if len(samples) < 2:
        return None
    rates: list[float] = []
    for (tick_a, time_a), (tick_b, time_b) in zip(samples, samples[1:]):
        if time_b <= time_a:
            return None
        rates.append((tick_b - tick_a) / (time_b - time_a))
    rate = (samples[-1][0] - samples[0][0]) / (samples[-1][1] - samples[0][1])
    if rate <= 0 or any(abs(value - rate) > _GAME_CLOCK_RATE_TOLERANCE * rate for value in rates):
        return None
    offsets = [time - tick / rate for tick, time in samples]
    if max(offsets) - min(offsets) > _GAME_CLOCK_OFFSET_TOLERANCE_SECONDS:
        return None
    return rate, sum(offsets) / len(offsets)


def _postprocess_contract(raw: dict[str, Any], output: dict[str, Any]) -> dict[str, Any]:
    """Final semantic guard between adapter output and the HTTP contract.

    This guard fixes only deterministic semantics that the current APP contract
    requires: parser team-number tokens are sides, real header tickrate is used
    for timing/duration, and event game_time/tick timing is preserved. It never
    creates team identity or score.
    """
    header = raw.get("header") or {}
    contract_header = output.get("header") or {}

    tickrate = header.get("playback_ticks_per_second")
    if isinstance(tickrate, (int, float)) and not isinstance(tickrate, bool) and tickrate > 0:
        contract_header["tickrate"] = float(tickrate)
        total_ticks = header.get("playback_ticks")
        if isinstance(total_ticks, (int, float)) and not isinstance(total_ticks, bool) and total_ticks >= 0:
            contract_header["duration_seconds"] = round(float(total_ticks) / float(tickrate), 3)
    output["header"] = contract_header

    # demoparser2 parse_player_info exposes team_number 2/3. That is side
    # evidence, not team identity. Never leak CT/TERRORIST into RawParserPlayer.team.
    for player in output.get("players") or []:
        team = player.get("team")
        if team == "CT":
            player["side"] = "CT"
            player.pop("team", None)
        elif team == "TERRORIST":
            player["side"] = "T"
            player.pop("team", None)

    # Build a real event timing index from the raw parser rows. Prefer native
    # game_time; otherwise derive from the verified header tickrate; otherwise from the
    # demo's own proven game clock (D22). The index is keyed by (stream, tick): a raw
    # row's round context (total_rounds_played counts COMPLETED rounds) never matches the
    # contract round, so keying by round silently dropped every native time.
    timing_index: dict[tuple[str, int], float | None] = {}
    streams = [(name, raw.get(name)) for name in _EVENT_TABLES + ("round_start", "round_end")]
    streams.append(("round_freeze_end", raw.get("round_freeze_ends")))  # D36
    for name, rows in streams:
        for row in rows or []:
            tick = row.get("tick")
            if not isinstance(tick, int) or isinstance(tick, bool):
                continue
            game_time = row.get("time_seconds")
            if game_time is None:
                game_time = row.get("game_time")
            if isinstance(game_time, (int, float)) and not isinstance(game_time, bool) and game_time >= 0:
                key = (name, tick)
                if key in timing_index and timing_index[key] != float(game_time):
                    timing_index[key] = None  # conflicting native times: unknown, never a pick
                elif key not in timing_index:
                    timing_index[key] = float(game_time)

    header_rate = contract_header.get("tickrate")
    game_clock = None
    if not (isinstance(header_rate, (int, float)) and header_rate > 0):
        game_clock = infer_game_clock(raw.get("tick_rows"))
        if game_clock is not None:
            output.setdefault("warnings", []).append(
                "event_times_from_game_clock: header tickrate unavailable; times from the sampled tick/game_time relation"
            )

    for event in output.get("events") or []:
        tick = event.get("tick")
        if not isinstance(event.get("round"), int) or not isinstance(tick, int):
            continue
        native_time = timing_index.get((str(event.get("type")), tick))
        if native_time is not None:
            event["time_seconds"] = native_time
        elif isinstance(header_rate, (int, float)) and header_rate > 0:
            event["time_seconds"] = round(tick / float(header_rate), 6)
        elif game_clock is not None:
            rate, offset = game_clock
            event["time_seconds"] = round(tick / rate + offset, 6)

    # D36: the live-round reference on the SAME clock as the event times (same precedence:
    # native game_time, then header tickrate, then the proven game clock). Absent => absent.
    for round_row in output.get("rounds") or []:
        tick = round_row.get("freeze_end_tick")
        if not isinstance(tick, int) or isinstance(tick, bool):
            continue
        native_time = timing_index.get(("round_freeze_end", tick))
        if native_time is not None:
            round_row["freeze_end_time_seconds"] = native_time
        elif isinstance(header_rate, (int, float)) and header_rate > 0:
            round_row["freeze_end_time_seconds"] = round(tick / float(header_rate), 6)
        elif game_clock is not None:
            rate, offset = game_clock
            round_row["freeze_end_time_seconds"] = round(tick / rate + offset, 6)

    # A round_end winner token CT/TERRORIST is side evidence, not team identity.
    for round_row in output.get("rounds") or []:
        winner_team = round_row.get("winner_team")
        if winner_team == "CT":
            round_row["winner_side"] = "CT"
            round_row.pop("winner_team", None)
        elif winner_team == "TERRORIST":
            round_row["winner_side"] = "T"
            round_row.pop("winner_team", None)

    return output


# D25 - bomb streams absent from the demo's own event inventory.
# demoparser2's list_game_events() enumerates the game events that occur in THIS demo, and
# extract_raw_material records an event outside it as None ("could not be read"). The round
# flags then read as unknown, so a match without a single defuse (or explosion, or plant)
# had every round's flag unknown and the RAW audit blocked a valid demo (production,
# 2026-10-23, Dust2 job 30ee2fe7: RAW-V2-13 round_bomb_defused_flag_unknown).
# Absence from a SUCCESSFULLY enumerated inventory is the parser's own negative evidence:
# the adapter stream is read as empty. It stays unknown when the inventory could not be
# enumerated, when the event was inventoried (its parse failed), or when a round_end row
# names that outcome. The forensic event_tables keep the untouched None.
_BOMB_OUTCOME_MARKERS: dict[str, tuple[str, ...]] = {
    "bomb_planted": (),
    "bomb_defused": ("defus",),
    "bomb_exploded": ("explod", "bombed"),
}


def _round_end_names_outcome(round_ends: Any, markers: tuple[str, ...]) -> bool:
    if not markers:
        return False
    for row in round_ends or []:
        if not isinstance(row, dict):
            continue
        for field in ("reason", "message", "reason_name"):
            value = row.get(field)
            if isinstance(value, str) and any(marker in value.lower() for marker in markers):
                return True
    return False


def resolve_bomb_streams_absent_from_inventory(raw: dict[str, Any]) -> None:
    inventory = raw.get("event_inventory")
    if raw.get("event_inventory_error") is not None or not isinstance(inventory, (list, tuple, set)) or not inventory:
        return
    errors = raw.get("event_errors") or {}
    for name, markers in _BOMB_OUTCOME_MARKERS.items():
        if raw.get(name) is not None or name in inventory or name in errors:
            continue
        if _round_end_names_outcome(raw.get("round_ends"), markers):
            raw.setdefault("warnings", []).append(f"{name}_absent_from_inventory_contradicted_by_round_end")
            continue
        raw[name] = []
        raw.setdefault("warnings", []).append(f"{name}_absent_from_event_inventory: no occurrence in this demo")


def extract_raw_material(demo: Any) -> dict[str, Any]:
    """Collect demoparser2 material while preserving unavailable streams."""
    warnings: list[str] = []
    raw: dict[str, Any] = {"warnings": warnings}

    raw["header"] = dict(demo.parse_header() or {})

    updated_fields, updated_fields_error = _discover_updated_fields(demo)
    raw["updated_fields"] = updated_fields
    raw["updated_fields_error"] = updated_fields_error

    inventory, inventory_error = _available_events(demo)
    raw["event_inventory_error"] = inventory_error
    raw["event_inventory"] = sorted(inventory)
    raw["event_tables"] = {}
    raw["event_errors"] = {}

    # The complete inventory is retained for audit, but only the reviewed,
    # bounded high-value allow-list is parsed.
    # Every event advertised by this concrete parser/demo is attempted. The
    # reviewed list remains useful for mapping, but never limits RAW capture.
    event_names = sorted(inventory | set(EVENT_CANDIDATES))
    prefetched = _prefetch_plain_event_frames(demo, [name for name in event_names if name in inventory])
    for name in event_names:
        if name not in inventory:
            raw["event_tables"][name] = None
            continue
        rows = parse_error = None
        prefetched_ok = False
        if name in prefetched:
            try:
                rows, parse_error = _records(prefetched.pop(name)), None
                prefetched_ok = True
            except Exception as exc:  # noqa: BLE001 - A converts inside _parse_event_with_context
                # Engine A would have met this error inside _parse_event_with_context (which
                # catches it, retries and records it for this event only). Re-run exactly that
                # path so B keeps A's error behaviour; process-level failures still end the parse.
                _reraise_non_demo_failure(exc)
        if not prefetched_ok:
            rows, parse_error = _parse_event_with_context(demo, name)
        if name == "begin_new_match" and rows is not None:
            # D30: kept unfiltered (a restart can fire while the game is in warmup).
            raw["match_restart_rows"] = [row for row in rows if isinstance(row, dict)]
        if rows is None:
            raw["event_tables"][name] = None
            raw["event_errors"][name] = parse_error or RuntimeError(f"{name} could not be parsed")
            warnings.append(f"{name}_unavailable")
        else:
            raw["event_tables"][name] = _contextualize_rows(rows)

    raw["round_starts"] = raw["event_tables"].get("round_start") or []
    raw["round_ends"] = raw["event_tables"].get("round_end") or []
    # PM6 C: game phase at each round_end (official end evidence), kept apart from RAW rows.
    # Attempted even when the inventory does not advertise round_end: some demos (FACEIT, 2026)
    # do not list it, the round streams are then observed from game state, yet the event reads.
    raw["round_end_game_phase"] = _parse_round_end_game_phase(demo)
    # D36: already captured as RAW (every advertised event is parsed); exposed to the
    # adapter only to mark when each round becomes live.
    raw["round_freeze_ends"] = raw["event_tables"].get("round_freeze_end") or []

    # The adapter expects plural round_starts/round_ends, while the event names
    # are singular. Keep explicit assignments to avoid accidental key drift.
    if "round_starts" not in raw:
        raw["round_starts"] = []
    if "round_ends" not in raw:
        raw["round_ends"] = []

    for name in _EVENT_TABLES:
        raw[name] = raw["event_tables"].get(name)
    resolve_bomb_streams_absent_from_inventory(raw)

    try:
        raw["players"] = _records(demo.parse_player_info())
        raw["player_info_error"] = None
    except Exception as exc:  # noqa: BLE001 - preserved as forensic evidence
        _reraise_non_demo_failure(exc)
        raw["players"] = []
        raw["player_info_error"] = exc
        warnings.append("player_info_unavailable")

    sample_ticks = sorted(
        {
            tick
            for name in raw["event_tables"]
            for row in (raw["event_tables"].get(name) or [])
            for tick in [row.get("tick")]
            if isinstance(tick, int)
        }
    )
    tick_rows, tick_error = _parse_ticks(demo, sample_ticks)
    audit_properties = sorted(set(updated_fields) | set(PLAYER_PROPERTIES))
    full_tick_audit, full_tick_properties = _audit_full_tick_domain(
        demo,
        audit_properties,
        raw["header"].get("playback_ticks") if isinstance(raw["header"].get("playback_ticks"), int) else None,
    )
    grenade_rows, grenade_error = _parse_grenades(demo)
    raw["tick_rows"] = tick_rows
    raw["tick_error"] = tick_error
    raw["full_tick_audit"] = full_tick_audit
    raw["full_tick_properties"] = full_tick_properties
    discovery_error = safe_error(updated_fields_error)[1] if updated_fields_error else None
    raw["capability_catalog"] = catalog_payload(
        updated_fields,
        inventory,
        discovery_error=discovery_error,
    )
    raw["grenade_rows"] = grenade_rows
    raw["grenade_error"] = grenade_error
    raw["round_state_transitions"] = None
    raw["round_state_error"] = None
    raw["round_state_audit"] = None
    if not raw["round_starts"] and not raw["round_ends"]:
        # The demo does not advertise round lifecycle events: observe the
        # boundaries from game-rules state (one bounded pass over the demo).
        transitions, round_state_error = _parse_round_state_transitions(demo, raw["players"])
        raw["round_state_transitions"] = transitions
        raw["round_state_error"] = round_state_error
        if round_state_error is not None:
            warnings.append("round_state_transitions_unavailable")
    else:
        # R-07 (round-winner-evidence-v1): the same game-state reading, as a SECOND source for the
        # round winner only. Kept apart from round_state_transitions so boundaries and D30 resets of
        # an event demo do not change; it never feeds RAW evidence.
        audit, audit_error = _parse_round_state_transitions(demo, raw["players"])
        raw["round_state_audit"] = audit
        if audit_error is not None:
            warnings.append("round_state_audit_unavailable")
    derive_round_streams_from_tick_evidence(raw)
    apply_match_reset_voiding(raw)
    return raw


def build_raw_evidence(raw: dict[str, Any], output: dict[str, Any]) -> dict[str, Any]:
    coverage = []
    inventory_error = raw.get("event_inventory_error")
    for name in sorted(raw["event_tables"]):
        rows = raw["event_tables"].get(name)
        available = name in set(raw.get("event_inventory") or [])
        coverage.append(event_coverage(
            name, available, rows, raw["event_errors"].get(name),
            api_available=inventory_error is None or rows is not None,
        ))
    tick_rows = raw.get("tick_rows") or []
    grenade_rows = raw.get("grenade_rows") or []
    tick_error = raw.get("tick_error")
    grenade_error = raw.get("grenade_error")
    tick_properties = sorted({key for row in tick_rows for key in row}) or list(PLAYER_PROPERTIES)
    tick_coverage = field_coverage(tick_rows, tick_properties)
    if tick_error:
        kind, message = safe_error(tick_error)
        tick_coverage.append({"property": "__capability__", "available": False, "rows": 0,
                              "null_percent": None, "min": None, "max": None, "sample": None,
                              "success": False, "error": f"{kind}: {message}"})
    grenade_properties = sorted({key for row in grenade_rows for key in row})
    grenade_coverage = field_coverage(grenade_rows, grenade_properties or ["entity_id", "grenade_type", "steamid", "name", "tick", "X", "Y", "Z"])
    if grenade_error:
        kind, message = safe_error(grenade_error)
        grenade_coverage.append({"property": "__capability__", "available": False, "rows": 0,
                                 "null_percent": None, "min": None, "max": None, "sample": None,
                                 "success": False, "error": f"{kind}: {message}"})
    player_rows = raw.get("players") or []
    player_properties = sorted({key for row in player_rows for key in row})
    player_coverage = field_coverage(player_rows, player_properties)
    player_info_error = raw.get("player_info_error")
    if player_info_error:
        kind, message = safe_error(player_info_error)
        player_coverage.append({"property": "__capability__", "available": False, "rows": 0,
                                "null_percent": None, "min": None, "max": None, "sample": None,
                                "success": False, "error": f"{kind}: {message}"})
    economy_names = {"balance", "start_balance", "total_cash_spent", "cash_spent_this_round",
                     "round_start_equip_value", "current_equip_value", "weapon_purchases_this_round",
                     "weapon_purchases_this_match"}
    economy_coverage = [item for item in tick_coverage if item["property"] in economy_names]
    evidence = {
        "evidence_version": 1,
        "manifest": build_manifest(raw, output),
        "event_coverage": sorted(coverage, key=lambda item: item["event_name"]),
        "raw_events": raw_events(raw["event_tables"]),
        "raw_player_info": player_rows,
        "player_coverage": player_coverage,
        "tick_coverage": tick_coverage,
        "tick_samples": tick_rows,
        "grenade_coverage": grenade_coverage,
        "grenade_samples": grenade_rows,
        "round_evidence": output.get("rounds") or [],
        "economy_coverage": economy_coverage,
        "field_mappings": mapping_inventory(raw),
        "gates": [],
    }
    failed_capability = any(item["capability_state"] in ("PARSE_FAILED", "API_UNAVAILABLE") for item in coverage)
    failed_capability = failed_capability or tick_error is not None or grenade_error is not None or player_info_error is not None
    evidence["manifest"]["partial_parse"] = failed_capability
    penalties = 0.0
    penalties += 0.4 if not output.get("players") else 0.0
    penalties += 0.4 if not output.get("rounds") else 0.0
    penalties += 0.2 if failed_capability else 0.0
    penalties += 0.1 if not economy_coverage or not any(item["available"] for item in economy_coverage) else 0.0
    evidence["manifest"]["extraction_confidence"] = round(max(0.0, 1.0 - penalties), 3)
    evidence["gates"] = build_gates(evidence)
    evidence["forensic_contract_v2"] = build_forensic_contract_v2(evidence, raw)
    return evidence


def parse_demo_file(path: str) -> dict[str, Any]:
    """Parse a `.dem` file into the `RawParserOutput` contract."""
    # IMPORTANT: run before constructing DemoParser. demoparser2's outer frame
    # loop deliberately skips a frame whose declared payload runs beyond EOF;
    # without this gate a truncated prefix could look like a successful match.
    validate_demo_structure(path)

    try:
        from demoparser2 import DemoParser  # type: ignore[import-not-found]
    except Exception as exc:  # pragma: no cover - environment specific
        raise RuntimeError("demoparser2 is not available in this build") from exc

    try:
        demo = DemoParser(path)
        raw = extract_raw_material(demo)
    except BaseException as exc:  # noqa: BLE001 - classified below
        raise classify_parser_exception(exc) from exc

    output = _postprocess_contract(raw, build_raw_parser_output(raw))
    try:
        raw["round_sides"], raw["round_sides_error"] = _parse_round_sides(
            demo, [r.get("start_tick") for r in output.get("rounds") or []]
        )
    except BaseException as exc:  # noqa: BLE001 - classified below
        raise classify_parser_exception(exc) from exc
    if raw["round_sides_error"] is not None:
        output.setdefault("warnings", []).append("round_sides_unavailable")
    try:
        raw["round_economy"], raw["round_economy_error"] = _parse_round_economy(
            demo,
            [r.get("start_tick") for r in output.get("rounds") or []],
            [r.get("end_tick") for r in output.get("rounds") or []],
        )
    except BaseException as exc:  # noqa: BLE001 - classified below
        raise classify_parser_exception(exc) from exc
    if raw["round_economy_error"] is not None:
        output.setdefault("warnings", []).append("round_economy_unavailable")
    enrich_rounds_from_tick_evidence(raw, output)
    if any(
        round_row.get("money_start")
        or round_row.get("money_end")
        or round_row.get("equipment_value")
        for round_row in output.get("rounds") or []
    ):
        output["warnings"] = [
            warning
            for warning in output.get("warnings") or []
            if not str(warning).startswith("economy_unavailable:")
        ]
    attach_round_end_context(raw, output)
    output["raw_evidence"] = build_raw_evidence(raw, output)
    # PM2 4.2.4: sampled positions per round for the 2D replay, after (and apart from) the governed
    # RAW evidence, so the field catalog, matrix and mapping digest are unchanged.
    output["round_trajectories"] = parse_round_trajectories(
        getattr(demo, "parse_ticks", None),
        list(output.get("rounds") or []),
        _records,
        _reraise_non_demo_failure,
    )
    return output
