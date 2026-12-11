#!/usr/bin/env node
// P1.1-F12 laboratory check (manual, not run in CI: it needs real .dem files that
// are never committed). Compares the committed browser WASM `listUpdatedFields`
// with Python demoparser2 0.42.2 `list_updated_fields` on the same demo.
//
// Usage:
//   python -I scripts/client-parser/lab/f12_python_reference.py DEMO.dem py.json
//   node scripts/client-parser/lab/f12_equivalence.mjs DEMO.dem py.json
// Exit code 0 only when both sets are equal and non-empty.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(here, "../../../public/client-parser/demoparser2/0.42.2");
const [, , demo, pyJson] = process.argv;
if (!demo || !pyJson) {
  console.error("usage: f12_equivalence.mjs DEMO.dem python_reference.json");
  process.exit(2);
}
const glue = fs.readFileSync(path.join(pkg, "demoparser2.js"), "utf8");
const module = new WebAssembly.Module(fs.readFileSync(path.join(pkg, "demoparser2_bg.wasm")));
const ctx = vm.createContext({
  crypto: globalThis.crypto,
  TextDecoder,
  TextEncoder,
  WebAssembly,
  console,
  Object,
  Array,
  Uint8Array,
  Error,
  Map,
});
ctx.globalThis = ctx;
ctx.self = ctx;
vm.runInContext(`${glue}\n;globalThis.__wb = wasm_bindgen;`, ctx);
ctx.__wb.initSync({ module });
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const wasm = [...ctx.__wb.listUpdatedFields(new Uint8Array(fs.readFileSync(demo)))].sort(
  byCodeUnit,
);
const python = JSON.parse(fs.readFileSync(pyJson, "utf8")).sort(byCodeUnit);
const ws = new Set(wasm);
const ps = new Set(python);
const equal = wasm.length > 0 && JSON.stringify(wasm) === JSON.stringify(python);
console.log(
  JSON.stringify({
    demo: path.basename(demo),
    wasm: wasm.length,
    python: python.length,
    equal,
    onlyWasm: wasm.filter((x) => !ps.has(x)).slice(0, 5),
    onlyPython: python.filter((x) => !ws.has(x)).slice(0, 5),
  }),
);
process.exit(equal ? 0 : 1);
