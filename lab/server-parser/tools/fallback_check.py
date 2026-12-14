"""Force engine B's batch prefetch to fail and prove the per-event fallback gives engine A's bytes.

Usage (from an engine dir as cwd): python fallback_check.py ENGINE_DIR DEMO OUT
`demoparser2.DemoParser.parse_events` is replaced by a function that raises RuntimeError, so
`_prefetch_plain_event_frames` must return {} and every event goes through the original path.
"""
import os, sys
engine, demo, out = sys.argv[1:4]
os.chdir(engine); sys.path.insert(0, engine)
import demoparser2
import functools
calls = {"n": 0}
@functools.wraps(demoparser2.DemoParser.parse_events)  # keeps signature/docstring seen by the capability catalog
def failing(self, *a, **k):
    calls["n"] += 1
    raise RuntimeError("lab: forced batch failure")
demoparser2.DemoParser.parse_events = failing
from pathlib import Path
import parser_child
parser_child.run(demo, Path(out))
print("forced_failures", calls["n"], file=sys.stderr)
