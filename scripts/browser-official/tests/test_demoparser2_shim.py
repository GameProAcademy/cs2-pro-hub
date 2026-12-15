"""Unit tests of the browser demoparser2 shim (CPython + pandas, no demo, fake host).

Run: python -m unittest scripts/browser-official/tests/test_demoparser2_shim.py
The expected records are what polars.DataFrame.to_pandas() gives under pandas 3.
"""
import importlib.util
import inspect
import json
import math
import pathlib
import sys
import tempfile
import types
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[3]
SHIM = ROOT / "src/lib/browser-official/python/demoparser2/__init__.py"


class FakeBridge:
    def __init__(self):
        self.replies = {}
        self.calls = []

    def call(self, method, args_json):
        self.calls.append((method, json.loads(args_json)))
        reply = self.replies[method]
        return reply if isinstance(reply, str) else json.dumps(reply)


def load(bridge):
    js = types.ModuleType("js")
    js.gpBridge = bridge
    sys.modules["js"] = js
    spec = importlib.util.spec_from_file_location("demoparser2_shim_under_test", SHIM)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def frame(columns, kinds, data, empty=False):
    return {"value": {"columns": columns, "kinds": kinds, "data": data, "emptyList": empty}, "error": None}


class ShimTest(unittest.TestCase):
    def setUp(self):
        self.bridge = FakeBridge()
        self.mod = load(self.bridge)
        self.demo = tempfile.NamedTemporaryFile(suffix=".dem", delete=False)
        self.demo.write(b"PBDEMS2\0")
        self.demo.close()
        self.parser = self.mod.DemoParser(self.demo.name)

    def test_public_surface_matches_the_native_binding(self):
        expected = {
            "list_game_events": ("(self, /)", False),
            "list_updated_fields": ("(self, /)", True),
            "parse_event": ("(self, /, event_name, *, player=None, other=None)", False),
            "parse_events": ("(self, /, event_name, *, player=None, other=None)", False),
            "parse_grenades": ("(self, /, *, extra=None, grenades=True)", True),
            "parse_header": ("(self, /)", True),
            "parse_item_drops": ("(self, /)", False),
            "parse_player_info": ("(self, /)", False),
            "parse_skins": ("(self, /)", False),
            "parse_ticks": ("(self, /, wanted_props, *, players=None, ticks=None, prop_states=None)", False),
            "parse_voice": ("(self, /)", False),
            "parse_weapons": ("(self, /, *, extra=None, ticks=None)", True),
        }
        cls = self.mod.DemoParser
        found = {n: (str(inspect.signature(getattr(cls, n))), bool(inspect.getdoc(getattr(cls, n))))
                 for n in dir(cls) if not n.startswith("_") and callable(getattr(cls, n))}
        self.assertEqual(found, expected)

    def test_missing_file_fails_like_the_native_constructor(self):
        with self.assertRaises(Exception) as caught:
            self.mod.DemoParser("/nonexistent/demo.dem")
        self.assertIs(type(caught.exception), Exception)
        self.assertEqual(str(caught.exception),
                         'FileNotFound("No such file or directory (os error 2)"). File name: /nonexistent/demo.dem')

    def test_unknown_property_raises_the_native_class(self):
        reply = {"value": None, "error": "PropNotFound", "errorKind": "value"}
        self.bridge.replies["parseEventFrame"] = reply
        self.bridge.replies["parseGrenadesFrame"] = reply
        self.bridge.replies["parseTicksFrame"] = reply
        with self.assertRaises(ValueError):
            self.parser.parse_event("x", player=["nope"])
        with self.assertRaises(ValueError):
            self.parser.parse_grenades(extra=["nope"])
        with self.assertRaises(Exception) as caught:
            self.parser.parse_ticks(["nope"])
        self.assertIs(type(caught.exception), Exception)

    def test_event_frame_dtypes_and_records(self):
        self.bridge.replies["parseEventFrame"] = frame(
            ["tick", "a", "s", "b", "x", "n", "id"],
            ["i32", "u32", "str", "bool", "f32", "null", "u64"],
            [[1, 2], [None, 3], ["q", None], [True, None], [1.5, {"$f": "inf"}], [None, None],
             ["76561198000000001", "76561198000000002"]],
        )
        df = self.parser.parse_event("x", player=["X"])
        self.assertEqual(list(df.columns), sorted(["tick", "a", "s", "b", "x", "n", "id"]))
        self.assertEqual(dict(df.dtypes.astype(str)), {
            "a": "float64", "b": "object", "id": "uint64", "n": "float64", "s": "str", "tick": "int32", "x": "float32"})
        rows = df.to_dict(orient="records")
        self.assertEqual(rows[0]["tick"], 1)
        self.assertIsInstance(rows[0]["tick"], int)
        self.assertTrue(math.isnan(rows[0]["a"]))
        self.assertEqual(rows[1]["a"], 3.0)
        self.assertIsInstance(rows[1]["a"], float)
        self.assertIs(rows[1]["b"], None)
        self.assertTrue(math.isnan(rows[1]["s"]))
        self.assertEqual(rows[1]["x"], math.inf)
        self.assertEqual(rows[0]["id"], 76561198000000001)
        self.assertEqual(self.bridge.calls[-1], ("parseEventFrame", {"event_name": "x", "player": ["X"], "other": []}))

    def test_empty_event_is_an_empty_list_like_the_native_binding(self):
        self.bridge.replies["parseEventFrame"] = frame([], [], [], empty=True)
        self.assertEqual(self.parser.parse_event("nothing"), [])

    def test_ticks_put_python_object_columns_first(self):
        self.bridge.replies["parseTicksFrame"] = frame(
            ["tick", "steamid", "inv", "pos"], ["i32", "u64", "pystrlist", "pyxyz"],
            [[5], ["76561198000000001"], [["ak47"]], [[1.0, 2.0, 3.0]]])
        df = self.parser.parse_ticks(["inventory"], ticks=[5], players=[76561198000000001])
        self.assertEqual(list(df.columns), ["pos", "inv", "tick", "steamid"])
        self.assertEqual(df.to_dict(orient="records"),
                         [{"pos": [1.0, 2.0, 3.0], "inv": ["ak47"], "tick": 5, "steamid": 76561198000000001}])
        self.assertEqual(self.bridge.calls[-1][1], {"props": ["inventory"], "ticks": [5], "players": ["76561198000000001"]})

    def test_player_info_uses_nullable_columns(self):
        self.bridge.replies["parsePlayerInfoFrame"] = frame(
            ["steamid", "name", "team_number"], ["u64", "str", "i32"], [["76561198000000001", None], ["a", None], [2, None]])
        rows = self.parser.parse_player_info().to_dict(orient="records")
        self.assertEqual(rows[0], {"steamid": 76561198000000001, "name": "a", "team_number": 2})
        self.assertTrue(all(v is None for v in rows[1].values()))

    def test_error_kinds_raise_what_the_native_build_raises(self):
        for kind, exc in (("error", Exception), ("memory", MemoryError), ("cancelled", KeyboardInterrupt),
                          ("panic", self.mod.PanicException)):
            self.bridge.replies["parseHeader"] = {"value": None, "error": "boom", "errorKind": kind}
            with self.assertRaises(exc):
                self.parser.parse_header()
        self.assertTrue(issubclass(self.mod.PanicException, BaseException))
        self.assertFalse(issubclass(self.mod.PanicException, Exception))

    def test_unsupported_apis_fail_loudly(self):
        for name in ("parse_item_drops", "parse_skins", "parse_voice"):
            with self.assertRaises(NotImplementedError):
                getattr(self.parser, name)()
        with self.assertRaises(NotImplementedError):
            self.parser.parse_ticks(["X"], prop_states=[1])


