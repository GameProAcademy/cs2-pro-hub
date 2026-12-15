/**
 * NORMALIZER 1.1.1 — PHYSICAL browser homologation (real Chrome / Edge on the owner's Windows PC),
 * driven through the Claude browser extension. Same product modules as page.ts; differences:
 *  - Workers are created from Blob URLs of the bundled product Workers (no dev server on that PC),
 *    each with a harness-only prelude that mirrors every message it posts to a BroadcastChannel.
 *    After a cancel/timeout, a Worker that really stopped sends NO further heartbeat: this is the
 *    physical-browser evidence (no /proc CPU there).
 *  - Fixtures come from the public repository at a pinned commit (SIMULATED only).
 * Run: window.__physical.run(base) → results in window.__physical.results.
 */
import { normalizeDemo } from "@/lib/importer/normalizeDemo";
import type { WorkerLike } from "@/lib/importer/workerRun";
import { Xxh64 } from "@/lib/importer/xxh64";
import { decompressZstd } from "@/lib/importer/zstdWorker";
import { decompressReplay } from "@/lib/steam/autoimport/decompress";
import { syntheticDemo } from "@/test-fixtures/syntheticDemo";

type R = Record<string, unknown>;
const results: R[] = [];
const code = (e: unknown) => (e as { code?: string }).code ?? String(e);
const PRELUDE = `
const __hb = new BroadcastChannel("normalizer-heartbeat");
const __post = self.postMessage.bind(self);
self.postMessage = (m, t) => { try { __hb.postMessage(m && m.type); } catch {} return __post(m, t); };
`;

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

async function run(base: string, workerCode: { zstd: string; bzip2: string }) {
  results.length = 0;
  const zUrl = URL.createObjectURL(
    new Blob([PRELUDE + workerCode.zstd], { type: "text/javascript" }),
  );
  const bUrl = URL.createObjectURL(
    new Blob([PRELUDE + workerCode.bzip2], { type: "text/javascript" }),
  );
  const zstdWorker = () => new Worker(zUrl, { type: "module" }) as unknown as WorkerLike;
  const bz2Worker = () => new Worker(bUrl, { type: "module" }) as unknown as WorkerLike;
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
  const hb = new BroadcastChannel("normalizer-heartbeat");
  let beats = 0;
  let beatLog: Array<[number, string]> = [];
  hb.onmessage = (e: MessageEvent) => {
    beats += 1;
    beatLog.push([performance.now(), String(e.data)]);
  };
  const get = async (f: string) => new Uint8Array(await (await fetch(base + f)).arrayBuffer());
  const m = await (await fetch(base + "manifest.json")).json();

  for (const [k, f] of Object.entries(m.positive as Record<string, string>)) {
    try {
      const out = await normalizeDemo(await get(f), { bunzip, zstd });
      results.push({
        test: "positive",
        case: k,
        ok: out.sha256 === m.sha256,
        integrity: out.containerIntegrity,
        version: out.normalizerVersion,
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

  // Large file through a real <input type=file> (DataTransfer) and File.arrayBuffer().
  {
    const demo = syntheticDemo(96 * 1024 * 1024, 7);
    const input = document.createElement("input");
    input.type = "file";
    const dt = new DataTransfer();
    dt.items.add(new File([demo], "large.dem", { type: "application/octet-stream" }));
    input.files = dt.files;
    const t0 = performance.now();
    const bytes = new Uint8Array(await input.files![0]!.arrayBuffer());
    const out = await normalizeDemo(bytes, { bunzip, zstd });
    results.push({
      test: "file-input-96MiB",
      ok: out.normalizedBytes === demo.length && !!out.sha256,
      ms: Math.round(performance.now() - t0),
    });
  }

  const probes: Array<[string, Uint8Array]> = [
    ["zstd-64MiB", zstdRawFrame(syntheticDemo(64 * 1024 * 1024))],
    ["zstd-scan-16M-blocks", manyBlocksFrame(syntheticDemo(96 * 1024), 16_000_000)],
  ];
  for (const [kind, big] of probes) {
    beats = 0;
    const t0 = performance.now();
    const progress: number[] = [];
    const out = await normalizeDemo(big, {
      bunzip,
      zstd,
      hash: false,
      onProgress: (f) => progress.push(f),
    });
    await new Promise((r) => setTimeout(r, 300));
    results.push({
      test: `${kind}-control`,
      ok: out.normalizedBytes > 0,
      ms: Math.round(performance.now() - t0),
      heartbeats: beats,
      progressEvents: progress.length,
      progressMonotonic: progress.every((v, i) => i === 0 || v >= progress[i - 1]!),
    });
    for (const mode of ["cancel", "timeout"] as const) {
      const ac = new AbortController();
      let rejected = false;
      let progressAfter = 0;
      const t1 = performance.now();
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
      const rejectAt = performance.now();
      beatLog = [];
      await new Promise((r) => setTimeout(r, 50)); // in-flight messages
      beats = 0;
      await new Promise((r) => setTimeout(r, 1500));
      results.push({
        test: `${kind}-${mode}`,
        ok:
          err === (mode === "cancel" ? "NORMALIZE_CANCELLED" : "NORMALIZE_TIMEOUT") &&
          progressAfter === 0 &&
          beats === 0,
        got: err,
        msToReject,
        progressAfterReject: progressAfter,
        heartbeatsIn1500msAfterReject: beats,
        // every heartbeat received after the rejection: [ms after rejection, message type]
        heartbeatsAfterReject: beatLog.map(([t, type]) => [Math.round(t - rejectAt), type]),
      });
    }
  }
  // gzip pipe cancel in the real DecompressionStream
  {
    const raw = syntheticDemo(64 * 1024 * 1024);
    const gz = new Uint8Array(
      await new Response(
        new Blob([raw]).stream().pipeThrough(new CompressionStream("gzip")),
      ).arrayBuffer(),
    );
    const { gunzip } = await import("@/lib/importer/demoFile");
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
      ok: err === "DECODE_CANCELLED" && after === 0,
      got: err,
      reads,
      readsAfterAbort: after,
    });
  }
  hb.close();
  URL.revokeObjectURL(zUrl);
  URL.revokeObjectURL(bUrl);
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return {
    ua: navigator.userAgent,
    deviceMemory: (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? null,
    cores: navigator.hardwareConcurrency,
    pageHeapUsedMB: mem ? Math.round(mem.usedJSHeapSize / 2 ** 20) : null,
    pass: results.every((r) => r.ok),
    results,
  };
}

(window as unknown as { __physical: unknown }).__physical = { run, results };
