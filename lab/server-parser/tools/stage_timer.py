"""Server Parser Lab 1.0 — per-stage timing without touching the engine's files.

`install(marks)` (called in the measured child before `import parser`):
- replaces `demoparser2.DemoParser` with a proxy factory that times every native call
  (`parse_event`, `parse_ticks`, `parse_grenades`, ...); the proxy forwards arguments unchanged;
- wraps the top-level stages of `parser` and the heavy helpers of `raw_evidence` / `trajectory`.

Every call appends {"name", "s", "rss_kib"} to `marks`. Overhead: one perf_counter pair per call.
"""

from __future__ import annotations

import functools
import time

PARSER_STAGES = (
    "validate_demo_structure",
    "extract_raw_material",
    "_discover_updated_fields",
    "_available_events",
    "_parse_event_with_context",
    "_parse_round_end_game_phase",
    "_parse_ticks",
    "_audit_full_tick_domain",
    "_parse_grenades",
    "_parse_round_state_transitions",
    "derive_round_streams_from_tick_evidence",
    "apply_match_reset_voiding",
    "build_raw_parser_output",
    "_postprocess_contract",
    "_parse_round_sides",
    "_parse_round_economy",
    "enrich_rounds_from_tick_evidence",
    "attach_round_end_context",
    "build_raw_evidence",
    "parse_round_trajectories",
    "_contextualize_rows",
    "_records",
)
EVIDENCE_STAGES = ("field_coverage", "event_coverage", "raw_events", "build_manifest", "mapping_inventory",
                   "build_gates", "build_forensic_contract_v2")


def _rss() -> int:
    try:
        with open("/proc/self/status") as f:
            for line in f:
                if line.startswith("VmRSS:"):
                    return int(line.split()[1])
    except OSError:
        pass
    return -1


def _hwm() -> int:
    try:
        with open("/proc/self/status") as f:
            for line in f:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1])
    except OSError:
        pass
    return -1


def _wrap(fn, name, marks):
    @functools.wraps(fn)
    def inner(*a, **k):
        t = time.perf_counter()
        try:
            return fn(*a, **k)
        finally:
            marks.append({"name": name, "s": round(time.perf_counter() - t, 4), "rss_kib": _rss(), "hwm_kib": _hwm()})
    return inner


class _Proxy:
    def __init__(self, real, marks):
        self._real = real
        self._marks = marks

    def __dir__(self):
        # capability introspection must see the real parser API, not the proxy
        return dir(self._real)

    def __getattr__(self, name):
        attr = getattr(self._real, name)
        if callable(attr):
            label = "native." + name
            return _wrap(attr, label, self._marks)
        return attr


def install(marks: list) -> None:
    import demoparser2

    real_cls = demoparser2.DemoParser

    def factory(*a, **k):
        t = time.perf_counter()
        obj = real_cls(*a, **k)
        marks.append({"name": "native.DemoParser()", "s": round(time.perf_counter() - t, 4), "rss_kib": _rss()})
        return _Proxy(obj, marks)

    demoparser2.DemoParser = factory

    import parser as P
    import raw_evidence as R
    for name in PARSER_STAGES:
        if hasattr(P, name):
            setattr(P, name, _wrap(getattr(P, name), "py." + name, marks))
    for name in EVIDENCE_STAGES:
        if hasattr(R, name):
            setattr(R, name, _wrap(getattr(R, name), "ev." + name, marks))
        if hasattr(P, name):
            setattr(P, name, _wrap(getattr(P, name), "py." + name, marks))
