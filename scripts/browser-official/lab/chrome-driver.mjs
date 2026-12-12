#!/usr/bin/env node
// Laboratory driver: one run of the official-pipeline lab page in a fresh headless Chrome
// profile, sampling Linux /proc RSS of every Chrome process of that profile every 100 ms.
// usage: node chrome-driver.mjs <demo.dem> <label> <baseUrl> [parsed=0|1|digests] [cancelAfterMs]
// Env: CHROME (default /usr/bin/google-chrome), PLAYWRIGHT_CORE, OUT_DIR (default /tmp/bp/p7).
// The demo is handed to the page as a local File (setInputFiles); nothing leaves the machine.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const [, , demo, label, base, parsed = "0", cancelAfterMs] = process.argv;
if (!demo || !label || !base) {
  console.error("usage: chrome-driver.mjs DEMO LABEL BASE_URL [parsed] [cancelAfterMs]");
  process.exit(2);
}
const outDir = process.env.OUT_DIR ?? "/tmp/bp/p7";
fs.mkdirSync(outDir, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "official-chrome-"));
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
      out.push({
        pid: Number(pid),
        type: /--type=([a-z-]+)/.exec(cmd)?.[1] ?? "browser",
        rss,
        cpu,
      });
    } catch {
      /* exited */
    }
  }
  return out;
}
const browser = await chromium.launchPersistentContext(profile, {
  executablePath: process.env.CHROME ?? "/usr/bin/google-chrome",
  headless: true,
  args: [
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--js-flags=--expose-gc",
    `--remote-debugging-port=${process.env.CDP_PORT ?? 9333}`,
  ],
});
const page = browser.pages()[0] ?? (await browser.newPage());

// V8 heap of the page and of its Worker, from a second (raw) DevTools connection with flat
// sessions: Runtime.getHeapUsage per target. WASM linear memories and other ArrayBuffer
// backing stores are NOT part of usedSize (reported separately as backingStorageSize when
// the browser provides it). Methodology: docs/browser-parser/P1_MEMORY_PROFILE.md.
const jsHeap = { page: [], worker: [] };
let cdpClose = () => {};
try {
  const version = await (
    await fetch(`http://127.0.0.1:${process.env.CDP_PORT ?? 9333}/json/version`)
  ).json();
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let nextId = 1;
  const pending = new Map();
  const sessions = { page: null, worker: null };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve) => {
      const id = nextId++;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg.result ?? { error: msg.error });
      pending.delete(msg.id);
    } else if (
      msg.method === "Target.attachedToTarget" &&
      msg.params.targetInfo.type === "worker"
    ) {
      sessions.worker = msg.params.sessionId;
      send("Runtime.runIfWaitingForDebugger", {}, sessions.worker);
    }
  };
  const targets = await send("Target.getTargets");
  const pageTarget = targets.targetInfos.find((t) => t.type === "page");
  const attached = await send("Target.attachToTarget", {
    targetId: pageTarget.targetId,
    flatten: true,
  });
  sessions.page = attached.sessionId;
  await send(
    "Target.setAutoAttach",
    { autoAttach: true, waitForDebuggerOnStart: false, flatten: true },
    sessions.page,
  );
  const heapTimer = setInterval(async () => {
    const at = Date.now() - t0;
    for (const which of ["page", "worker"]) {
      if (!sessions[which]) continue;
      const usage = await send("Runtime.getHeapUsage", {}, sessions[which]);
      if (usage && typeof usage.usedSize === "number")
        jsHeap[which].push([at, usage.usedSize, usage.totalSize, usage.backingStorageSize ?? null]);
    }
  }, 250);
  cdpClose = () => {
    clearInterval(heapTimer);
    ws.close();
  };
} catch (error) {
  console.error("CDP heap sampling unavailable:", String(error));
}
const samples = [];
let peakTotal = 0,
  peakRenderer = 0;
const t0 = Date.now();
const timer = setInterval(() => {
  const procs = scan();
  const total = procs.reduce((s, p) => s + p.rss, 0);
  const renderer = procs.filter((p) => p.type === "renderer").reduce((s, p) => s + p.rss, 0);
  peakTotal = Math.max(peakTotal, total);
  peakRenderer = Math.max(peakRenderer, renderer);
  samples.push([Date.now() - t0, total, renderer]);
}, 100);
const consoleErrors = [];
page.on("pageerror", (e) => consoleErrors.push(String(e).slice(0, 300)));
await page.goto(
  `${base}/?parsed=${parsed === "0" ? 0 : 1}&digests=${parsed === "digests" ? 1 : 0}` +
    (process.env.LAB_QUERY ? `&${process.env.LAB_QUERY}` : ""),
);
const idle = scan().reduce((s, p) => s + p.rss, 0);
await page.setInputFiles("#demo", demo);
if (cancelAfterMs)
  setTimeout(
    () => page.evaluate(() => window.__labCancel?.()).catch(() => {}),
    Number(cancelAfterMs),
  );
