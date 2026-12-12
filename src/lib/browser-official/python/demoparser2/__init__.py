"""demoparser2 0.42.2 for the CS2 PRO browser runner (P3).

The official parser (services/cs2-demo-parser, unchanged) imports ``demoparser2`` and calls
``DemoParser(path).<api>(...)``. Under Pyodide this module stands in for the native wheel:
the public surface (names, signatures, which methods have a docstring) is the native one,
and every result is rebuilt as the pandas.DataFrame the native binding returns, with the
dtypes ``polars.DataFrame.to_pandas()`` gives under pandas 3 (production resolves pandas
3.1.x; the browser runner loads Pyodide's pandas 3.0.2). Its records are therefore:

* an integer column (int32/uint32/uint64) without missing cells -> Python ints; with a
  missing cell -> every cell is a float and missing cells are NaN;
* float32 -> float (the exact float32 value), missing -> NaN;
* bool without missing -> bool; with a missing cell -> object column: True/False/None;
* str -> str, missing -> NaN;
* an all-null column -> NaN;
* list/xyz/sticker columns (inserted by the binding as Python objects) -> as is.

Host contract (one JS object, provided by the Worker as the ``gpBridge`` global):

    gpBridge.call(method: str, args_json: str) -> str   # JSON {"value": ..., "error": str|null}

    method                 args                                          value
    parseHeader            {}                                            {str: str}
    listGameEventsNormal   {}                                            [str]
    listUpdatedFieldsNormal {}                                           [str]
    parseEventFrame        {"event_name", "player": [str], "other": [str]}   frame
    parseTicksFrame        {"props": [str], "ticks": [int]|null, "players": [str]|null}  frame
    parseGrenadesFrame     {"extra": [str]|null, "grenades": bool}       frame
    parsePlayerInfoFrame   {}                                            frame

    frame = {"columns": [str], "kinds": [str], "data": [[cell]], "emptyList": bool}
    (column-major; see scripts/client-parser/p3_official_frames.rs). u64 cells are decimal
    strings. Non-finite floats are encoded by the host as {"$f": "nan" | "inf" | "-inf"}.

GPF1 binary transport (performance hardening, contract version 1). When the host also
offers ``gpBridge.callBinary(method, args_json) -> Uint8Array``, the frame methods answer as
packed arrays (layout: scripts/client-parser/p3_official_frames.rs, "Binary frame
transport GPF1"); this module validates every length and offset and builds the SAME
DataFrame the JSON frame gives (same columns, order, dtypes, values and missing cells).
``parseEventFrames`` reads several parse_event calls that share their props in one pass
(GPB1 bundle); see ``_EventBatch``. ``"GPU1"`` means "this frame has a column kind the
binary writer does not encode": the JSON method is used for that call.

The demo itself never crosses this boundary: the host owns the File and preloads it into a
fresh WASM instance for every call. ``error`` is the parser's own message. ``errorKind``
selects the exception: "error" -> Exception (as the native binding raises for parse
failures), "value" -> ValueError for an unknown property name in parse_event/parse_grenades
(Exception in parse_ticks, as native), "panic" -> PanicException (BaseException, as
pyo3's), "memory" -> MemoryError,
"cancelled" -> KeyboardInterrupt (the official parser re-raises the last two).
"""
from __future__ import annotations

import json
import math
import os
import struct
import sys

__version__ = "0.42.2"
__all__ = ["DemoParser"]

_NAN = float("nan")
_INT_KINDS = ("i32", "u32", "u64")


def _bridge():
    from js import gpBridge  # type: ignore[import-not-found]  # provided by the host Worker

    return gpBridge


class HostReadFailure(BaseException):
    """The host could not read the demo (file moved/changed, short read, I/O error). Not a
    property of the demo: like MemoryError/KeyboardInterrupt it must end the run, never be
    recorded as "this stream has no data" (the official parser catches Exception)."""


class PanicException(BaseException):
    """Stand-in for pyo3_runtime.PanicException: a Rust panic (WASM trap) is a
    BaseException, as under the native build, so the official code treats it the same way."""


# "binary" (GPF1, default when the host offers it) or "json" (compatibility / A-B audits).
# "audit" decodes BOTH and fails the call if the two DataFrames differ (laboratory only).
TRANSPORT = "binary"


