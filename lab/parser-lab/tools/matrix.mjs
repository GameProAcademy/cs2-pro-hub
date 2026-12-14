#!/usr/bin/env node
// CS2 PRO PARSER LAB 3.0 — environment-matrix driver (CI runners and local machines).
// Drives the REAL lab page in one browser, runs engine B (or A+B) on one demo a number of
// times (the first run is a warm-up and is flagged as such), and writes one JSON with, per run:
// timings, stages, the engine-B memory split, the verdict and the engine-independent
// fingerprints of each engine's result (digests only: no value of the demo leaves the run).
//
// usage: node matrix.mjs <baseUrl> <demo.dem> <B|AB> <rounds>
// env:  LAB_TOKEN (required) · PLAYWRIGHT_CORE (module path) · BROWSER=chromium|firefox|webkit
//       CHANNEL=chrome|msedge (chromium only) · EXECUTABLE (optional) · LABEL · OUT
//       PROFILE_JSON (free description of the simulated/real limits, recorded verbatim)
// On Linux the resident memory of every process of THIS browser profile is sampled from /proc
// (renderer and total); elsewhere it is reported as unavailable (never estimated).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const pwPath = process.env.PLAYWRIGHT_CORE;
// absolute paths must be file:// URLs for import() on Windows
const pw = await import(pwPath ? pathToFileURL(pwPath).href : "playwright-core");
const [, , base, demo, engines = "B", roundsArg = "3"] = process.argv;
const token = process.env.LAB_TOKEN;
if (!base || !demo || !token) {
  console.error("usage: LAB_TOKEN=… matrix.mjs BASE DEMO [B|AB] [rounds]");
  process.exit(2);
}
const rounds = Math.max(1, Number(roundsArg) || 3);
const kind = process.env.BROWSER ?? "chromium";
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lab-matrix-"));
const linux = process.platform === "linux";

const peak = { renderer: 0, total: 0 };
let sampler = null;
const resetPeak = () => {
  peak.renderer = 0;
  peak.total = 0;
};
if (linux)
  sampler = setInterval(() => {
    // the browser process carries the profile directory on its command line; its renderers,
    // GPU and utility processes do not (recent Chromium), so the whole process TREE is summed
    const procs = new Map();
    for (const pid of fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
      try {
        const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
        const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
        procs.set(Number(pid), { ppid, cmd: fs.readFileSync(`/proc/${pid}/cmdline`, "utf8") });
      } catch {
        /* exited */
      }
    }
    const tree = new Set([...procs].filter(([, p]) => p.cmd.includes(profile)).map(([pid]) => pid));
    for (let grew = true; grew;) {
      grew = false;
      for (const [pid, p] of procs)
        if (!tree.has(pid) && tree.has(p.ppid)) {
          tree.add(pid);
          grew = true;
        }
    }
    let total = 0;
    let renderer = 0;
    for (const pid of tree) {
      try {
        const rss =
          Number(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, "utf8"))?.[1] ?? 0) *
          1024;
        total += rss;
        if (/--type=renderer|-contentproc|WebContent/.test(procs.get(pid).cmd))
          renderer = Math.max(renderer, rss);
      } catch {
        /* exited */
      }
    }
    peak.total = Math.max(peak.total, total);
    peak.renderer = Math.max(peak.renderer, renderer);
  }, 200);

