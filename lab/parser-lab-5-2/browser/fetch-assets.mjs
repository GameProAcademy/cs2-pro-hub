#!/usr/bin/env node
// Lab 5.2 — downloads the pinned Pyodide 314.0.8 runtime and wheels (jsDelivr) and checks each file
// against the product pins (src/lib/browser-official/browserOfficial.constants.ts). Fails closed.
// usage: node fetch-assets.mjs <pyodideDir> <wheelsDir>
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const constants = fs.readFileSync(path.join(here, "../../../src/lib/browser-official/browserOfficial.constants.ts"), "utf8");
const pins = [...constants.matchAll(/file: "([^"]+)",\s*sha256: "([0-9a-f]{64})",\s*bytes: ([0-9_]+)/g)].map((m) => ({ file: m[1], sha256: m[2], bytes: Number(m[3].replaceAll("_", "")) }));
const [, , pyDir, whlDir] = process.argv;
fs.mkdirSync(pyDir, { recursive: true });
fs.mkdirSync(whlDir, { recursive: true });
for (const p of pins) {
  const wheel = p.file.endsWith(".whl");
  const url = wheel ? `https://cdn.jsdelivr.net/pyodide/v314.0.8/full/${p.file}` : `https://cdn.jsdelivr.net/npm/pyodide@314.0.8/${p.file}`;
  const b = Buffer.from(await (await fetch(url)).arrayBuffer());
  const h = createHash("sha256").update(b).digest("hex");
  if (h !== p.sha256 || b.length !== p.bytes) throw new Error(`${p.file}: ${h} (${b.length} bytes) != pin ${p.sha256} (${p.bytes})`);
  fs.writeFileSync(path.join(wheel ? whlDir : pyDir, p.file), b);
}
console.log(JSON.stringify({ verified: pins.length }));