if __name__ == "__main__":
    unittest.main()


# ---------------------------------------------------------------------------------------------
# GPF1 binary transport (performance hardening). The encoder below is a test-only mirror of
# P3Bin in scripts/client-parser/p3_official_frames.rs; the real WASM output is checked
# against the JSON frames on real demos by TRANSPORT=audit runs (docs/browser-parser).
# ---------------------------------------------------------------------------------------------
import struct  # noqa: E402

_CODES = {"bool": 1, "u32": 2, "i32": 3, "f32": 4, "u64": 5, "str": 6, "null": 7}
_FMT = {"u32": "<I", "i32": "<i", "f32": "<f", "u64": "<Q"}


def _pad(buf):
    while len(buf) % 8:
        buf.append(0)


def encode_gpf1(value):
    """JSON frame dict (columns/kinds/data/emptyList) -> GPF1 bytes."""
    buf = bytearray(b"GPF1" + struct.pack("<IIIII", 1, 1 if value.get("emptyList") else 0, 0, 0, 0))
    if value.get("emptyList"):
        return bytes(buf)
    rows = 0
    for name, kind, cells in zip(value["columns"], value["kinds"], value["data"]):
        missing = any(c is None for c in cells) or kind == "null" and len(cells) > 0
        code = _CODES.get(kind, 8)
        sub = b"" if code != 8 else kind.encode()
        nb = name.encode()
        buf += struct.pack("<I", len(nb)) + nb + bytes([code, 1 if missing else 0]) + struct.pack("<H", len(sub)) + sub
        buf += struct.pack("<I", len(cells))
        _pad(buf)
        if missing:
            buf += bytes(0 if (c is None or kind == "null") else 1 for c in cells)
            _pad(buf)
        if kind == "bool":
            buf += bytes(1 if c is True else 0 for c in cells)
            _pad(buf)
        elif kind in _FMT:
            for c in cells:
                v = 0 if c is None else (int(c) if kind != "f32" else _float_cell(c))
                buf += struct.pack(_FMT[kind], v)
            _pad(buf)
        elif kind == "str":
            offsets, data, off = [0], bytearray(), 0
            for c in cells:
                if c is not None:
                    data += c.encode()
                    off += len(c.encode())
                offsets.append(off)
            buf += b"".join(struct.pack("<I", o) for o in offsets)
            _pad(buf)
            buf += data
            _pad(buf)
        elif kind == "null":
            pass
        else:
            text = json.dumps(cells).encode()
            buf += struct.pack("<I", len(text)) + text
            _pad(buf)
        rows = max(rows, len(cells))
    struct.pack_into("<II", buf, 12, len(value["columns"]), rows)
    return bytes(buf)


