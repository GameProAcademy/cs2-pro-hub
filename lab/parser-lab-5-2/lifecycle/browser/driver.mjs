#!/usr/bin/env node
// Lab 5.2 — lifecycle probe (supervisor Worker + synchronous engine Worker) in a real Chrome (HEADLESS, CONTAINER: not a physical test).
// usage: PLAYWRIGHT_CORE=… node driver.mjs <webDir> <out.json>
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const pw = await import(process.env.PLAYWRIGHT_CORE ?? "playwright-core");
const chromium = pw.chromium ?? pw.default?.chromium;
const [, , webDir, outFile] = process.argv;
const types = { ".html": "text/html", ".js": "text/javascript" };
const server = http.createServer((req, res) => {
  const f = path.join(webDir, (req.url ?? "/").split("?")[0] === "/" ? "index.html" : (req.url ?? "").split("?")[0]);
  if (!fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" }).end(fs.readFileSync(f));
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lab52-lc-"));
const ctx = await chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = { environment: "headless Chrome in a Linux container (NOT physical)", chrome: ctx.browser()?.version() ?? null, scenarios: {} };
async function open() {
  const p = await ctx.newPage();
  await p.goto(base);
  await p.waitForFunction(() => !!window.lab);
  return p;
}
async function waitState(p, runId, states, timeoutMs) {
  const t0 = Date.now();
  for (;;) {
    const r = await p.evaluate((id) => window.lab.get(id), runId);
    if (r && states.includes(r.state)) return { rec: r, waitedMs: Date.now() - t0 };
    if (Date.now() - t0 > timeoutMs) return { rec: r, waitedMs: Date.now() - t0, timeout: true };
    await sleep(250);
  }
}
const summarize = (r) => r && { state: r.state, attempt: r.attempt, lease: r.lease, progress: r.progress, progressSeq: r.progressSeq, error: r.error, events: r.events.map((e) => e.kind), result: r.result ?? null };

// 1. foreground
{
  const p = await open();
  await p.evaluate(() => window.lab.start("fg", 4));
  const w = await waitState(p, "fg", ["done", "failed"], 30000);
  results.scenarios.foreground = { ...summarize(w.rec), waitedMs: w.waitedMs };
  await p.close();
}
// 2. page frozen (CDP Page.setWebLifecycleState) while the worker runs
{
  const p = await open();
  const cdp = await ctx.newCDPSession(p);
  await p.evaluate(() => window.lab.start("frozen", 6));
  await sleep(1500);
  const t0 = Date.now();
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await sleep(5000);
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  const w = await waitState(p, "frozen", ["done", "failed"], 60000);
  const hb = w.rec.events;
  results.scenarios.frozen = { ...summarize(w.rec), frozenForMs: 5000, totalAfterFreezeMs: Date.now() - t0 };
  await p.close();
}
// 3. page closed during the run, reopened: interrupted (stale heartbeat), restart = attempt 2
{
  const p = await open();
  await p.evaluate(() => window.lab.start("closed", 8));
  await sleep(2000);
  await p.close();
  const q = await open();
  const early = await q.evaluate(() => window.lab.recover());
  await sleep(31500); // STALE_MS = 30 s
  const late = await q.evaluate(() => window.lab.recover());
  const before = await q.evaluate(() => window.lab.get("closed"));
  await q.evaluate(() => window.lab.start("closed", 3));
  const w = await waitState(q, "closed", ["done", "failed"], 30000);
  results.scenarios.closedReopened = { recoverRightAfterReopen: early, recoverAfterStaleLimit: late, stateBeforeRestart: before?.state, final: summarize(w.rec) };
  await q.close();
}
// 4. result written while no page is attached: worker finishes, page reloads, record has the result
{
  const p = await open();
  await p.evaluate(() => window.lab.start("reload", 2));
  await sleep(3500);
  await p.reload();
  await p.waitForFunction(() => !!window.lab);
  const r = await p.evaluate(() => window.lab.get("reload"));
  results.scenarios.reloadAfterDone = summarize(r);
  await p.close();
}
// 5. cancel
{
  const p = await open();
  await p.evaluate(() => window.lab.start("cancel", 10));
  await sleep(1500);
  await p.evaluate(() => window.lab.cancel("cancel"));
  const w = await waitState(p, "cancel", ["cancelled", "done", "failed"], 30000);
  results.scenarios.cancel = { ...summarize(w.rec), waitedMs: w.waitedMs };
  await p.close();
}
// 6. engine blocked between checkpoints (12 s without a message): supervisor heartbeat stays fresh
{
  const p = await open();
  await p.evaluate(() => window.lab.start("blocked", 14, 12000, 20000));
  await sleep(8000);
  const mid = await p.evaluate(async () => { const r = await window.lab.get("blocked"); return { now: Date.now(), heartbeatAgeMs: Date.now() - r.heartbeatAt, progressSeq: r.progressSeq, state: r.state }; });
  const w = await waitState(p, "blocked", ["done", "failed"], 40000);
  results.scenarios.blockedEngine = { midRun: mid, final: summarize(w.rec) };
  await p.close();
}
// 7. engine silent beyond the limit (checkpoint every 30 s, limit 5 s): run failed, engine terminated
{
  const p = await open();
  await p.evaluate(() => window.lab.start("silent", 20, 30000, 5000));
  const w = await waitState(p, "silent", ["done", "failed"], 30000);
  results.scenarios.silentEngine = { ...summarize(w.rec), waitedMs: w.waitedMs };
  await p.close();
}
// 8. two tabs start the same run: one claims, the other gets not-claimed
{
  const a = await open();
  const b = await open();
  await Promise.all([a.evaluate(() => window.lab.start("twotabs", 3)), b.evaluate(() => window.lab.start("twotabs", 3))]);
  const w = await waitState(a, "twotabs", ["done", "failed"], 30000);
  await sleep(500);
  const logs = [...(await a.evaluate(() => window.lab.log)), ...(await b.evaluate(() => window.lab.log))].filter((l) => l.includes("supervisor"));
  results.scenarios.twoTabs = { final: summarize(w.rec), supervisorOutcomes: logs.map((l) => JSON.parse(l.slice(l.indexOf("{"))).outcome).sort() };
  await a.close();
  await b.close();
}
// 9. hidden tab: another tab in front for 20 s while the run goes on
{
  const p = await open();
  await p.evaluate(() => window.lab.start("hidden", 15));
  const other = await ctx.newPage();
  await other.goto("about:blank");
  await other.bringToFront();
  const vis = await p.evaluate(() => document.visibilityState);
  const w = await waitState(p, "hidden", ["done", "failed"], 60000);
  await p.bringToFront();
  results.scenarios.hiddenTab = { visibilityWhileBehind: vis, ...summarize(w.rec), waitedMs: w.waitedMs };
  await other.close();
  await p.close();
}
await ctx.close();
server.close();
fs.writeFileSync(outFile, JSON.stringify(results, null, 1));
console.log(JSON.stringify(results, null, 1).slice(0, 4000));
