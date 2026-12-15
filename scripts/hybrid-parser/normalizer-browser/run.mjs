// Usage: node run.mjs <esbuild-module-dir> <playwright-core-dir> <chrome-binary>
// Bundles page.ts + the two product Workers, serves them with the SIMULATED fixtures on
// 127.0.0.1, drives a real Chrome, and records Worker lifecycle via Playwright worker events.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readdirSync } from "node:fs";
import { mkdirSync, readFileSync, writeFileSync, cpSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../../..");
const [esbuildDir, pwDir, chrome] = process.argv.slice(2);
const esbuild = await import(join(esbuildDir, "lib/main.js"));
const { chromium } = await import(join(pwDir, "index.mjs"));

const out = "/tmp/normalizer-browser-dist";
mkdirSync(join(out, "fixtures"), { recursive: true });
cpSync(join(repo, "src/test-fixtures/simulated"), join(out, "fixtures"), { recursive: true });
const common = {
  bundle: true,
  format: "esm",
  target: "chrome120",
  alias: { "@": join(repo, "src") },
  logLevel: "error",
};
await esbuild.build({
  ...common,
  entryPoints: [join(here, "page.ts")],
  outfile: join(out, "page.js"),
});
await esbuild.build({
  ...common,
  entryPoints: [join(repo, "src/lib/importer/zstd.worker.ts")],
  outfile: join(out, "zstd.worker.js"),
});
await esbuild.build({
  ...common,
  entryPoints: [join(repo, "src/lib/steam/autoimport/bunzip2.worker.ts")],
  outfile: join(out, "bunzip2.worker.js"),
});
// A long Steam-like input for the bzip2 Worker probe: 48 MiB synthetic demo, bzip2 -9, built here
// (python3 stdlib) and served only to the local page; never committed.
execFileSync("python3", [
  "-c",
  `
import bz2, hashlib, struct, sys
n = 48 * 1024 * 1024
raw = b"".join(hashlib.sha512(i.to_bytes(4, "little")).digest() for i in range(n // 64 + 1))[:n]
b = bytearray(raw.translate(bytes(((v & 15) + 32) for v in range(256))))
b[0:8] = b"PBDEMS2\\x00"; struct.pack_into("<ii", b, 8, n - 18, n - 23)
open(sys.argv[1], "wb").write(bz2.compress(bytes(b), 9))
`,
  join(out, "large.dem.bz2"),
]);
writeFileSync(
  join(out, "index.html"),
  '<!doctype html><script type="module" src="./page.js"></script>',
);

const types = { js: "text/javascript", html: "text/html", json: "application/json" };
const server = createServer((req, res) => {
  try {
    const p = join(
      out,
      decodeURIComponent(req.url.split("?")[0]).replace(/^\/+/, "") || "index.html",
    );
    const ext = p.split(".").pop();
    const body = readFileSync(p);
    res.writeHead(200, { "content-type": types[ext] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const url = `http://127.0.0.1:${server.address().port}/index.html`;

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ["--no-proxy-server", "--disable-background-networking", "--disable-sync"],
});
const page = await browser.newPage();
const lifecycle = [];
// CPU time (ms) of every Chrome process (utime+stime from /proc): evidence that a terminated
// Worker really stops burning CPU, independent of Playwright's "close" event timing.
const CLK = 100;
function chromeCpuMs() {
  let ticks = 0;
  for (const pid of readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
    try {
      const cmd = readFileSync(`/proc/${pid}/cmdline`, "utf8");
      if (!cmd.includes("chrome-linux64/chrome")) continue;
      const f = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
      ticks += Number(f[11]) + Number(f[12]);
    } catch {}
  }
  return (ticks * 1000) / CLK;
}
const t0 = Date.now();
page.on("console", (m) => {
  if (m.text().startsWith("MARK "))
    lifecycle.push({
      ev: "mark",
      name: m.text().slice(5),
      t: Date.now() - t0,
      chromeCpuMs: chromeCpuMs(),
    });
});
page.on("worker", (w) => {
  const name = w.url().split("/").pop();
  lifecycle.push({ ev: "created", name, t: Date.now() - t0 });
  w.on("close", () => lifecycle.push({ ev: "closed", name, t: Date.now() - t0 }));
});
await page.goto(url);
await page.waitForFunction(() => window.__done === true, null, { timeout: 600_000 });
const results = await page.evaluate(() => window.__results);
console.error(JSON.stringify(results.filter((r) => !r.ok)));
const version = browser.version();
await browser.close();
server.close();

// Evidence per probe: Chrome CPU during the control decode vs. during the 1.5 s after the
// cancel/timeout rejection, and how long the Worker lived after the rejection.
const mark = (n) => lifecycle.find((l) => l.ev === "mark" && l.name === n);
const cancellation = [];
for (const kind of ["zstd", "zstd-scan", "bzip2"]) {
  const cs = mark(`${kind}-control-start`),
    cd = mark(`${kind}-control-done`);
  const control = { cpuMs: cd.chromeCpuMs - cs.chromeCpuMs, wallMs: cd.t - cs.t };
  for (const mode of ["cancel", "timeout"]) {
    const r = mark(`${kind}-${mode}-rejected`),
      q = mark(`${kind}-${mode}-quiet-end`);
    const closeAfter = lifecycle.find(
      (l) => l.ev === "closed" && l.t >= mark(`${kind}-${mode}-start`).t,
    );
    const cpuAfter = q.chromeCpuMs - r.chromeCpuMs;
    const workerClosedMsAfterReject = closeAfter ? closeAfter.t - r.t : null;
    cancellation.push({
      kind,
      mode,
      control,
      chromeCpuMsIn1500msAfterReject: cpuAfter,
      workerClosedMsAfterReject,
      ok:
        cpuAfter < 0.15 * control.cpuMs &&
        workerClosedMsAfterReject !== null &&
        workerClosedMsAfterReject < 500,
    });
  }
}
const created = lifecycle.filter((l) => l.ev === "created").length;
const closed = lifecycle.filter((l) => l.ev === "closed").length;
const report = {
  browser: `Chromium ${version} (headless)`,
  date: new Date().toISOString(),
  inputs: "SIMULATED fixtures + synthetic 64 MiB demo (no real or private demo)",
  workers: { created, closed, allClosed: created === closed, lifecycle },
  cancellation,
  results,
  pass: results.every((r) => r.ok) && created === closed && cancellation.every((c) => c.ok),
};
writeFileSync(join(here, "results.json"), JSON.stringify(report, null, 2) + "\n");
console.log(
  JSON.stringify(
    {
      pass: report.pass,
      workers: { created, closed },
      cancellation,
      failed: results.filter((r) => !r.ok),
    },
    null,
    2,
  ),
);