def _float_cell(c):
    if isinstance(c, dict):
        return {"nan": math.nan, "inf": math.inf, "-inf": -math.inf}[c["$f"]]
    return float(c)


def encode_bundle(entries):
    out = bytearray(b"GPB1" + struct.pack("<II", 1, len(entries)))
    for name, status, payload in entries:
        nb = name.encode()
        out += struct.pack("<I", len(nb)) + nb + bytes([status]) + struct.pack("<I", len(payload)) + payload
        _pad(out)
    return bytes(out)


class FakeJsBytes:
    """What Pyodide hands Python for a JS Uint8Array (byteLength, assign_to, destroy)."""

    def __init__(self, data: bytes):
        self.data = data
        self.byteLength = len(data)

    def assign_to(self, target):
        target[:] = memoryview(self.data).cast("B") if self.data else target[:0]

    def destroy(self):
        pass


class FakeBinaryBridge(FakeBridge):
    def __init__(self):
        super().__init__()
        self.binary = {}
        self.binary_calls = []

    def callBinary(self, method, args_json):
        args = json.loads(args_json)
        self.binary_calls.append((method, args))
        reply = self.binary[method]
        return FakeJsBytes(reply(args) if callable(reply) else reply)


RICH = {
    "columns": ["tick", "flag", "maybe_flag", "x", "maybe_x", "sid", "maybe_sid", "name", "maybe_name", "u", "nothing",
                "pos"],
    "kinds": ["i32", "bool", "bool", "f32", "f32", "u64", "u64", "str", "str", "u32", "null", "pyxyz"],
    "data": [
        [1, 2, 3],
        [True, False, True],
        [True, None, False],
        [0.5, {"$f": "nan"}, -1.25],
        [None, 2.5, {"$f": "inf"}],
        ["76561198000000001", "18446744073709551615", "1"],
        ["76561198000000001", None, "3"],
        ["a", "bé", ""],
        [None, "x", "x"],
        [7, 8, 4294967295],
        [None, None, None],
        [[1.0, 2.0, {"$f": "nan"}], None, [0.0, -0.5, 3.0]],
    ],
    "emptyList": False,
}


