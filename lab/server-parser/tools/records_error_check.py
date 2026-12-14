"""Server Parser Lab 1.0 — inject a record-conversion error into one event, in either engine.

Frames returned by demoparser2's parse_event / parse_events are tagged with their event name
(DataFrame.attrs, which to_dict ignores); the engine's _records then raises ValueError for the
chosen event. Engine A meets the error inside _parse_event_with_context; engine B meets it on
the prefetched (batched) frame. Both must end with byte-identical output files.
Usage: python records_error_check.py ENGINE_DIR DEMO EVENT OUT
"""
import functools, os, sys
from pathlib import Path
engine, demo, event, out = sys.argv[1:5]
os.chdir(engine); sys.path.insert(0, engine)
import demoparser2
DP = demoparser2.DemoParser
real_one, real_many = DP.parse_event, DP.parse_events


@functools.wraps(real_one)  # keep the signature the capability catalog records
def parse_event(self, event_name, *a, **k):
    frame = real_one(self, event_name, *a, **k)
    if hasattr(frame, "attrs"):
        frame.attrs["lab_event"] = event_name
    return frame


@functools.wraps(real_many)
def parse_events(self, *a, **k):
    pairs = real_many(self, *a, **k)
    for name, frame in pairs:
        if hasattr(frame, "attrs"):
            frame.attrs["lab_event"] = name
    return pairs


DP.parse_event, DP.parse_events = parse_event, parse_events
import parser as P
real_records = P._records
hits = {"n": 0}


def records(frame):
    if getattr(frame, "attrs", {}).get("lab_event") == event:
        hits["n"] += 1
        raise ValueError("lab: injected record conversion failure")
    return real_records(frame)


P._records = records
import parser_child
parser_child.run(demo, Path(out))
print("injected_failures", hits["n"], file=sys.stderr)
