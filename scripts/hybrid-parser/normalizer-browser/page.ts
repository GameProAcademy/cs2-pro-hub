/**
 * NORMALIZER 1.1 — real-browser homologation page (Chromium/Chrome/Edge). Bundled by run.mjs with
 * esbuild; uses the PRODUCT modules unchanged, real Workers, real DecompressionStream.
 * Inputs: the SIMULATED fixtures only. Results go to window.__results.
 */
import { gunzip } from "@/lib/importer/demoFile";
import { normalizeDemo } from "@/lib/importer/normalizeDemo";
import type { WorkerLike } from "@/lib/importer/workerRun";
import { Xxh64 } from "@/lib/importer/xxh64";
import { decompressZstd } from "@/lib/importer/zstdWorker";
import { decompressReplay } from "@/lib/steam/autoimport/decompress";
import { syntheticDemo } from "@/test-fixtures/syntheticDemo";

type R = Record<string, unknown>;
const results: R[] = [];
(window as unknown as { __results: R[]; __done: boolean }).__results = results;

const zstdWorker = () =>
  new Worker("./zstd.worker.js", { type: "module" }) as unknown as WorkerLike;
const bz2Worker = () =>
  new Worker("./bunzip2.worker.js", { type: "module" }) as unknown as WorkerLike;
const bunzip = (
  b: Uint8Array,
  p: (f: number) => void,
  cap: number,
  s?: AbortSignal,
  budgetMs?: number,
) => decompressReplay(b, p, cap, s, budgetMs, bz2Worker);
const zstd = (
  b: Uint8Array,
  c: {
    maxOutputBytes: number;
    signal: AbortSignal;
    onProgress?: (f: number) => void;
    budgetMs?: number;
  },
) => decompressZstd(b, { ...c, makeWorker: zstdWorker });

async function get(name: string) {
  return new Uint8Array(await (await fetch(`./fixtures/${name}`)).arrayBuffer());
}
const code = (e: unknown) => (e as { code?: string }).code ?? String(e);

/** Raw-block frame WITH the XXH64 content checksum, so the Worker has real work per byte. */
function zstdRawFrame(payload: Uint8Array, blockSize = 128 * 1024): Uint8Array {
  const blocks = Math.ceil(payload.length / blockSize);
  const out = new Uint8Array(6 + blocks * 3 + payload.length + 4);
  out.set([0x28, 0xb5, 0x2f, 0xfd, 0x04, 0x58]);
  let o = 6;
  for (let b = 0; b < blocks; b += 1) {
    const chunk = payload.subarray(b * blockSize, Math.min((b + 1) * blockSize, payload.length));
    const h = (chunk.length << 3) | (b === blocks - 1 ? 1 : 0);
    out.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], o);
    out.set(chunk, o + 3);
    o += 3 + chunk.length;
  }
  new DataView(out.buffer).setUint32(o, new Xxh64().update(payload).low32(), true);
  return out;
}

function manyBlocksFrame(demo: Uint8Array, empty: number): Uint8Array {
  // 1.1.2: demo in 1 KiB raw blocks + empty raw blocks, 1 KiB window (a 2 MiB window would be
  // refused by the decode-work limit, which is the point of that limit).
  const parts = Math.ceil(demo.length / 1024);
  const out = new Uint8Array(6 + parts * 3 + demo.length + empty * 3);
  out.set([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x00]);
  let o = 6;
  for (let i = 0; i < parts; i += 1) {
    const chunk = demo.subarray(i * 1024, (i + 1) * 1024);
    const h = chunk.length << 3;
    out.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], o);
    out.set(chunk, o + 3);
    o += 3 + chunk.length;
  }
  out[out.length - 3] = 1;
  return out;
}