class BinaryTransportTest(unittest.TestCase):
    def setUp(self):
        self.bridge = FakeBinaryBridge()
        self.mod = load(self.bridge)
        self.demo = tempfile.NamedTemporaryFile(suffix=".dem", delete=False)
        self.demo.write(b"PBDEMS2\0")
        self.demo.close()
        self.parser = self.mod.DemoParser(self.demo.name)

    def _same(self, a, b):
        import pandas as pd

        pd.testing.assert_frame_equal(a, b, check_exact=True, check_dtype=True)
        self.assertEqual(list(a.columns), list(b.columns))

    def test_binary_frame_equals_json_frame_for_every_kind(self):
        import numpy as np

        blob = np.frombuffer(encode_gpf1(RICH), dtype=np.uint8).copy()
        for order in ("sorted", "inserted"):
            self._same(self.mod._frame_bin(blob, order=order), self.mod._frame(RICH, order=order))

    def test_ticks_and_grenades_use_binary_when_offered(self):
        self.bridge.binary["parseTicksFrame"] = encode_gpf1(RICH)
        self.bridge.replies["parseTicksFrame"] = {"value": RICH, "error": None}
        got = self.parser.parse_ticks(["X"])
        self.assertEqual([m for m, _ in self.bridge.binary_calls], ["parseTicksFrame"])
        self.assertEqual(self.bridge.calls, [])
        self._same(got, self.mod._frame(RICH, order="inserted"))

    def test_unsupported_frame_falls_back_to_json(self):
        self.bridge.binary["parseGrenadesFrame"] = b"GPU1"
        self.bridge.replies["parseGrenadesFrame"] = {"value": RICH, "error": None}
        got = self.parser.parse_grenades()
        self.assertEqual([m for m, _ in self.bridge.calls], ["parseGrenadesFrame"])
        self._same(got, self.mod._frame(RICH, order="inserted"))

    def test_audit_transport_compares_both(self):
        self.mod.TRANSPORT = "audit"
        self.bridge.binary["parseTicksFrame"] = encode_gpf1(RICH)
        self.bridge.replies["parseTicksFrame"] = {"value": RICH, "error": None}
        self.parser.parse_ticks(["X"])
        other = dict(RICH, data=[list(c) for c in RICH["data"]])
        other["data"][0] = [1, 2, 4]
        self.bridge.replies["parseTicksFrame"] = {"value": other, "error": None}
        with self.assertRaises(self.mod.PanicException):
            self.parser.parse_ticks(["X"])

    def test_error_blob_raises_the_native_class(self):
        err = b"GPE1" + json.dumps({"error": "boom", "errorKind": "memory"}).encode()
        self.bridge.binary["parseTicksFrame"] = err
        with self.assertRaises(MemoryError):
            self.parser.parse_ticks(["X"])

    def test_corrupt_blobs_stop_the_run(self):
        import numpy as np

        good = encode_gpf1(RICH)
        bad = [
            good[:-9],                       # truncated
            b"GPX1" + good[4:],              # magic
            good[:4] + struct.pack("<I", 2) + good[8:],  # version
            good + b"\0" * 8,                # trailing bytes
        ]
        # str column whose offsets go backwards
        sb = bytearray(encode_gpf1({"columns": ["s"], "kinds": ["str"], "data": [["ab", "c"]], "emptyList": False}))
        at = sb.find(b"s\x06") + 12  # after name, kind, has_missing, subkind_len, length, pad
        struct.pack_into("<I", sb, at + 4, 9)
        bad.append(bytes(sb))
        for i, blob in enumerate(bad):
            with self.assertRaises(self.mod.PanicException, msg=str(i)):
                self.mod._frame_bin(np.frombuffer(blob, dtype=np.uint8).copy(), order="sorted")
        bool_bad = encode_gpf1({"columns": ["b"], "kinds": ["bool"], "data": [[True]], "emptyList": False})
        bool_bad = bool_bad[:-8] + b"\x05" + bool_bad[-7:]
        with self.assertRaises(self.mod.PanicException):
            self.mod._frame_bin(np.frombuffer(bool_bad, dtype=np.uint8).copy(), order="sorted")

    def test_event_batch_one_pass_per_props_group(self):
        official = types.ModuleType("parser")
        official._POSITION_EVENTS = {"player_death"}
        official._EVENT_POSITION_PROPS = ("X", "Y", "Z")
        sys.modules["parser"] = official
        try:
            ev = {"columns": ["tick"], "kinds": ["i32"], "data": [[5, 6]], "emptyList": False}
            self.bridge.replies["listGameEventsNormal"] = {"value": ["round_end", "bomb_planted", "player_death",
                                                                    "item_purchase", "item_sold"], "error": None}
            self.bridge.binary["parseEventFrames"] = lambda args: encode_bundle(
                [(n, 0, encode_gpf1(ev)) for n in args["event_names"]])
            self.bridge.binary["parseEventFrame"] = encode_gpf1(ev)
            self.parser.list_game_events()
            self.parser.parse_event("bomb_planted")
            self.parser.parse_event("round_end")
            self.parser.parse_event("player_death", player=["X", "Y", "Z"])
            self.parser.parse_event("item_purchase")
            self.parser.parse_event("round_end", other=["game_phase"])  # other props: own call
            batches = [a for m, a in self.bridge.binary_calls if m == "parseEventFrames"]
            self.assertEqual([b["event_names"] for b in batches], [["bomb_planted", "round_end"]])
            singles = [a["event_name"] for m, a in self.bridge.binary_calls if m == "parseEventFrame"]
            # player_death is alone in its props group (no batch of one); item_purchase never batched.
            self.assertEqual(singles, ["player_death", "item_purchase", "round_end"])
            # A frame is handed out once; a second request is an individual call.
            self.parser.parse_event("bomb_planted")
            self.assertEqual(self.bridge.binary_calls[-1][1]["event_name"], "bomb_planted")
        finally:
            sys.modules.pop("parser", None)

    def test_batch_is_dropped_by_any_other_call(self):
        official = types.ModuleType("parser")
        official._POSITION_EVENTS = set()
        official._EVENT_POSITION_PROPS = ("X",)
        sys.modules["parser"] = official
        try:
            ev = {"columns": ["tick"], "kinds": ["i32"], "data": [[1]], "emptyList": False}
            self.bridge.replies["listGameEventsNormal"] = {"value": ["a_event", "b_event"], "error": None}
            self.bridge.binary["parseEventFrames"] = lambda args: encode_bundle(
                [(n, 0, encode_gpf1(ev)) for n in args["event_names"]])
            self.bridge.binary["parseEventFrame"] = encode_gpf1(ev)
            self.bridge.replies["parseHeader"] = {"value": {}, "error": None}
            self.parser.list_game_events()
            self.parser.parse_event("a_event")
            self.assertEqual(len(self.mod._BATCH.frames), 1)
            self.parser.parse_header()
            self.assertEqual(self.mod._BATCH.frames, {})
        finally:
            sys.modules.pop("parser", None)


