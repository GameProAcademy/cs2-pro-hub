"""Server Parser Lab 1.0 — shadow check of B5: every fast record list must equal to_dict's.

Installed in the measured child (LAB_VERIFY_RECORDS=1). For every frame that takes the fast
path, `frame.to_dict(orient="records")` is also computed and compared strictly: same row count,
same key order, same value types, same values (NaN == NaN, 0.0 and -0.0 distinguished).
Any difference aborts the run (exit != 0), so a benchmark can never hide it: the failure is a
`ShadowMismatch`, a SystemExit subclass, which the parser's `except Exception` handlers cannot
swallow and `_reraise_non_demo_failure` re-raises.

With LAB_VERIFY_BATCH=1 every frame returned by the B1 batch (`parse_events`) is also compared
with a real `parse_event(name)` call (same column order, same dtypes, same records, strictly).
That costs one extra pass over the demo per event, so it is used on a subset of demos.
"""
import math
import os

stats = {"frames": 0, "rows": 0, "empty_events_checked": 0, "batch_frames_checked": 0}


class ShadowMismatch(SystemExit):
    pass


def _same_records(fast, ref, what):
    if len(ref) != len(fast):
        raise ShadowMismatch(f"{what} row count mismatch")
    for x, y in zip(fast, ref):
        if list(x) != list(y) or not all(_same(x[k], y[k]) for k in x):
            raise ShadowMismatch(f"{what} record mismatch")


def _same(a, b):
    if type(a) is not type(b):
        return False
    if type(a) is float:
        if math.isnan(a):
            return math.isnan(b)
        return a == b and math.copysign(1.0, a) == math.copysign(1.0, b)
    return a == b


def install(P):
    real = P._fast_records

    def checked(frame):
        fast = real(frame)
        if fast is None:
            return None
        ref = frame.to_dict(orient="records")
        _same_records(fast, ref, "B5")
        stats["frames"] += 1
        stats["rows"] += len(ref)
        return fast

    P._fast_records = checked

    check_batch = os.environ.get("LAB_VERIFY_BATCH") == "1"
    real_prefetch = getattr(P, "_prefetch_plain_event_frames", None)
    if real_prefetch is not None:
        def checked_prefetch(demo, names):
            frames = real_prefetch(demo, names)
            for name, frame in frames.items():
                if isinstance(frame, list):
                    # B1b: a name the batch omitted must be what parse_event returns
                    single = demo.parse_event(name)
                    if not (isinstance(single, list) and single == []):
                        raise ShadowMismatch("B1b empty-event mismatch")
                    stats["empty_events_checked"] += 1
                elif check_batch:
                    single = demo.parse_event(name)
                    if (type(single) is not type(frame) or list(single.columns) != list(frame.columns)
                            or [str(t) for t in single.dtypes] != [str(t) for t in frame.dtypes]):
                        raise ShadowMismatch("B1 batch frame layout mismatch")
                    _same_records(frame.to_dict(orient="records"), single.to_dict(orient="records"), "B1")
                    stats["batch_frames_checked"] += 1
            return frames
        P._prefetch_plain_event_frames = checked_prefetch
    return stats
