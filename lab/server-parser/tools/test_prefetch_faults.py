"""Server Parser Lab 1.0 — B1 fault paths of _prefetch_plain_event_frames, with a fake demo.

- ordinary errors from parse_events (ValueError, RuntimeError, a pyo3-style panic, which is a
  BaseException subclass) -> {} so every event takes engine A's per-event path;
- process-level failures (MemoryError, KeyboardInterrupt, SystemExit) -> propagate, ending the
  parse exactly as the same failure in engine A's parse_event would;
- a batch omitting a name -> [] for it; position events are never batched.
Usage: python test_prefetch_faults.py ENGINE_B_DIR
"""
import sys
sys.path.insert(0, sys.argv[1])
import parser as P


class PanicException(BaseException):  # how pyo3 surfaces a Rust panic
    pass


class Demo:
    def __init__(self, behaviour):
        self.behaviour = behaviour
        self.calls = []

    def parse_events(self, names):
        self.calls.append(list(names))
        if isinstance(self.behaviour, type) and issubclass(self.behaviour, BaseException):
            raise self.behaviour("lab")
        return self.behaviour


fail = 0
for exc in (ValueError, RuntimeError, PanicException):
    if P._prefetch_plain_event_frames(Demo(exc), ["round_start"]) != {}:
        fail += 1; print("FAIL fallback", exc.__name__)
for exc in (MemoryError, KeyboardInterrupt, SystemExit):
    try:
        P._prefetch_plain_event_frames(Demo(exc), ["round_start"])
        fail += 1; print("FAIL not propagated", exc.__name__)
    except exc:
        pass
d = Demo([("round_start", "FRAME")])
got = P._prefetch_plain_event_frames(d, ["round_start", "round_end", "player_death"])
if got != {"round_start": "FRAME", "round_end": []}:
    fail += 1; print("FAIL omitted/position", got)
if any("player_death" in c for c in d.calls):
    fail += 1; print("FAIL position event batched")
print("prefetch fault cases", 8, "failures", fail)
sys.exit(1 if fail else 0)
