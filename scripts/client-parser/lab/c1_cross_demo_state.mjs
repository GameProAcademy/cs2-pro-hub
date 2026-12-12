#!/usr/bin/env node
// P2-C1 laboratory check (manual, not CI: needs real .dem files that are never committed).
// Runs listUpdatedFields on several demos, one after another, in ONE instance of the
// committed WASM (the case where a leaked memo could contaminate a later demo), then
// compares each result with its Python demoparser2 0.42.2 reference
// (f12_python_reference.py). Exit 0 only if every demo is equal and non-empty.
// Usage: node c1_cross_demo_state.mjs DEMO1.dem PY1.json DEMO2.dem PY2.json [...]
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = path.resolve(here, "../../../public/client-parser/demoparser2/0.42.2");
const pairs = process.argv.slice(2);
if (pairs.length < 4 || pairs.length % 2) {
  console.error("usage: c1_cross_demo_state.mjs DEMO1 PY1.json DEMO2 PY2.json [...]");
  process.exit(2);
}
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
vm.runInContext(
  `${fs.readFileSync(path.join(pkg, "demoparser2.js"), "utf8")}\n;globalThis.__wb = wasm_bindgen;`,
  ctx,
);
ctx.__wb.initSync({
  module: new WebAssembly.Module(fs.readFileSync(path.join(pkg, "demoparser2_bg.wasm"))),
});
const byCodeUnit = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
let ok = true;
for (let i = 0; i < pairs.length; i += 2) {
  const demo = pairs[i];
  const wasm = [...ctx.__wb.listUpdatedFields(new Uint8Array(fs.readFileSync(demo)))].sort(
    byCodeUnit,
  );
  const python = JSON.parse(fs.readFileSync(pairs[i + 1], "utf8")).sort(byCodeUnit);
  const equal = wasm.length > 0 && JSON.stringify(wasm) === JSON.stringify(python);
  ok &&= equal;
  console.log(
    JSON.stringify({
      order: i / 2 + 1,
      demo: path.basename(demo),
      wasm: wasm.length,
      python: python.length,
      equal,
    }),
  );
}
process.exit(ok ? 0 : 1);
