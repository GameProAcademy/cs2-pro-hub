"""Parser child process: runs demoparser2 where a crash cannot take the worker down.

Usage: python -m parser_child <demo_path> <result_path>

The child parses with the SAME boundary the rest of the worker uses
(`parser.parse_demo_file`); it changes no parser behaviour. It writes exactly
one JSON document to <result_path> (atomically) and exits 0 when that document
was written. Any other exit, or a missing/invalid document, is classified by
the parent from the process status alone.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

import errors as E
from errors import CorruptedDemoError, InvalidDemoError, UnsupportedDemoError

#: Optional address-space ceiling for the child (bytes). When the parser needs
#: more, allocation fails inside the child as MemoryError and is reported as
#: RESOURCE_EXHAUSTED instead of the kernel killing an arbitrary process.
MEMORY_LIMIT_ENV = "PARSER_CHILD_MEMORY_BYTES"
#: Set by parser_isolated to its own pid; the child refuses to run otherwise.
PARENT_ENV = "PARSER_CHILD_PARENT_PID"


def _apply_memory_limit() -> None:
    raw = os.environ.get(MEMORY_LIMIT_ENV, "").strip()
    if not raw:
        return
    import resource

    limit = int(raw)
    if limit <= 0:
        raise ValueError(f"{MEMORY_LIMIT_ENV} must be positive")
    resource.setrlimit(resource.RLIMIT_AS, (limit, limit))


def _die_with_parent(expected_parent: int) -> None:
    """Ask the kernel to SIGKILL this process when the worker that started it dies.

    The child runs in its own session so the worker can kill the whole parser
    group on a timeout. The other direction was missing: a worker killed by
    SIGKILL (OOM, forced restart) left the parser running, holding memory and
    writing a result nobody would read. PR_SET_PDEATHSIG closes that. The parent
    is checked again afterwards because it may have died before the call.
    Linux only; elsewhere this is a no-op and the previous behaviour remains.
    """
    if not sys.platform.startswith("linux"):
        return
    import ctypes
    import signal

    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(1, int(signal.SIGKILL), 0, 0, 0) != 0:  # 1 = PR_SET_PDEATHSIG
        raise OSError(ctypes.get_errno(), "prctl(PR_SET_PDEATHSIG) failed")
    if os.getppid() != expected_parent:
        os._exit(78)


#: Server Parser Lab 1.0 (B3): list items encoded per json.dumps call.
_STREAM_LIST_BATCH = 4096


def _encode(value: object) -> str:
    # Server Parser Lab 1.1 (P5, experiment): the transport file is ASCII-only (characters above
    # U+007F written as \\uXXXX escapes). json.loads in the parent rebuilds exactly the same
    # objects, but the parent's str holds 1 byte per character instead of 2 (or 4): lower peak.
    # The file is internal to the child/parent pair; HOT, RAW and the manifest must stay identical
    # (tools/p5_equivalence_run.py). Only this function differs from engine_b.
    return json.dumps(value, ensure_ascii=True, allow_nan=True)


def _nested(value: object) -> bool:
    """True for a container that holds other containers (it may be large: open it)."""
    if type(value) is dict:
        return any(type(item) is dict or type(item) is list for item in value.values())
    if type(value) is list:
        return any(type(item) is dict or type(item) is list for item in value[:8])
    return False


def _dump_streaming(value: object, write) -> None:
    """Write ``value`` exactly as ``json.dump(value, ensure_ascii=True, allow_nan=True)`` does
    (engine_b_p5: ASCII transport; engine_b writes the ensure_ascii=False form).

    ``json.dump`` always uses the pure-Python encoder (CPython only takes the C encoder for the
    one-shot ``json.dumps``): writing a 120 MB result took ~3.5 s. ``json.dumps`` on the whole
    result is fast but holds one more full copy of the document. This writer keeps the C encoder
    and bounded memory: dicts are opened here and every container value is written recursively;
    lists are written in batches of ``_STREAM_LIST_BATCH`` items, each batch encoded by one
    ``json.dumps`` call, except batches whose items hold containers themselves, which are opened
    item by item. Pieces are joined with the separators ``json.dump`` uses by default (", " and
    ": "); keys are encoded through a one-item dict, so non-string keys convert exactly as in
    json. Only how the text is produced changes, never the text (tools/test_stream_writer.py).
    """
    if type(value) is dict and value:
        write("{")
        first = True
        for key, item in value.items():
            if not first:
                write(", ")
            first = False
            # the key exactly as json encodes it: '{"k": null}' -> '"k"'
            write(_encode({key: None})[1:-7])
            write(": ")
            if type(item) is dict or type(item) is list:
                _dump_streaming(item, write)
            else:
                write(_encode(item))
        write("}")
        return
    if type(value) is list and value:
        write("[")
        for start in range(0, len(value), _STREAM_LIST_BATCH):
            if start:
                write(", ")
            batch = value[start:start + _STREAM_LIST_BATCH]
            if _nested(batch[0]) or _nested(batch[-1]):
                for index, item in enumerate(batch):
                    if index:
                        write(", ")
                    if type(item) is dict or type(item) is list:
                        _dump_streaming(item, write)
                    else:
                        write(_encode(item))
            else:
                write(_encode(batch)[1:-1])
        write("]")
        return
    write(_encode(value))


def _write(result_path: Path, payload: dict) -> None:
    handle = tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=result_path.parent, prefix=result_path.name + ".", suffix=".tmp", delete=False
    )
    try:
        with handle:
            # NaN and infinities are real values in parser output (unset float
            # properties). Python's json writes and reads them back unchanged,
            # so the result crosses the process boundary exactly as the
            # in-process call returned it. Refusing them here failed every
            # real demo.
            _dump_streaming(payload, handle.write)
        os.replace(handle.name, result_path)
    except BaseException:
        try:
            os.unlink(handle.name)
        except OSError:
            pass
        raise


def run(demo_path: str, result_path: Path) -> int:
    from parser import parse_demo_file
    from parser import NON_DEMO_FAILURES

    try:
        result = parse_demo_file(demo_path)
    except InvalidDemoError:
        payload = {"ok": False, "error_type": "InvalidDemoError"}
    except CorruptedDemoError:
        payload = {"ok": False, "error_type": "CorruptedDemoError"}
    except UnsupportedDemoError:
        payload = {"ok": False, "error_type": "UnsupportedDemoError"}
    except BaseException as exc:  # noqa: BLE001 - the boundary reports the class, never the text
        failure_class = E.classify_exception(exc)
        payload = {"ok": False, "error_type": type(exc).__name__, "failure_class": failure_class}
        _write(result_path, payload)
        # Resource exhaustion and cancellation are also visible in the exit
        # status, so a parent that cannot read the file still classifies them.
        return 3 if isinstance(exc, NON_DEMO_FAILURES) else 0
    else:
        payload = {"ok": True, "result": result}
    try:
        _write(result_path, payload)
    except (TypeError, ValueError, RecursionError) as exc:
        # The parser returned something that cannot cross the boundary. That is
        # an output defect of this run, reported as such, not a crash.
        _write(result_path, {"ok": False, "error_type": type(exc).__name__, "failure_class": E.INVALID_OUTPUT})
    return 0


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        return 64
    # Not a security boundary (parser.py is importable in the same image): it
    # keeps this module from being used as a stand-alone parse command, which
    # would run outside the execution ledger its parent records into.
    if os.environ.get(PARENT_ENV) != str(os.getppid()):
        return 77
    _die_with_parent(os.getppid())
    _apply_memory_limit()
    return run(argv[1], Path(argv[2]))


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