def _raise(error, kind, value_error=Exception):
    if kind == "panic":
        raise PanicException(str(error))
    if kind == "memory":
        raise MemoryError(str(error))
    if kind == "cancelled":
        raise KeyboardInterrupt("cancelled by the host")
    if kind == "value":
        raise value_error(str(error))
    if kind == "io":
        raise HostReadFailure(str(error))
    raise Exception(str(error))


def _call(method: str, *, value_error: type = Exception, **args):
    payload = json.loads(_bridge().call(method, json.dumps(args)))
    error = payload.get("error")
    if error is not None:
        _raise(error, payload.get("errorKind"), value_error)
    return payload.get("value")


def _probe(label: str) -> None:
    probe = getattr(_bridge(), "probe", None)
    if probe is not None:
        probe(label)


# Laboratory memory attribution (only when the runner started tracemalloc): for every API
# call, the peak of Python allocations BEFORE it (official code since the previous call),
# DURING it (bridge call + frame decode) and the live total after it.
PROFILE: list = []


def _mark(label: str) -> None:
    import tracemalloc

    if not tracemalloc.is_tracing():
        return
    current, peak = tracemalloc.get_traced_memory()
    PROFILE.append({"label": label, "current": current, "peak_since_last": peak})
    tracemalloc.reset_peak()


def _binary_available() -> bool:
    return TRANSPORT in ("binary", "audit") and hasattr(_bridge(), "callBinary")


def _call_binary(method: str, *, value_error: type = Exception, **args):
    """Returns a numpy uint8 array (a copy of the result in the Python heap) or None for GPU1."""
    import numpy as np

    proxy = _bridge().callBinary(method, json.dumps(args))
    try:
        size = int(proxy.byteLength)
        buf = np.empty(size, dtype=np.uint8)
        proxy.assign_to(buf)
    finally:
        destroy = getattr(proxy, "destroy", None)
        if destroy is not None:
            destroy()
    magic = bytes(buf[:4])
    if magic == b"GPE1":
        payload = json.loads(bytes(buf[4:]).decode("utf-8"))
        _raise(payload.get("error"), payload.get("errorKind"), value_error)
    if magic == b"GPU1":
        return None
    if magic not in (b"GPF1", b"GPB1"):
        raise PanicException("GPF1: unknown result magic")
    return buf


def _float(cell):
    if isinstance(cell, dict) and "$f" in cell:
        return {"nan": _NAN, "inf": math.inf, "-inf": -math.inf}[cell["$f"]]
    return float(cell)


def _column(kind: str, cells: list) -> list:
    has_missing = any(cell is None for cell in cells)
    if kind == "f32":
        return [_NAN if cell is None else _float(cell) for cell in cells]
    if kind in _INT_KINDS:
        if has_missing:
            return [_NAN if cell is None else float(int(cell)) for cell in cells]
        return [int(cell) for cell in cells]
    if kind == "bool":
        if has_missing:
            return [None if cell is None else bool(cell) for cell in cells]
        return [bool(cell) for cell in cells]
    if kind == "str":
        return [_NAN if cell is None else str(cell) for cell in cells]
    if kind == "null":
        return [_NAN for _ in cells]
    if kind in ("pyu64list", "pyu32list"):
        return [None if cell is None else [int(v) for v in cell] for cell in cells]
    if kind in ("pyxyz", "pyxy"):
        return [None if cell is None else [_float(v) for v in cell] for cell in cells]
    if kind in ("pystrlist", "pystickers", "pyinputhistory", "pysubtick"):
        return [None if cell is None else cell for cell in cells]
    raise Exception(f"unknown column kind from the WASM frame: {kind}")


_NUMPY_DTYPES = {"f32": "float32", "i32": "int32", "u32": "uint32", "u64": "uint64"}


def _series(pd, np, name: str, kind: str, cells: list):
    """One column with the dtype ``polars.DataFrame.to_pandas()`` gives it under CPython."""
    values = _column(kind, cells)
    has_missing = any(cell is None for cell in cells)
    if kind == "f32":
        return pd.Series(np.array(values, dtype="float32"), name=name)
    if kind in _INT_KINDS:
        dtype = "float64" if has_missing else _NUMPY_DTYPES[kind]
        return pd.Series(np.array(values, dtype=dtype), name=name)
    if kind == "bool":
        return pd.Series(values, name=name, dtype="object" if has_missing else "bool")
    if kind == "str":
        return pd.Series(values, name=name, dtype="str")
    if kind == "null":
        return pd.Series(np.array(values, dtype="float64"), name=name)
    return pd.Series(values, name=name, dtype="object")


