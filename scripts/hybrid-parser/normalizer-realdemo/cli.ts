/**
 * NORMALIZER 1.1.x — private real-demo homologation CLI (Node). Runs ON THE OWNER'S MACHINE
 * against demos that never leave it; prints only sizes, format, timings, integrity and SHA-256
 * (no file names, no content). Usage: node normalizer-realdemo.mjs <label>=<path> ...
 */
import { readFileSync, statSync } from "node:fs";

import { normalizeDemo, NormalizeError } from "@/lib/importer/normalizeDemo";
import { bunzip2 } from "@/lib/steam/autoimport/bunzip2";

const bunzip = (b: Uint8Array, _p: (f: number) => void, max: number) =>
  bunzip2(b, { maxOutputBytes: max });

for (const arg of process.argv.slice(2)) {
  const eq = arg.indexOf("=");
  const label = arg.slice(0, eq);
  const path = arg.slice(eq + 1);
  const bytes = statSync(path).size;
  const t0 = performance.now();
  const input = new Uint8Array(readFileSync(path));
  const readMs = performance.now() - t0;
  const rss0 = process.memoryUsage().rss;
  let peak = rss0;
  const iv = setInterval(() => (peak = Math.max(peak, process.memoryUsage().rss)), 20);
  const t1 = performance.now();
  const cpu0 = process.cpuUsage();
  try {
    const out = await normalizeDemo(input, { bunzip, timeoutMs: 600_000 });
    const cpu = process.cpuUsage(cpu0);
    console.log(
      JSON.stringify({
        label,
        inputBytes: bytes,
        format: out.sourceFormat,
        normalizedBytes: out.normalizedBytes,
        sha256: out.sha256,
        integrity: out.containerIntegrity,
        version: out.normalizerVersion,
        trailerPresent: out.validation.trailerPresent,
        readMs: Math.round(readMs),
        normalizeMs: Math.round(performance.now() - t1),
        cpuMs: Math.round((cpu.user + cpu.system) / 1000),
        rssPeakMB: Math.round(Math.max(peak, process.memoryUsage().rss) / 2 ** 20),
      }),
    );
  } catch (e) {
    console.log(
      JSON.stringify({
        label,
        inputBytes: bytes,
        error:
          e instanceof NormalizeError ? `${e.code}:${e.stage}:${e.detail ?? ""}` : "UNEXPECTED",
        normalizeMs: Math.round(performance.now() - t1),
      }),
    );
  }
  clearInterval(iv);
}
