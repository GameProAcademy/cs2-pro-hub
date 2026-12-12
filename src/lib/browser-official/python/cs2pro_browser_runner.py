"""CS2 PRO browser runner (P5): the official server pipeline, step for step, inside Pyodide.

Nothing here derives data. It calls the OFFICIAL modules of services/cs2-demo-parser
(loaded unchanged next to this file) in the order app.py uses them on the durable path:

    parse_demo_file(path)                      parser.py
    payload = {...}                            the dict app._parse_downloaded builds
    evidence = prepare_evidence(...)           raw_evidence.py
    hot = build_hot_payload(...)               hot_payload.py

and returns one JSON document. Only the parser identity differs from the server: it names
the browser runtime, so a browser result can never be mistaken for a server one.
"""
from __future__ import annotations

import copy
import json
import time

RUNNER_SCHEMA = "cs2pro.browser-official-run/1"


def _default(value):
    if isinstance(value, BaseException):
        return f"{type(value).__name__}: {value}"
    return repr(value)


def run(demo_path: str, demo_sha256: str, demo_size: int, identity_json: str, contract_version: int,
        include_parsed: bool) -> str:
    import errors as official_errors
    from hot_payload import build_hot_payload, hot_payload_measurements
    from parser import parse_demo_file
    from raw_evidence import prepare_evidence

    identity = json.loads(identity_json)
    started = time.perf_counter()
    try:
        parsed = parse_demo_file(demo_path)
    except official_errors.InvalidDemoError:
        return json.dumps({"schema": RUNNER_SCHEMA, "ok": False, "error_type": "InvalidDemoError"})
    except official_errors.CorruptedDemoError:
        return json.dumps({"schema": RUNNER_SCHEMA, "ok": False, "error_type": "CorruptedDemoError"})
    except official_errors.UnsupportedDemoError:
        return json.dumps({"schema": RUNNER_SCHEMA, "ok": False, "error_type": "UnsupportedDemoError"})
    except BaseException as exc:  # noqa: BLE001 - the class is reported, never the text
        return json.dumps({"schema": RUNNER_SCHEMA, "ok": False, "error_type": type(exc).__name__,
                           "failure_class": official_errors.classify_exception(exc)})
    parse_ms = round((time.perf_counter() - started) * 1000)
    # prepare_evidence completes raw_evidence in place; keep the parse output as returned.
    parsed_snapshot = copy.deepcopy(parsed) if include_parsed else None

    # Same keys as app._parse_downloaded (the "_performance" block is server telemetry).
    payload = {
        "parser": identity,
        "contract_version": contract_version,
        "header": parsed.get("header") or {},
        "players": parsed.get("players") or [],
        "rounds": parsed.get("rounds") or [],
        "events": parsed.get("events") or [],
        "warnings": parsed.get("warnings") or [],
        "match_end_evidence": parsed.get("match_end_evidence"),
        "round_trajectories": parsed.get("round_trajectories"),
    }
    raw_evidence = parsed.get("raw_evidence")
    evidence = None
    if isinstance(raw_evidence, dict):
        evidence = prepare_evidence(raw_evidence, parser=identity, contract_version=contract_version,
                                    demo_sha256=demo_sha256, file_size=demo_size)
    hot_started = time.perf_counter()
    hot = build_hot_payload(payload, parser=identity, contract_version=contract_version,
                            demo_sha256=demo_sha256, upload_id="browser-local", evidence=evidence)
    hot_ms = round((time.perf_counter() - hot_started) * 1000)
    out = {
        "schema": RUNNER_SCHEMA,
        "ok": True,
        "hot": hot,
        "hot_measurements": hot_payload_measurements(hot),
        "timings_ms": {"parse": parse_ms, "hot": hot_ms},
    }
    if include_parsed:
        out["parsed"] = parsed_snapshot
        out["prepared_evidence"] = evidence
    return json.dumps(out, default=_default, sort_keys=True, allow_nan=True)