class HardeningReviewTest(BinaryTransportTest):
    """Fixes from the independent review (io failures, batch fallback, -0.0 audit)."""

    def test_host_read_failure_is_a_base_exception(self):
        err = b"GPE1" + json.dumps({"error": "read", "errorKind": "io"}).encode()
        self.bridge.binary["parseTicksFrame"] = err
        with self.assertRaises(self.mod.HostReadFailure):
            self.parser.parse_ticks(["X"])
        self.assertFalse(issubclass(self.mod.HostReadFailure, Exception))

    def test_failed_batch_falls_back_to_individual_calls(self):
        official = types.ModuleType("parser")
        official._POSITION_EVENTS = set()
        official._EVENT_POSITION_PROPS = ("X",)
        sys.modules["parser"] = official
        try:
            ev = {"columns": ["tick"], "kinds": ["i32"], "data": [[1]], "emptyList": False}
            self.bridge.replies["listGameEventsNormal"] = {"value": ["a_event", "b_event"], "error": None}
            self.bridge.binary["parseEventFrames"] = b"GPE1" + json.dumps(
                {"error": "oom", "errorKind": "memory"}).encode()
            self.bridge.binary["parseEventFrame"] = encode_gpf1(ev)
            self.parser.list_game_events()
            self.parser.parse_event("a_event")
            self.parser.parse_event("b_event")
            singles = [a["event_name"] for m, a in self.bridge.binary_calls if m == "parseEventFrame"]
            self.assertEqual(singles, ["a_event", "b_event"])
            # ...but a cancelled batch still ends the run.
            self.mod._BATCH.done_groups = set()
            self.bridge.binary["parseEventFrames"] = b"GPE1" + json.dumps(
                {"error": "c", "errorKind": "cancelled"}).encode()
            with self.assertRaises(KeyboardInterrupt):
                self.parser.parse_event("a_event")
        finally:
            sys.modules.pop("parser", None)

    def test_audit_detects_signed_zero(self):
        import numpy as np
        import pandas as pd

        a = pd.DataFrame({"x": np.array([-0.0, 1.0], dtype="float32")})
        b = pd.DataFrame({"x": np.array([0.0, 1.0], dtype="float32")})
        self.assertFalse(self.mod._same_frame(a, b))
        self.assertTrue(self.mod._same_frame(a, a.copy()))

    def test_audit_compares_a_batched_frame_with_its_own_call(self):
        official = types.ModuleType("parser")
        official._POSITION_EVENTS = set()
        official._EVENT_POSITION_PROPS = ("X",)
        sys.modules["parser"] = official
        try:
            self.mod.TRANSPORT = "audit"
            ev = {"columns": ["tick"], "kinds": ["i32"], "data": [[1]], "emptyList": False}
            other = {"columns": ["tick"], "kinds": ["i32"], "data": [[2]], "emptyList": False}
            self.bridge.replies["listGameEventsNormal"] = {"value": ["a_event", "b_event"], "error": None}
            self.bridge.binary["parseEventFrames"] = lambda args: encode_bundle(
                [(n, 0, encode_gpf1(ev)) for n in args["event_names"]])
            self.bridge.binary["parseEventFrame"] = encode_gpf1(other)
            self.bridge.replies["parseEventFrame"] = {"value": other, "error": None}
            self.parser.list_game_events()
            with self.assertRaises(self.mod.PanicException):
                self.parser.parse_event("a_event")
        finally:
            sys.modules.pop("parser", None)