await page.waitForFunction(
  () => window.__lab.status === "done" || window.__lab.status === "error",
  null,
  { timeout: 3 * 60 * 60 * 1000, polling: 1000 },
);
let wallMs = Date.now() - t0;
// REPROCESS=1: after the first run settles (typically a cancel), select the same file again
// in the same page and wait for a second, complete run (cancel -> reprocess).
let firstRun = null;
if (process.env.REPROCESS === "1") {
  firstRun = await page.evaluate(() => ({
    status: window.__lab.status,
    code: window.__lab.code ?? null,
  }));
  await page.evaluate(() => {
    const el = document.getElementById("demo");
    el.value = "";
  });
  await page.setInputFiles("#demo", demo);
  await page
    .waitForFunction(() => window.__lab.status === "running", null, { timeout: 60_000 })
    .catch(() => {});
  await page.waitForFunction(
    () => window.__lab.status === "done" || window.__lab.status === "error",
    null,
    { timeout: 3 * 60 * 60 * 1000, polling: 1000 },
  );
  wallMs = Date.now() - t0;
}
await new Promise((r) => setTimeout(r, 1500));
const afterProcs = scan();
// Release check: the Worker is terminated when the run settles (done, error or cancel);
// force a page GC and measure again 10 s later.
await page.evaluate(() => globalThis.gc?.()).catch(() => {});
await new Promise((r) => setTimeout(r, 10_000));
const settledProcs = scan();
clearInterval(timer);
const lab = await page.evaluate(() => ({
  status: window.__lab.status,
  code: window.__lab.code ?? null,
  stages: window.__lab.stages,
  summary: window.__lab.summary ?? null,
  jsonChars: (window.__lab.runnerJson ?? "").length,
}));
const workersAfter = afterProcs.length;
if (lab.status === "done" && parsed !== "0") {
  const size = 8 * 1024 * 1024;
  const fd = fs.openSync(path.join(outDir, `${label}.runner.json`), "w");
  for (let i = 0; i * size < lab.jsonChars; i++)
    fs.writeSync(fd, await page.evaluate(([i, s]) => window.__labChunk(i, s), [i, size]));
  fs.closeSync(fd);
}
const ua = await page.evaluate(() => navigator.userAgent);
cdpClose();
await browser.close();
fs.rmSync(profile, { recursive: true, force: true });
const report = {
  label,
  demoBytes: fs.statSync(demo).size,
  userAgent: ua,
  host: {
    cpus: os.cpus().length,
    memGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
    platform: `${os.platform()} ${os.release()}`,
  },
  status: lab.status,
  code: lab.code,
  firstRun,
  stages: lab.stages,
  wallMs,
  memory: {
    method: "Linux /proc VmRSS of every Chrome process of the run profile, 100 ms sampling",
    idleTotalBytes: idle,
    peakTotalBytes: peakTotal,
    peakRendererBytes: peakRenderer,
    processesAfter: workersAfter,
    afterSettle10sTotalBytes: settledProcs.reduce((s, p) => s + p.rss, 0),
    afterSettle10sRendererBytes: settledProcs
      .filter((p) => p.type === "renderer")
      .reduce((s, p) => s + p.rss, 0),
  },
  jsHeap: {
    method:
      "CDP Runtime.getHeapUsage (usedSize = V8 heap; excludes WASM/ArrayBuffer backing stores), 250 ms",
    peakPageUsedBytes: Math.max(0, ...jsHeap.page.map((x) => x[1])),
    peakWorkerUsedBytes: Math.max(0, ...jsHeap.worker.map((x) => x[1])),
    page: jsHeap.page.filter((_, i) => i % 4 === 0),
    worker: jsHeap.worker.filter((_, i) => i % 4 === 0),
  },
  query: process.env.LAB_QUERY ?? "",
  summary: lab.summary,
  consoleErrors,
  samples: samples.filter((_, i) => i % 10 === 0),
};
fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify(report, null, 1));
console.log(
  JSON.stringify({
    label,
    status: lab.status,
    code: lab.code,
    wallS: Math.round(wallMs / 1000),
    peakRendererMiB: Math.round(peakRenderer / 2 ** 20),
    peakTotalMiB: Math.round(peakTotal / 2 ** 20),
    peakWorkerJsHeapMiB: Math.round(Math.max(0, ...jsHeap.worker.map((x) => x[1])) / 2 ** 20),
    timings: lab.summary?.timings,
    consoleErrors,
  }),
);