const launch = {
  headless: true,
  ...(process.env.CHANNEL ? { channel: process.env.CHANNEL } : {}),
  ...(process.env.EXECUTABLE ? { executablePath: process.env.EXECUTABLE } : {}),
  ...(kind === "chromium" ? { args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
};
const context = await pw[kind].launchPersistentContext(profile, launch);
const page = context.pages()[0] ?? (await context.newPage());
const browserVersion = context.browser()?.version() ?? null;
await page.goto(base);
await page.fill("#token", token);
await page.click("#save-token");
await page.waitForSelector("#app:not([hidden])", { timeout: 60_000 });
const api = (p) =>
  page.evaluate(
    async ([p, t]) => (await fetch(p, { headers: { "X-Lab-Token": t } })).json(),
    [p, token],
  );
const ua = await page.evaluate(() => ({
  userAgent: navigator.userAgent,
  cores: navigator.hardwareConcurrency,
  deviceMemory: navigator.deviceMemory ?? null,
}));

const runs = [];
for (let i = 0; i < rounds; i++) {
  await page.click("nav button[data-tab=upload]");
  await page.setInputFiles("#demo", demo);
  await page.check(`input[name=engine][value=${engines}]`);
  await page.fill("#repeat", "1");
  // Lab 4.0: LAB4="lab-accel,lab-prefetch" ticks those options; LAB4_PROFILE picks a profile.
  for (const id of (process.env.LAB4 ?? "").split(",").filter(Boolean)) await page.check(`#${id}`);
  if (process.env.LAB4_PROFILE) await page.selectOption("#lab-profile", process.env.LAB4_PROFILE);
  resetPeak();
  const started = Date.now();
  await page.click("#start");
  // wait for THIS round's run: the previous round's link stays on the page until the new run renders
  const previous = runs.at(-1)?.runId ?? null;
  await page.waitForFunction(
    (prev) => {
      const link = document.querySelector("#progress a[data-run]");
      return (
        (link && link.getAttribute("data-run") !== prev) ||
        document.querySelector("#progress .error") !== null
      );
    },
    previous,
    { timeout: 900_000, polling: 500 },
  );
  const runId = await page.getAttribute("#progress a[data-run]", "data-run").catch(() => null);
  if (!runId) {
    runs.push({ round: i, warmup: i === 0, error: await page.textContent("#progress") });
    continue;
  }
  let detail;
  for (;;) {
    detail = await api(`/api/runs/${runId}`);
    if (["done", "error", "cancelled"].includes(detail.run.state)) break;
    await page.waitForTimeout(2000);
  }
  // the page polls until no engine is active; give it a moment, then read the fingerprints
  let pageSettled = true;
  try {
    await page.waitForFunction(() => document.getElementById("cancel").disabled, null, {
      timeout: 120_000,
    });
  } catch {
    // the server already has the final state; a page that does not settle is recorded, and the
    // next round starts from a reloaded page (never a false success)
    pageSettled = false;
    await page.reload();
    await page.waitForSelector("#app:not([hidden])", { timeout: 60_000 });
  }
  const fp = {};
  for (const e of engines.split(""))
    fp[e] = (await api(`/api/runs/${runId}/fingerprint/${e}`)).fingerprint ?? null;
  const er = detail.run.engineRuns;
  runs.push({
    round: i,
    warmup: i === 0,
    runId,
    wallMs: Date.now() - started,
    state: detail.run.state,
    verdict: detail.report?.verdict ?? null,
    engineRuns: Object.fromEntries(
      Object.entries(er).map(([k, v]) => [
        k,
        {
          state: v.state,
          wall_ms: v.wall_ms,
          peak_memory_bytes: v.peak_memory_bytes,
          cpu_seconds: v.cpu_seconds,
          error_type: v.error_type,
          timings: v.meta?.timings ?? null,
          stages: v.meta?.stages ?? null,
          memory: v.meta?.memory ?? null,
          identity: v.identity ?? null,
        },
      ]),
    ),
    fingerprints: fp,
    pageSettled,
    browserProcesses: linux
      ? { peakRendererBytes: peak.renderer, peakTotalBytes: peak.total, source: "/proc VmRSS" }
      : { source: "unavailable on this OS (not estimated)" },
  });
  console.log(JSON.stringify({ round: i, state: detail.run.state, wallMs: runs.at(-1).wallMs }));
}
if (sampler) clearInterval(sampler);
await context.close();
fs.rmSync(profile, { recursive: true, force: true });
const out = {
  schema: "cs2pro.parser-lab-matrix/1",
  label: process.env.LABEL ?? `${kind}${process.env.CHANNEL ? "-" + process.env.CHANNEL : ""}`,
  browser: { kind, channel: process.env.CHANNEL ?? null, version: browserVersion, ...ua },
  host: {
    platform: `${process.platform} ${os.release()}`,
    arch: process.arch,
    cpus: os.cpus().length,
    cpuModel: os.cpus()[0]?.model ?? null,
    memGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
    ci:
      process.env.GITHUB_ACTIONS === "true" ? (process.env.RUNNER_NAME ?? "github-actions") : null,
  },
  profile: process.env.PROFILE_JSON ? JSON.parse(process.env.PROFILE_JSON) : null,
  engines,
  rounds,
  lab4: { options: process.env.LAB4 ?? "", profile: process.env.LAB4_PROFILE ?? null },
  runs,
};
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
// one line in the job log too (digests, timings and memory only), so the matrix can be read
// without downloading artifacts
console.log(`MATRIX_JSON ${JSON.stringify(out)}`);
console.log(
  JSON.stringify({ label: out.label, done: runs.filter((r) => r.state === "done").length }),
);