def _player_info_series(pd, name: str, kind: str, cells: list):
    """parse_player_info uses ``to_pandas(use_pyarrow_extension_array=True)``: nullable
    columns whose missing cell is ``pd.NA``. The pandas nullable dtypes give the same
    records without pyarrow."""
    if kind == "u64":
        return pd.Series([None if c is None else int(c) for c in cells], name=name, dtype="UInt64")
    if kind == "i32":
        return pd.Series(cells, name=name, dtype="Int32")
    return pd.Series(cells, name=name, dtype="string")


class _Reader:
    """Bounds-checked reader of a GPF1 blob (numpy uint8 array). Every violation is a
    PanicException: a corrupt transport must stop the run, never yield partial data."""

    def __init__(self, buf, start=0, end=None):
        self.buf = buf
        self.pos = start
        self.end = len(buf) if end is None else end

    def take(self, n):
        if n < 0 or self.pos + n > self.end:
            raise PanicException("GPF1: truncated frame")
        out = self.buf[self.pos:self.pos + n]
        self.pos += n
        return out

    def u8(self):
        return int(self.take(1)[0])

    def u16(self):
        return struct.unpack("<H", bytes(self.take(2)))[0]

    def u32(self):
        return struct.unpack("<I", bytes(self.take(4)))[0]

    def text(self, n):
        try:
            return bytes(self.take(n)).decode("utf-8")
        except UnicodeDecodeError as exc:
            raise PanicException("GPF1: invalid UTF-8") from exc

    def pad8(self, base):
        rel = (self.pos - base) % 8
        if rel:
            self.take(8 - rel)


_KIND_CODES = {1: "bool", 2: "u32", 3: "i32", 4: "f32", 5: "u64", 6: "str", 7: "null", 8: "json"}
_ITEM = {"u32": "<u4", "i32": "<i4", "f32": "<f4", "u64": "<u8"}
_MAX_ROWS = 50_000_000


def _decode_gpf1(buf, start=0, end=None):
    """GPF1 -> (empty_list, [(name, kind, length, valid|None, payload)])."""
    import numpy as np

    r = _Reader(buf, start, end)
    base = start
    if bytes(r.take(4)) != b"GPF1":
        raise PanicException("GPF1: bad magic")
    if r.u32() != 1:
        raise PanicException("GPF1: unsupported version")
    flags = r.u32()
    ncols = r.u32()
    rows = r.u32()
    if r.u32() != 0 or flags & ~1 or rows > _MAX_ROWS or ncols > 100_000:
        raise PanicException("GPF1: bad header")
    if flags & 1:
        if ncols:
            raise PanicException("GPF1: emptyList with columns")
        return True, []
    cols = []
    for _ in range(ncols):
        name = r.text(r.u32())
        code = r.u8()
        has_missing = r.u8()
        sub = r.text(r.u16())
        length = r.u32()
        if code not in _KIND_CODES or has_missing not in (0, 1) or length > rows:
            raise PanicException("GPF1: bad column header")
        kind = _KIND_CODES[code]
        if (kind == "json") != bool(sub):
            raise PanicException("GPF1: bad subkind")
        r.pad8(base)
        valid = None
        if has_missing:
            valid = r.take(length).view(np.bool_)
            if not np.all(r.buf[r.pos - length:r.pos] <= 1):
                raise PanicException("GPF1: bad validity byte")
            r.pad8(base)
        if kind == "bool":
            payload = r.take(length)
            if not np.all(payload <= 1):
                raise PanicException("GPF1: bad bool byte")
            r.pad8(base)
        elif kind in _ITEM:
            width = 8 if kind == "u64" else 4
            payload = r.take(length * width).view(_ITEM[kind])
            r.pad8(base)
        elif kind == "str":
            offsets = r.take((length + 1) * 4).view("<u4")
            r.pad8(base)
            total = int(offsets[-1]) if length + 1 else 0
            if offsets[0] != 0 or (length and np.any(offsets[1:] < offsets[:-1])):
                raise PanicException("GPF1: bad string offsets")
            data = bytes(r.take(total))
            r.pad8(base)
            payload = (offsets, data)
        elif kind == "null":
            payload = None
        else:
            text = r.text(r.u32())
            r.pad8(base)
            try:
                payload = json.loads(text)
            except ValueError as exc:
                raise PanicException("GPF1: bad JSON column") from exc
            if not isinstance(payload, list) or len(payload) != length:
                raise PanicException("GPF1: bad JSON column length")
            kind = sub
        cols.append((name, kind, length, valid, payload))
    if r.pos != r.end:
        raise PanicException("GPF1: trailing bytes")
    return False, cols


