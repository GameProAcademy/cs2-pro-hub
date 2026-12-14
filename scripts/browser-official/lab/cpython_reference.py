#!/usr/bin/env python3
"""Laboratory: the SAME browser runner (cs2pro_browser_runner.run) under CPython with the
NATIVE demoparser2 0.42.2 wheel — the reference for P6. Same identity, same official modules.

usage: cpython_reference.py <demo.dem> <out.json> <identity.json>
Runs on the owner's machine only; the demo and the output stay local.
"""
import json
import pathlib
import sys

REPO = pathlib.Path(__file__).resolve().parents[3]
sys.path[:0] = [str(REPO / "services/cs2-demo-parser")]
# Load the runner by path: its directory also holds the browser `demoparser2` shim, which
# must NOT shadow the native wheel here.
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location(
    "cs2pro_browser_runner", REPO / "src/lib/browser-official/python/cs2pro_browser_runner.py")
cs2pro_browser_runner = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cs2pro_browser_runner)
# Optional (MIRROR_MODULE_PATH=1): expose the NATIVE wheel at the module path the browser
# shim has (/cs2pro/shim/demoparser2), so the environment-specific `module_path` of the
# installed runtime surface — and every digest that covers it — is the same on both sides.
# The code that runs is still the native wheel (its compiled extension is copied as is).
import os  # noqa: E402
import shutil  # noqa: E402

if os.environ.get("MIRROR_MODULE_PATH") == "1":
    import importlib.util as _u

    native = pathlib.Path(_u.find_spec("demoparser2").origin).parent
    target = pathlib.Path("/cs2pro/shim/demoparser2")
    shutil.rmtree(target, ignore_errors=True)
    shutil.copytree(native, target)
    sys.path.insert(0, "/cs2pro/shim")
import demoparser2  # noqa: E402

assert any(p.suffix in (".so", ".pyd") for p in pathlib.Path(demoparser2.__file__).parent.iterdir()), \
    "the native demoparser2 wheel (compiled extension) must be used"

demo, out, identity_path = sys.argv[1:4]
identity = pathlib.Path(identity_path).read_text()
import hashlib  # noqa: E402

_h = hashlib.sha256()
with open(demo, "rb") as _f:
    for _block in iter(lambda: _f.read(8 << 20), b""):
        _h.update(_block)
sha = _h.hexdigest()
digests_only = os.environ.get("DIGESTS_ONLY") == "1"
# LAB_ACCEL=<parts>|all (Lab 4.0, laboratory only): isolated accelerated copies installed in memory.
if os.environ.get("LAB_ACCEL"):
    sys.path.insert(0, str(REPO / "lab/parser-lab/accel"))
    import cs2pro_lab_accel  # noqa: E402

    _parts = os.environ["LAB_ACCEL"]
    print("LAB_ACCEL", cs2pro_lab_accel.install() if _parts == "all"
          else cs2pro_lab_accel.install(_parts.split(",")), file=sys.stderr)
_t0 = __import__("time").perf_counter()
text = cs2pro_browser_runner.run(demo, sha, pathlib.Path(demo).stat().st_size, identity, 1, True, None, digests_only)
pathlib.Path(out).write_text(text)
print("WALL_S", round(__import__("time").perf_counter() - _t0, 2), file=sys.stderr)
# Environment of the reference (versions only), next to the output.
import importlib.metadata as _md  # noqa: E402
import platform  # noqa: E402

_env = {"python": platform.python_version(), "implementation": platform.python_implementation()}
for _name in ("demoparser2", "pandas", "numpy", "polars", "pyarrow", "httpx"):
    try:
        _env[_name] = _md.version(_name)
    except _md.PackageNotFoundError:
        _env[_name] = None
try:  # peak resident set of this reference process (Linux: KiB), for the memory comparison
    import resource  # noqa: E402

    _rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss  # KiB on Linux, bytes on macOS
    _env["maxrss_bytes"] = _rss if sys.platform == "darwin" else _rss * 1024
except (ImportError, AttributeError):
    _env["maxrss_bytes"] = None
pathlib.Path(out + ".env.json").write_text(json.dumps(_env, sort_keys=True))
print(json.dumps({"ok": json.loads(text)["ok"]}))
