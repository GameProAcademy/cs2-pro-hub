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
import hashlib
import json
import time

RUNNER_SCHEMA = "cs2pro.browser-official-run/1"


def _default(value):
    if isinstance(value, BaseException):
        return f"{type(value).__name__}: {value}"
    return repr(value)


def _canonical_sha256(value) -> str:
    """SHA-256 of the canonical JSON text (sorted keys, no spaces, NaN allowed), streamed:
    equal digests mean equal JSON text, hence equal values AND types (1 vs 1.0, 1 vs true)."""
    digest = hashlib.sha256()
    encoder = json.JSONEncoder(default=_default, sort_keys=True, allow_nan=True, separators=(",", ":"))
    for chunk in encoder.iterencode(value):
        digest.update(chunk.encode("utf-8"))
    return digest.hexdigest()


def digest_tree(value, depth: int):
    """Nested digests: dict keys down to ``depth`` levels, then one canonical digest; lists
    are summarized as their length plus one digest. Used to compare runs too large to hold
    twice in memory."""
    if isinstance(value, dict) and depth > 0:
        return {str(key): digest_tree(item, depth - 1) for key, item in value.items()}
    if isinstance(value, list):
        return {"$len": len(value), "$sha256": _canonical_sha256(value)}
    return {"$sha256": _canonical_sha256(value)}


class _Profile:
    """Laboratory memory profile: Python allocations (tracemalloc: current and peak bytes of
    every Python/numpy allocation) at named stages, plus a host probe (Pyodide linear memory)
    at the same points. Off by default; tracemalloc slows Python down and costs memory."""

    def __init__(self, enabled: bool):
        self.enabled = enabled
        self.stages = []
        if enabled:
            import tracemalloc

            tracemalloc.start()

    def mark(self, label: str) -> None:
        try:
            import demoparser2

            demoparser2._probe(label)
        except Exception:  # noqa: BLE001 - probes never change the run
            pass
        if self.enabled:
            import tracemalloc

            current, peak = tracemalloc.get_traced_memory()
            self.stages.append({"label": label, "traced_current_bytes": current, "traced_peak_bytes": peak})

    def stop(self):
        if self.enabled:
            import tracemalloc

            tracemalloc.stop()
        return self.stages


def run(demo_path: str, demo_sha256: str, demo_size: int, identity_json: str, contract_version: int,
        include_parsed: bool, output_path: str | None = None, digests_only: bool = False,
        transport: str = "binary", profile: bool = False) -> str:
    """Returns the runner JSON. With ``output_path`` (laboratory runs that include the full
    parse output, which can exceed a JS string's maximum length) the JSON is streamed to that
    file instead and a small pointer document is returned. ``transport`` selects the frame
    transport of the demoparser2 shim ("binary" GPF1, "json", or "audit" = both, compared).
    ``profile`` records Python memory per stage (laboratory)."""
    import demoparser2
    import errors as official_errors
    from hot_payload import build_hot_payload, hot_payload_measurements
    from parser import parse_demo_file
    from raw_evidence import prepare_evidence

    if transport not in ("binary", "json", "audit"):
        raise ValueError("transport")
    demoparser2.TRANSPORT = transport
    if hasattr(demoparser2, "PROFILE"):
        demoparser2.PROFILE.clear()
    prof = _Profile(bool(profile))
    identity = json.loads(identity_json)
    prof.mark("run:start")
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
    prof.mark("parse:end")
    # prepare_evidence completes raw_evidence in place; keep the parse output as returned.
    # Digests are taken now (no copy); only a full laboratory output needs a deep copy.
    parsed_digests = digest_tree(parsed, 4) if include_parsed and digests_only else None
    parsed_snapshot = copy.deepcopy(parsed) if include_parsed and not digests_only else None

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
    if not isinstance(raw_evidence, dict):
        # app._parse_durable_request fails the job here ("RAW evidence was not produced.").
        return json.dumps({"schema": RUNNER_SCHEMA, "ok": False, "error_type": "RawEvidenceMissing"})
    evidence = prepare_evidence(raw_evidence, parser=identity, contract_version=contract_version,
                                demo_sha256=demo_sha256, file_size=demo_size)
    prof.mark("evidence:end")
    hot_started = time.perf_counter()
    hot = build_hot_payload(payload, parser=identity, contract_version=contract_version,
                            demo_sha256=demo_sha256, upload_id="browser-local", evidence=evidence)
    hot_ms = round((time.perf_counter() - hot_started) * 1000)
    prof.mark("hot:end")
    out = {
        "schema": RUNNER_SCHEMA,
        "ok": True,
        "hot": hot,
        "hot_measurements": hot_payload_measurements(hot),
        "timings_ms": {"parse": parse_ms, "hot": hot_ms},
    }
    if include_parsed and digests_only:
        out["digests"] = {"parsed": parsed_digests, "prepared_evidence": digest_tree(evidence, 4)}
    elif include_parsed:
        out["parsed"] = parsed_snapshot
        out["prepared_evidence"] = evidence
    del parsed, raw_evidence
    prof.mark("output:start")
    if profile:
        out["profile"] = {"transport": transport, "stages": prof.stop(),
                          "calls": list(getattr(demoparser2, "PROFILE", []))}
    if output_path:
        with open(output_path, "w", encoding="utf-8") as handle:
            json.dump(out, handle, default=_default, sort_keys=True, allow_nan=True)
        return json.dumps({"schema": RUNNER_SCHEMA, "ok": True, "written": output_path})
    return json.dumps(out, default=_default, sort_keys=True, allow_nan=True)