def _series_bin(pd, np, name, kind, length, valid, payload):
    """The Series _series() builds from the JSON cells, built from packed arrays."""
    missing = valid is not None and not bool(valid.all())
    if kind == "f32":
        arr = np.array(payload, dtype="float32")  # own copy: the blob is freed after the frame
        if missing:
            arr[~valid] = np.float32("nan")
        return pd.Series(arr, name=name, copy=False)
    if kind in _INT_KINDS:
        if missing:
            arr = payload.astype("float64")
            arr[~valid] = np.nan
            return pd.Series(arr, name=name, copy=False)
        return pd.Series(np.array(payload, dtype=_NUMPY_DTYPES[kind]), name=name, copy=False)
    if kind == "bool":
        if missing:
            values = [None if not ok else bool(v) for v, ok in zip(payload.tolist(), valid.tolist())]
            return pd.Series(values, name=name, dtype="object")
        return pd.Series(payload.astype(bool), name=name, dtype="bool")
    if kind == "str":
        offsets, data = payload
        bounds = offsets.tolist()
        ok = valid.tolist() if valid is not None else None
        seen: dict = {}
        values = []
        for i in range(length):
            if ok is not None and not ok[i]:
                values.append(_NAN)
                continue
            raw = data[bounds[i]:bounds[i + 1]]
            text = seen.get(raw)
            if text is None:
                try:
                    text = raw.decode("utf-8")
                except UnicodeDecodeError as exc:
                    raise PanicException("GPF1: invalid UTF-8 cell") from exc
                seen[raw] = text
            values.append(text)
        return pd.Series(values, name=name, dtype="str")
    if kind == "null":
        return pd.Series(np.full(length, np.nan, dtype="float64"), name=name, copy=False)
    return _series(pd, np, name, kind, payload)


def _frame_bin(buf, *, order: str, start=0, end=None):
    """Same DataFrame as _frame(), from a GPF1 blob."""
    empty, cols = _decode_gpf1(buf, start, end)
    if empty:
        return []
    import numpy as np
    import pandas as pd

    names = [c[0] for c in cols]
    kinds = [c[1] for c in cols]
    by_name = {n: _series_bin(pd, np, n, k, ln, v, pl) for n, k, ln, v, pl in cols}
    if order == "sorted":
        columns = sorted(names)
    else:
        arrow = [n for n, k in zip(names, kinds) if not k.startswith("py")]
        objects = [n for n, k in zip(names, kinds) if k.startswith("py")]
        columns = list(reversed(objects)) + arrow
    if not columns:
        return pd.DataFrame()
    return pd.concat([by_name[n] for n in columns], axis=1)


def _same_frame(a, b) -> bool:
    """Audit transport: equal type, columns, dtypes and values (NaN == NaN), and the same
    sign bit in every float cell (assert_frame_equal treats -0.0 == 0.0)."""
    import numpy as np
    import pandas as pd

    if isinstance(a, list) or isinstance(b, list):
        return isinstance(a, list) and isinstance(b, list) and a == b
    try:
        pd.testing.assert_frame_equal(a, b, check_exact=True, check_dtype=True,
                                      check_column_type=True, check_index_type=True)
    except AssertionError:
        return False
    for name in a.columns:
        if a[name].dtype.kind == "f":
            if not np.array_equal(np.signbit(a[name].to_numpy()), np.signbit(b[name].to_numpy())):
                return False
    return True


def _frame_call(json_method, order, *, value_error=Exception, **args):
    """One frame API call through the selected transport (binary with JSON fallback)."""
    _mark(f"before:{json_method}")
    try:
        return _frame_call_inner(json_method, order, value_error=value_error, **args)
    finally:
        _mark(f"decoded:{json_method}")


