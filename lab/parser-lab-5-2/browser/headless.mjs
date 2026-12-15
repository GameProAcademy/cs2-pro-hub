#!/usr/bin/env node
// Lab 5.2 — runs the browser test page in headless Chrome (CONTAINER, NOT a physical test).
// usage: PLAYWRIGHT_CORE=… node headless.mjs <webDir> <out.json> <demo.dem> [transport] [engine]  (REQUIRE_EQUIVALENT=1: exit 1 unless EQUIVALENT)
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const pw = await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const chromium = pw.chromium ?? pw.default?.chromium;
const [, , webDir, outFile, demo, transport = "binary", engine = "cs2parser"] = process.argv;
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".zip": "application/zip", ".whl": "application/zip" };
const server = http.createServer((req, res) => {
  const p = (req.url ?? "/").split("?")[0];
  const f = path.join(webDir, p === "/" ? "index.html" : p);
  if (!f.startsWith(webDir) || !fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" }).end(fs.readFileSync(f));
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lab52-web-"));
const ctx = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--enable-precise-memory-info"] });
const page = await ctx.newPage();
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
// the change handler is attached at the end of the page's async start (window.lab is set right after)
await page.waitForFunction(() => !!window.lab?.store, null, { timeout: 120000 });
await page.setInputFiles("#file", demo);
await page.waitForFunction(() => window.lab?.log?.some((l) => l.includes("referência")), null, { timeout: 120000 });
await page.selectOption("#transport", transport);
await page.selectOption("#engine", engine);
await page.click("#go");
let status = null;
for (;;) {
  await new Promise((r) => setTimeout(r, 1000));
  if (Date.now() - t0 > 900000) break;
  const txt = await page.textContent("#status");
  try { status = JSON.parse(txt); } catch { continue; }
  if (["done", "failed", "cancelled"].includes(status.state) && (status.state !== "done" || status.equivalence)) break;
  if (Date.now() - t0 > 900000) break;
}
const result = { environment: "headless Chrome in a Linux container (NOT physical)", chrome: ctx.browser()?.version() ?? null, demo: path.basename(demo), transport, engine, wallMsFromClick: status?.wallMs, status, log: await page.evaluate(() => window.lab.log) };
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
if (process.env.REQUIRE_EQUIVALENT && status?.equivalence?.verdict !== "EQUIVALENT") process.exitCode = 1;
console.log(JSON.stringify({ engine, state: status?.state, equivalence: status?.equivalence, timingsMs: status?.timingsMs, wallMs: status?.wallMs, error: status?.error }, null, 1));
await ctx.close();
server.close();
