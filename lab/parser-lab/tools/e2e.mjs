#!/usr/bin/env node
// CS2 PRO PARSER LAB — end-to-end acceptance driver (headless Chrome via playwright-core).
// usage: node e2e.mjs <baseUrl> <demo.dem> <engines: A|B|AB> [cancelAfterMs]
// Env: LAB_TOKEN (required), CHROME, PLAYWRIGHT_CORE, OUT (report path).
// Drives the real lab page: enters the token, selects the demo, picks the engines, starts,
// waits for the run to finish (or cancels it), then saves the run detail and the report.
// Chrome's resident memory (all processes of this profile) is sampled: it is the OPERATOR'S
// MACHINE, reported separately from the server.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const [, , base, demo, engines = "AB", cancelAfterMs] = process.argv;
const token = process.env.LAB_TOKEN;
if (!base || !demo || !token) {
  console.error("usage: LAB_TOKEN=… e2e.mjs BASE DEMO [A|B|AB] [cancelAfterMs]");
  process.exit(2);
}
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "parser-lab-e2e-"));
const peak = { renderer: 0, total: 0 };
const sampler = setInterval(() => {
  let total = 0;
  let renderer = 0;
  for (const pid of fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (!cmd.includes(profile)) continue;
      const rss =
        Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) *
        1024;
      total += rss;
      if (cmd.includes("--type=renderer")) renderer = Math.max(renderer, rss);
    } catch {}
  }
  peak.total = Math.max(peak.total, total);
  peak.renderer = Math.max(peak.renderer, renderer);
}, 200);
const browser = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = browser.pages()[0] ?? (await browser.newPage());
const started = Date.now();
await page.goto(base);
await page.fill("#token", token);
await page.click("#save-token");
await page.waitForSelector("#app:not([hidden])", { timeout: 30000 });
await page.click("nav button[data-tab=upload]");
await page.setInputFiles("#demo", demo);
await page.check(`input[name=engine][value=${engines}]`);
await page.click("#start");
await page.waitForSelector("#progress a[data-run]", { timeout: 600000 });
const runId = await page.getAttribute("#progress a[data-run]", "data-run");
if (cancelAfterMs) {
  await page.waitForTimeout(Number(cancelAfterMs));
  await page.click("#cancel");
}
const api = (p) =>
  page.evaluate(
    async ([p, t]) => (await fetch(p, { headers: { "X-Lab-Token": t } })).json(),
    [p, token],
  );
let detail;
for (;;) {
  detail = await api(`/api/runs/${runId}`);
  if (["done", "error", "cancelled"].includes(detail.run.state)) break;
  await page.waitForTimeout(2000);
}
clearInterval(sampler);
const out = {
  runId,
  engines,
  wallMs: Date.now() - started,
  state: detail.run.state,
  verdict: detail.report?.verdict ?? null,
  differences: detail.report?.differences ?? null,
  domains: detail.report?.domains ?? null,
  contractChain: detail.report?.contractChain?.status ?? null,
  engineRuns: Object.fromEntries(
    Object.entries(detail.run.engineRuns).map(([k, v]) => [
      k,
      {
        state: v.state,
        wall_ms: v.wall_ms,
        peak_memory_bytes: v.peak_memory_bytes,
        cpu_seconds: v.cpu_seconds,
        error_type: v.error_type,
        resource_scope: v.resource_scope,
      },
    ]),
  ),
  operatorChrome: {
    peakRendererBytes: peak.renderer,
    peakTotalBytes: peak.total,
    note: "máquina do operador (este driver), não o Railway",
  },
};
if (process.env.OUT)
  fs.writeFileSync(process.env.OUT, JSON.stringify({ ...out, report: detail.report }, null, 1));
console.log(JSON.stringify(out));
await browser.close();
