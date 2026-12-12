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

__version__ = "0.42.2"
__all__ = ["DemoParser"]

_NAN = float("nan")
_INT_KINDS = ("i32", "u32", "u64")


def _bridge():
    from js import gpBridge  # type: ignore[import-not-found]  # provided by the host Worker

    return gpBridge


class PanicException(BaseException):
    """Stand-in for pyo3_runtime.PanicException: a Rust panic (WASM trap) is a
    BaseException, as under the native build, so the official code treats it the same way."""


def _call(method: str, *, value_error: type = Exception, **args):
    payload = json.loads(_bridge().call(method, json.dumps(args)))
    error = payload.get("error")
    if error is not None:
        kind = payload.get("errorKind")
        if kind == "panic":
            raise PanicException(str(error))
        if kind == "memory":
            raise MemoryError(str(error))
        if kind == "cancelled":
            raise KeyboardInterrupt("cancelled by the host")
        if kind == "value":
            raise value_error(str(error))
        raise Exception(str(error))
    return payload.get("value")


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
        return list(_call("listGameEventsNormal"))

    def list_updated_fields(self, /):
        """Property names updated in the demo (same list as the native binding)."""
        return list(_call("listUpdatedFieldsNormal"))

    def parse_event(self, /, event_name, *, player=None, other=None):
        value = _call(
            "parseEventFrame",
            value_error=ValueError,
            event_name=str(event_name),
            player=list(player or []),
            other=list(other or []),
        )
        return _frame(value, order="sorted")

    def parse_events(self, /, event_name, *, player=None, other=None):
        raise NotImplementedError("parse_events is not available in the browser runner")

    def parse_grenades(self, /, *, extra=None, grenades=True):
        """Grenade projectile rows (same columns and rows as the native binding)."""
        value = _call(
            "parseGrenadesFrame",
            value_error=ValueError,
            extra=None if extra is None else list(extra),
            grenades=bool(grenades) if grenades is not None else False,
        )
        return _frame(value, order="inserted")

    def parse_header(self, /):
        """Demo header key/value pairs."""
        return dict(_call("parseHeader"))

    def parse_item_drops(self, /):
        raise NotImplementedError("parse_item_drops is not available in the browser runner")

    def parse_player_info(self, /):
        value = _call("parsePlayerInfoFrame")
        return _frame(value, order="player_info")

    def parse_skins(self, /):
        raise NotImplementedError("parse_skins is not available in the browser runner")

    def parse_ticks(self, /, wanted_props, *, players=None, ticks=None, prop_states=None):
        if prop_states is not None:
            raise NotImplementedError("prop_states is not available in the browser runner")
        value = _call(
            "parseTicksFrame",
            props=[str(p) for p in wanted_props],
            ticks=None if ticks is None else [int(t) for t in ticks],
            players=None if players is None else [str(int(p)) for p in players],
        )
        return _frame(value, order="inserted")

    def parse_voice(self, /):
        raise NotImplementedError("parse_voice is not available in the browser runner")

    def parse_weapons(self, /, *, extra=None, ticks=None):
        """Weapons lying on the ground (not available in the browser runner)."""
        raise NotImplementedError("parse_weapons is not available in the browser runner")