def _frame_call_inner(json_method, order, *, value_error=Exception, **args):
    if _binary_available():
        buf = _call_binary(json_method, value_error=value_error, **args)
        if buf is not None:
            frame = _frame_bin(buf, order=order)
            del buf
            if TRANSPORT == "audit":
                reference = _frame(_call(json_method, value_error=value_error, **args), order=order)
                if not _same_frame(frame, reference):
                    raise PanicException(f"GPF1 audit: binary frame differs from JSON ({json_method})")
            return frame
    return _frame(_call(json_method, value_error=value_error, **args), order=order)


class _EventBatch:
    """parse_event calls answered from ONE pass over the demo per props group.

    The official parser lists the events of the demo (list_game_events) and then calls
    parse_event once per event, with player X/Y/Z for its position events
    (parser._POSITION_EVENTS / _EVENT_POSITION_PROPS) and no props otherwise. On the first
    parse_event of a props group, every inventory event of that group is read in one
    parseEventFrames call; each frame is decoded only when the official code asks for it, and
    it is handed out once (popped). A frame is served only for the exact same (name, player,
    other); anything else is an individual call, so a wrong hint costs time, never
    correctness. Any other API call drops the batch (memory is bounded to the event loop).

    Never batched (the core links them across names): item_purchase / item_sold
    (add_item_purchase_sell_column) and player_first_connect (deduplicated across output)."""

    SINGLE_ONLY = frozenset({"item_purchase", "item_sold", "player_first_connect"})

    def __init__(self):
        self.inventory = None
        self.frames = {}
        self.done_groups = set()

    def drop(self):
        self.frames = {}

    def _groups(self):
        official = sys.modules.get("parser")
        position_events = getattr(official, "_POSITION_EVENTS", None)
        position_props = getattr(official, "_EVENT_POSITION_PROPS", None)
        if not isinstance(position_events, (set, frozenset, list, tuple)) or not isinstance(
            position_props, (list, tuple)
        ):
            return None
        names = sorted(n for n in self.inventory if n not in self.SINGLE_ONLY)
        pos = [n for n in names if n in position_events]
        plain = [n for n in names if n not in position_events]
        return {((), ()): plain, (tuple(str(p) for p in position_props), ()): pos}

    def take(self, name, player, other):
        key = (name, tuple(player), tuple(other))
        if key in self.frames:
            return self.frames.pop(key)
        group_key = (tuple(player), tuple(other))
        if (self.inventory is None or name not in self.inventory or name in self.SINGLE_ONLY
                or group_key in self.done_groups or not _binary_available()):
            return None
        groups = self._groups()
        if groups is None or name not in groups.get(group_key, ()):
            return None
        self.done_groups.add(group_key)
        names = groups[group_key]
        if len(names) < 2:
            return None
        try:
            buf = _call_binary("parseEventFrames", event_names=names, player=list(player), other=list(other))
        except (PanicException, MemoryError, Exception):  # noqa: BLE001
            # A failure of the one batched pass is not attributed to this event: every event
            # of the group is read with its own call instead (exactly as without batching).
            # Cancellation (KeyboardInterrupt) and host read failures still end the run.
            return None
        if buf is None:
            return None
        for entry_name, status, start, end in _read_bundle(buf):
            if status == 0:
                self.frames[(entry_name, group_key[0], group_key[1])] = ("frame", buf, start, end)
            elif status == 1:
                text = bytes(buf[start:end]).decode("utf-8", "replace")
                self.frames[(entry_name, group_key[0], group_key[1])] = ("error", text, 0, 0)
        return self.frames.pop(key, None)


def _read_bundle(buf):
    r = _Reader(buf)
    if bytes(r.take(4)) != b"GPB1" or r.u32() != 1:
        raise PanicException("GPB1: bad header")
    count = r.u32()
    if count > 100_000:
        raise PanicException("GPB1: bad count")
    entries = []
    for _ in range(count):
        name = r.text(r.u32())
        status = r.u8()
        size = r.u32()
        start = r.pos
        r.take(size)
        if status not in (0, 1, 2):
            raise PanicException("GPB1: bad status")
        entries.append((name, status, start, start + size))
        r.pad8(0)
    if r.pos != r.end:
        raise PanicException("GPB1: trailing bytes")
    return entries


_BATCH = _EventBatch()


