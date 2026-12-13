"""Server Parser Lab 1.0 — shadow check of B5: every fast record list must equal to_dict's.

Installed in the measured child (LAB_VERIFY_RECORDS=1). For every frame that takes the fast
path, `frame.to_dict(orient="records")` is also computed and compared strictly: same row count,
same key order, same value types, same values (NaN == NaN, 0.0 and -0.0 distinguished).
Any difference aborts the run (exit != 0), so a benchmark can never hide it.
"""
import math

stats = {"frames": 0, "rows": 0, "empty_events_checked": 0}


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
        if len(ref) != len(fast):
            raise AssertionError("B5 row count mismatch")
        for x, y in zip(fast, ref):
            if list(x) != list(y) or not all(_same(x[k], y[k]) for k in x):
                raise AssertionError("B5 record mismatch")
        stats["frames"] += 1
        stats["rows"] += len(ref)
        return fast

    P._fast_records = checked

    real_prefetch = getattr(P, "_prefetch_plain_event_frames", None)
    if real_prefetch is not None:
        def checked_prefetch(demo, names):
            frames = real_prefetch(demo, names)
            for name, frame in frames.items():
                if isinstance(frame, list):
                    # B1b: a name the batch omitted must be what parse_event returns
                    single = demo.parse_event(name)
                    if not (isinstance(single, list) and single == []):
                        raise AssertionError("B1b empty-event mismatch")
                    stats["empty_events_checked"] += 1
            return frames
        P._prefetch_plain_event_frames = checked_prefetch
    return stats
