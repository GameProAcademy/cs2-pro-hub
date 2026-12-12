#!/usr/bin/env node
// P2 laboratory driver: one run of the lab page in a fresh headless Chrome profile,
// sampling Linux /proc RSS of every Chrome process of that profile every 100 ms.
// Usage: node driver.mjs <demo.dem> <label> <baseUrl> <mode: parse|steps> [cancelAfterMs]
// Env: CHROME (default /usr/bin/google-chrome), PLAYWRIGHT_CORE (module path),
//      OUT_DIR (default /tmp/p2/results).
// Measurement only. The demo never leaves the machine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const [, , demo, label, base, mode = "parse", cancelAfterMs] = process.argv;
if (!demo || !label || !base) {
  console.error("usage: driver.mjs DEMO LABEL BASE_URL [parse|steps] [cancelAfterMs]");
  process.exit(2);
}
const outDir = process.env.OUT_DIR ?? "/tmp/p2/results";
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "p2-chrome-"));
const HZ = 100;

function scan() {
  const out = [];
  for (const pid of fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      const cmd = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (!cmd.includes(profile)) continue;
      const status = fs.readFileSync(`/proc/${pid}/status`, "utf8");
      const rss = Number(/VmRSS:\s+(\d+)/.exec(status)?.[1] ?? 0) * 1024;
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
      const cpu = (Number(stat[11]) + Number(stat[12])) / HZ;
      const type = /--type=([a-z-]+)/.exec(cmd)?.[1] ?? "browser";
      out.push({ pid: Number(pid), type, rss, cpu });
    } catch {
      /* process exited between readdir and read */
    }
  }
  return out;
}

const samples = [];
const sample = () => {
  const procs = scan();
  samples.push({
    t: Date.now(),
    total: procs.reduce((a, p) => a + p.rss, 0),
    renderer: Math.max(0, ...procs.filter((p) => p.type === "renderer").map((p) => p.rss)),
    gpu: procs.filter((p) => p.type === "gpu-process").reduce((a, p) => a + p.rss, 0),
    browser: procs.filter((p) => p.type === "browser").reduce((a, p) => a + p.rss, 0),
    utility: procs.filter((p) => p.type === "utility").reduce((a, p) => a + p.rss, 0),
    cpu: procs.reduce((a, p) => a + p.cpu, 0),
    n: procs.length,
  });
};
const timer = setInterval(sample, 100);
const context = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--no-first-run",
  ],
});
const version = context.browser()?.version() ?? null;
const page = await context.newPage();
let crashed = false;
page.on("crash", () => (crashed = true));
await page.goto(`${base}/index.html`);
await page.waitForFunction(() => typeof window.runParse === "function");
await page.setInputFiles("#f", demo);
await new Promise((r) => setTimeout(r, 1500));
sample();
const baseline = samples.at(-1);
const startedAt = Date.now();
let outcome;
try {
  if (mode === "twotabs") {
    // P2 admission across tabs: the same origin, two pages, both start a parse.
    const page2 = await context.newPage();
    await page2.goto(`${base}/index.html`);
    await page2.waitForFunction(() => typeof window.runParse === "function");
    await page2.setInputFiles("#f", demo);
    const one = page.evaluate(() => window.runParse({}));
    await new Promise((r) => setTimeout(r, 300));
    const two = page2.evaluate(() => window.runParse({}));
    const [a, b] = await Promise.all([one, two]);
    outcome = { ...a, otherTab: { outcome: b.outcome, code: b.code, wallMs: b.wallMs } };
    await page2.close();
  } else if (mode === "twoservices") {
    outcome = await page.evaluate(() => window.runTwoServices());
  } else {
    outcome = await page.evaluate(
      ([m, c]) =>
        (m === "steps" ? window.runSteps : window.runParse)(c ? { cancelAfterMs: c } : {}),
      [mode, cancelAfterMs ? Number(cancelAfterMs) : null],
    );
  }
} catch (error) {
  outcome = {
    outcome: crashed ? "PAGE_CRASH" : "EVALUATE_FAILED",
    message: String(error).slice(0, 200),
  };
}
const endedAt = Date.now();
const workersAtEnd = page.workers().length;
await new Promise((r) => setTimeout(r, 5000));
sample();
const settled = samples.at(-1);
const workersAfterSettle = page.workers().length;
clearInterval(timer);
await context.close();
fs.rmSync(profile, { recursive: true, force: true });

const run = samples.filter((s) => s.t >= startedAt && s.t <= endedAt);
const peak = (key, list = run) => Math.max(0, ...list.map((s) => s[key]));
function windowStats(from, to) {
  const list = samples.filter((s) => s.t >= from && s.t <= to);
  return list.length
    ? { samples: list.length, rendererPeak: peak("renderer", list), totalPeak: peak("total", list) }
    : null;
}
if (Array.isArray(outcome?.steps))
  for (const step of outcome.steps) {
    const p = step.phases;
    step.window = windowStats(step.requestedAt, step.resolvedAt);
    if (p) {
      step.windowInstantiate = windowStats(p.startedAt, p.instantiatedAt);
      step.windowPreload = windowStats(p.instantiatedAt, p.preloadedAt);
      step.windowCall = windowStats(p.preloadedAt, p.callEndedAt);
      step.windowSummary = windowStats(p.callEndedAt, p.summarizedAt);
      step.windowTransfer = windowStats(p.summarizedAt, step.resolvedAt);
    }
  }
const report = {
  label,
  mode,
  demo: path.basename(demo),
  demoBytes: fs.statSync(demo).size,
  chrome: version,
  host: { cpus: os.cpus().length, memBytes: os.totalmem(), kernel: os.release() },
  outcome,
  crashed,
  baseline,
  peakRenderer: peak("renderer"),
  peakTotal: peak("total"),
  settled,
  workersAtEnd,
  workersAfterSettle,
  startedAt,
  endedAt,
  samples,
};
fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(report));
console.log(
  JSON.stringify({
    label,
    outcome: outcome?.outcome,
    code: outcome?.code,
    wallMs: Math.round(outcome?.wallMs ?? 0),
    peakRendererMiB: Math.round(report.peakRenderer / 2 ** 20),
    peakTotalMiB: Math.round(report.peakTotal / 2 ** 20),
    settledTotalMiB: Math.round(settled.total / 2 ** 20),
    workersAfterSettle,
    stepWorkers: outcome?.stepWorkers ?? outcome?.performance?.stepWorkers,
  }),
);
