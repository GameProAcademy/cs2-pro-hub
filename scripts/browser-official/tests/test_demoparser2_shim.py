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