def _frame(value, *, order: str):
    """Rebuild the pandas.DataFrame of the native binding. ``order``: "sorted" (parse_event:
    the binding reindexes by sorted names), "inserted" (parse_ticks/parse_grenades: the
    binding discards its reindex, so the Python-object columns inserted at 0 come first,
    last inserted first) or "player_info"."""
    if value.get("emptyList"):
        return []
    import numpy as np
    import pandas as pd

    names = list(value["columns"])
    kinds = list(value["kinds"])
    data = list(value["data"])
    if order == "player_info":
        series = [_player_info_series(pd, n, k, c) for n, k, c in zip(names, kinds, data)]
        return pd.concat(series, axis=1) if series else pd.DataFrame()
    by_name = {n: _series(pd, np, n, k, c) for n, k, c in zip(names, kinds, data)}
    if order == "sorted":
        columns = sorted(names)
    else:
        arrow = [n for n, k in zip(names, kinds) if not k.startswith("py")]
        objects = [n for n, k in zip(names, kinds) if k.startswith("py")]
        columns = list(reversed(objects)) + arrow
    if not columns:
        return pd.DataFrame()
    return pd.concat([by_name[n] for n in columns], axis=1)


class DemoParser:
    def __init__(self, demo_path):
        # The native binding memory-maps the path; a missing file fails here as well.
        if not os.path.isfile(str(demo_path)):
            # Same class and text as the native constructor (create_mmap -> FileNotFound).
            raise Exception(
                f'FileNotFound("No such file or directory (os error 2)"). File name: {demo_path}'
            )
        self._path = str(demo_path)

    def list_game_events(self, /):
        _BATCH.drop()
        names = list(_call("listGameEventsNormal"))
        _BATCH.inventory = frozenset(str(n) for n in names)
        _BATCH.done_groups = set()
        return names

    def list_updated_fields(self, /):
        """Property names updated in the demo (same list as the native binding)."""
        _BATCH.drop()
        return list(_call("listUpdatedFieldsNormal"))

    def parse_event(self, /, event_name, *, player=None, other=None):
        name = str(event_name)
        player = list(player or [])
        other = list(other or [])
        hit = _BATCH.take(name, player, other)
        if hit is not None:
            kind, data, start, end = hit
            if kind == "error":
                tagged = data.startswith("[[panic]]")
                _raise(data[len("[[panic]]"):] if tagged else data, "panic" if tagged else "error")
            frame = _frame_bin(data, order="sorted", start=start, end=end)
            if TRANSPORT == "audit":
                # Batched frame vs its own call (which itself compares binary vs JSON).
                single = _frame_call("parseEventFrame", "sorted", value_error=ValueError,
                                     event_name=name, player=player, other=other)
                if not _same_frame(frame, single):
                    raise PanicException(f"GPB1 audit: batched frame differs from its own call ({name})")
            return frame
        return _frame_call("parseEventFrame", "sorted", value_error=ValueError,
                           event_name=name, player=player, other=other)

    def parse_events(self, /, event_name, *, player=None, other=None):
        raise NotImplementedError("parse_events is not available in the browser runner")

    def parse_grenades(self, /, *, extra=None, grenades=True):
        """Grenade projectile rows (same columns and rows as the native binding)."""
        _BATCH.drop()
        return _frame_call("parseGrenadesFrame", "inserted", value_error=ValueError,
                           extra=None if extra is None else list(extra),
                           grenades=bool(grenades) if grenades is not None else False)

    def parse_header(self, /):
        """Demo header key/value pairs."""
        _BATCH.drop()
        return dict(_call("parseHeader"))

    def parse_item_drops(self, /):
        raise NotImplementedError("parse_item_drops is not available in the browser runner")

    def parse_player_info(self, /):
        _BATCH.drop()
        value = _call("parsePlayerInfoFrame")
        return _frame(value, order="player_info")

    def parse_skins(self, /):
        raise NotImplementedError("parse_skins is not available in the browser runner")

    def parse_ticks(self, /, wanted_props, *, players=None, ticks=None, prop_states=None):
        if prop_states is not None:
            raise NotImplementedError("prop_states is not available in the browser runner")
        _BATCH.drop()
        return _frame_call("parseTicksFrame", "inserted",
                           props=[str(p) for p in wanted_props],
                           ticks=None if ticks is None else [int(t) for t in ticks],
                           players=None if players is None else [str(int(p)) for p in players])

    def parse_voice(self, /):
        raise NotImplementedError("parse_voice is not available in the browser runner")

    def parse_weapons(self, /, *, extra=None, ticks=None):
        """Weapons lying on the ground (not available in the browser runner)."""
        raise NotImplementedError("parse_weapons is not available in the browser runner")
