// Lab 4.0: the equivalence property tests (test_accel_equivalence.py) under Pyodide — the same
// runtime as the browser (CPython 3.14 / pandas 3.0.2 without pyarrow).
// usage: PYODIDE_DIR=<pyodide 314.0.8 dist> WHEELS_DIR=<pinned wheels> node pyodide_property_test.mjs [iterations]
import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const { PYODIDE_DIR, WHEELS_DIR } = process.env;
if (!PYODIDE_DIR || !WHEELS_DIR) throw new Error("set PYODIDE_DIR and WHEELS_DIR");
const { loadPyodide } = await import(pathToFileURL(path.join(PYODIDE_DIR, "pyodide.mjs")).href);
const py = await loadPyodide({ indexURL: PYODIDE_DIR + "/" });
await py.loadPackage(
  readdirSync(WHEELS_DIR)
    .filter((f) => f.endsWith(".whl"))
    .map((f) => path.join(WHEELS_DIR, f)),
  { checkIntegrity: false, messageCallback: () => {} },
);
py.FS.mkdirTree("/repo");
py.FS.mount(py.FS.filesystems.NODEFS, { root: repo }, "/repo");
py.runPython(
  "import sys, types\n" +
    "sys.path[:0] = ['/repo/services/cs2-demo-parser', '/repo/lab/parser-lab/accel']\n" +
    "for _m in ('httpx', 'resource'): sys.modules.setdefault(_m, types.ModuleType(_m))",
);
const started = Date.now();
const out = py.runPython(
  `import json, test_accel_equivalence as T\njson.dumps(T.main(${Number(process.argv[2] ?? 400)}))`,
);
console.log(out, `${(Date.now() - started) / 1000} s`);
