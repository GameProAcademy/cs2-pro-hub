#!/usr/bin/env python3
"""CS2 PRO PARSER LAB — OFFICIAL ENGINE CLONE (Motor A).

usage: run_engine_a.py <demo_path> <output_json> <identity_json_file>

Runs the official parser code copied, unchanged, from services/cs2-demo-parser at the
deployed commit (see engine_a/MANIFEST.json) with the native demoparser2 0.42.2 wheel, in the
order the production worker uses on its parse path (app._parse_downloaded):

    parse_demo_file_isolated(path)   official child-process boundary (parser_child.py,
                                     JSON round trip, PARSER_CHILD_MEMORY_BYTES ceiling)
    payload = {...}                  the keys app._parse_downloaded builds
    prepare_evidence(...)            raw_evidence.py
    build_hot_payload(...)           hot_payload.py

and writes one runner JSON document in the format of the browser runner
(cs2pro.browser-official-run/1, digests mode: full HOT + digest trees of the parse output and
of the RAW evidence), so both engines are compared by the same comparator.

Differences from production, all declared: the demo is read from the lab volume instead of
being downloaded from Storage; the parser identity names the lab clone (never a production
revision); upload_id is the placeholder both lab engines use; nothing is uploaded, queued or
recorded anywhere but the output file. Resource usage (wall time per stage, CPU time and peak
resident memory of this process and of the parser child) is recorded next to the result.
"""
from __future__ import annotations

import hashlib
import importlib.util
import json
import os
import resource
import sys
import time
from pathlib import Path

_PROCESS_T0 = time.perf_counter()

HERE = Path(__file__).resolve().parent
OFFICIAL = HERE / "official"
# The digest functions are shared with the browser engine (same file), so equal data give equal digests.
RUNNER_PATH = Path(os.environ.get(
    "LAB_RUNNER_PATH", HERE.parents[2] / "src/lib/browser-official/python/cs2pro_browser_runner.py"))
UPLOAD_ID = "browser-local"  # the placeholder of the browser runner: same in both engines
CONTRACT_VERSION = 1

sys.path.insert(0, str(OFFICIAL))
os.chdir(OFFICIAL)  # parser_isolated starts parser_child with cwd = its own directory


def _load_runner():
    spec = importlib.util.spec_from_file_location("cs2pro_browser_runner", RUNNER_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)  # type: ignore[union-attr]
    return module


def _sha256_file(path: str) -> tuple[str, int]:
    digest, size = hashlib.sha256(), 0
    with open(path, "rb") as handle:
        while chunk := handle.read(8 << 20):
            digest.update(chunk)
            size += len(chunk)
    return digest.hexdigest(), size


def _usage() -> dict:
    me = resource.getrusage(resource.RUSAGE_SELF)
    kids = resource.getrusage(resource.RUSAGE_CHILDREN)
    scale = 1 if sys.platform == "darwin" else 1024  # ru_maxrss: KiB on Linux, bytes on macOS
    return {
        "self_maxrss_bytes": me.ru_maxrss * scale,
        "children_maxrss_bytes": kids.ru_maxrss * scale,
        "self_cpu_seconds": round(me.ru_utime + me.ru_stime, 3),
        "children_cpu_seconds": round(kids.ru_utime + kids.ru_stime, 3),
    }


def run(demo_path: str, output_path: str, identity: dict) -> dict:
    t_imports = time.perf_counter()
    runner = _load_runner()
    import errors as E
    from errors import CorruptedDemoError, InvalidDemoError, UnsupportedDemoError, WorkerError
    from hot_payload import build_hot_payload, hot_payload_measurements
    from parser_isolated import parse_demo_file_isolated
    from raw_evidence import prepare_evidence

    stages: dict[str, int] = {"imports_ms": round((time.perf_counter() - t_imports) * 1000)}
    t0 = time.perf_counter()
    demo_sha256, demo_size = _sha256_file(demo_path)
    stages["hash_ms"] = round((time.perf_counter() - t0) * 1000)
    timeout = float(os.environ.get("LAB_PARSE_TIMEOUT_SECONDS", "900"))

    def fail(error_type: str, failure_class: str | None = None) -> dict:
        doc = {"schema": runner.RUNNER_SCHEMA, "ok": False, "error_type": error_type}
        if failure_class:
            doc["failure_class"] = failure_class
        return doc

    started = time.perf_counter()
    out: dict
    try:
        parsed = parse_demo_file_isolated(demo_path, timeout)
    except InvalidDemoError:
        out = fail("InvalidDemoError")
    except CorruptedDemoError:
        out = fail("CorruptedDemoError")
    except UnsupportedDemoError:
        out = fail("UnsupportedDemoError")
    except WorkerError as exc:
        out = fail(f"WorkerError:{exc.error_code}", exc.failure_class)
    except BaseException as exc:  # noqa: BLE001 - the class is reported, never the text
        out = fail(type(exc).__name__, E.classify_exception(exc))
    else:
        stages["parse_ms"] = round((time.perf_counter() - started) * 1000)
        t = time.perf_counter()
        parsed_digests = runner.digest_tree(parsed, 4)
        payload = {
            "parser": identity,
            "contract_version": CONTRACT_VERSION,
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
            out = fail("RawEvidenceMissing")
        else:
            evidence = prepare_evidence(raw_evidence, parser=identity, contract_version=CONTRACT_VERSION,
                                        demo_sha256=demo_sha256, file_size=demo_size)
            stages["evidence_ms"] = round((time.perf_counter() - t) * 1000)
            t = time.perf_counter()
            hot = build_hot_payload(payload, parser=identity, contract_version=CONTRACT_VERSION,
                                    demo_sha256=demo_sha256, upload_id=UPLOAD_ID, evidence=evidence)
            stages["hot_ms"] = round((time.perf_counter() - t) * 1000)
            out = {
                "schema": runner.RUNNER_SCHEMA,
                "ok": True,
                "hot": hot,
                "hot_measurements": hot_payload_measurements(hot),
                "timings_ms": {"parse": stages["parse_ms"], "hot": stages["hot_ms"]},
                "digests": {"parsed": parsed_digests, "prepared_evidence": runner.digest_tree(evidence, 4)},
            }
            del parsed, raw_evidence, evidence
    t = time.perf_counter()
    with open(output_path + ".tmp", "w", encoding="utf-8") as handle:
        json.dump(out, handle, default=runner._default, sort_keys=True, allow_nan=True)
    os.replace(output_path + ".tmp", output_path)
    stages["write_ms"] = round((time.perf_counter() - t) * 1000)
    stages["total_ms"] = round((time.perf_counter() - t0) * 1000)
    stages["process_ms"] = round((time.perf_counter() - _PROCESS_T0) * 1000)  # interpreter start → done
    return {"ok": out.get("ok") is True, "error_type": out.get("error_type"),
            "failure_class": out.get("failure_class"), "demo_sha256": demo_sha256,
            "demo_size": demo_size, "stages_ms": stages, "usage": _usage()}


def main(argv: list[str]) -> int:
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        return 64
    identity = json.loads(Path(argv[3]).read_text(encoding="utf-8"))
    meta = run(argv[1], argv[2], identity)
    Path(argv[2] + ".meta.json").write_text(json.dumps(meta, sort_keys=True), encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