async function main() {
  const m = await (await fetch("./fixtures/manifest.json")).json();
  // 1. every positive fixture through the real Workers / streams
  for (const [k, f] of Object.entries(m.positive as Record<string, string>)) {
    try {
      const out = await normalizeDemo(await get(f), { bunzip, zstd });
      results.push({
        test: "positive",
        case: k,
        ok: out.sha256 === m.sha256,
        integrity: out.containerIntegrity,
        format: out.sourceFormat,
      });
    } catch (e) {
      results.push({ test: "positive", case: k, ok: false, error: code(e) });
    }
  }
  for (const [k, [f, expect]] of Object.entries(m.negative as Record<string, [string, string]>)) {
    try {
      await normalizeDemo(await get(f), { bunzip, zstd });
      results.push({ test: "negative", case: k, ok: false, error: "ACCEPTED" });
    } catch (e) {
      results.push({
        test: "negative",
        case: k,
        ok: expect.split("|").includes(code(e)),
        got: code(e),
      });
    }
  }
  const mixed = await normalizeDemo(await get(m.mixed.zst_checksum), { bunzip, zstd });
  results.push({
    test: "mixed-blocks",
    ok: mixed.sha256 === m.mixed_sha256,
    integrity: mixed.containerIntegrity,
  });

  // 2. cancellation of long decodes in the real Workers: control run, then cancel, then timeout.
  //    run.mjs correlates the MARKs with Worker "close" events and Chrome CPU time.
  const probes: Array<[string, Uint8Array]> = [
    ["zstd", zstdRawFrame(syntheticDemo(64 * 1024 * 1024))],
    // 1.1.1: one 96 KiB raw block with the demo + 16 M empty raw blocks (48 MB of block
    // headers): most of the time is the frame scan, so cancel/timeout land inside it.
    ["zstd-scan", manyBlocksFrame(syntheticDemo(96 * 1024), 16_000_000)],
    ["bzip2", await get("../large.dem.bz2")],
  ];
  for (const [kind, big] of probes) {
    console.log(`MARK ${kind}-control-start`);
    const t0 = performance.now();
    const out = await normalizeDemo(big, { bunzip, zstd, hash: false });
    console.log(`MARK ${kind}-control-done`);
    results.push({
      test: `${kind}-worker-control`,
      ok: out.normalizedBytes > 0,
      msToFinish: Math.round(performance.now() - t0),
      integrity: out.containerIntegrity,
    });
    await new Promise((r) => setTimeout(r, 500));
    for (const mode of ["cancel", "timeout"] as const) {
      const ac = new AbortController();
      const t1 = performance.now();
      let rejected = false;
      let progressAfter = 0;
      console.log(`MARK ${kind}-${mode}-start`);
      const p = normalizeDemo(big, {
        bunzip,
        zstd,
        ...(mode === "timeout" ? { timeoutMs: 150 } : { signal: ac.signal }),
        onProgress: () => {
          if (rejected) progressAfter += 1;
        },
      });
      if (mode === "cancel") setTimeout(() => ac.abort(), 150);
      const err = await p.then(
        () => "RESOLVED",
        (e) => code(e),
      );
      rejected = true;
      const msToReject = Math.round(performance.now() - t1);
      console.log(`MARK ${kind}-${mode}-rejected`);
      await new Promise((r) => setTimeout(r, 1500));
      console.log(`MARK ${kind}-${mode}-quiet-end`);
      results.push({
        test: `${kind}-worker-${mode}`,
        ok:
          err === (mode === "cancel" ? "NORMALIZE_CANCELLED" : "NORMALIZE_TIMEOUT") &&
          progressAfter === 0,
        got: err,
        msToReject,
        progressAfterReject: progressAfter,
      });
    }
  }

  // 3. gzip pipe cancel in the real DecompressionStream
  {
    const raw = syntheticDemo(64 * 1024 * 1024);
    const cs = new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip"));
    const gz = new Uint8Array(await new Response(cs).arrayBuffer());
    const ac = new AbortController();
    let reads = 0;
    let after = 0;
    const err = await gunzip(gz, 1e9, {
      signal: ac.signal,
      onRead: () => {
        reads += 1;
        if (ac.signal.aborted) after += 1;
        if (reads === 3) ac.abort();
      },
    }).then(
      () => "RESOLVED",
      (e) => code(e),
    );
    await new Promise((r) => setTimeout(r, 300));
    results.push({
      test: "gzip-cancel",
      ok: err === "DECODE_CANCELLED" && after === 0 && reads === 3,
      got: err,
      reads,
      readsAfterAbort: after,
    });
  }
  (window as unknown as { __done: boolean }).__done = true;
}
main().catch((e) => {
  results.push({ test: "harness", ok: false, error: String(e) });
  (window as unknown as { __done: boolean }).__done = true;
});
