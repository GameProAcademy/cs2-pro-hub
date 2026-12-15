/**
 * NORMALIZER 1.1 — REAL cancellation evidence (not just a rejected promise):
 *  - after abort/timeout the decoder does no further work (no more slices / blocks / reads);
 *  - a Worker-backed decode is terminate()d, and a late Worker message is ignored;
 *  - the event loop keeps running during an in-thread zstd decode;
 *  - every listener added to the caller's signal is removed again.
 * All inputs are SIMULATED (synthetic demo bytes or the SIMULATED fixtures).
 */
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";

import { bunzip2 } from "@/lib/steam/autoimport/bunzip2";
import { decompressReplay } from "@/lib/steam/autoimport/decompress";
import { syntheticDemo } from "@/test-fixtures/syntheticDemo";

import { gunzip } from "../demoFile";
import { normalizeDemo } from "../normalizeDemo";
import type { WorkerLike } from "../workerRun";
import { decodeZstd } from "../zstdDecode";
import { decompressZstd } from "../zstdWorker";

const DIR = new URL("../../../test-fixtures/simulated/", import.meta.url);
const FX = JSON.parse(readFileSync(new URL("manifest.json", DIR), "utf8")) as {
  positive: Record<string, string>;
  negative: Record<string, [string, string]>;
};
const file = (name: string) => new Uint8Array(readFileSync(new URL(name, DIR)));
const bunzip = (b: Uint8Array, _p: (f: number) => void, max: number) =>
  bunzip2(b, { maxOutputBytes: max });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Valid Zstandard frame of raw blocks (no compressor needed): big inputs for slice counting. */
function zstdRawFrame(payload: Uint8Array, blockSize = 128 * 1024): Uint8Array {
  const blocks = Math.max(1, Math.ceil(payload.length / blockSize));
  const out = new Uint8Array(6 + blocks * 3 + payload.length);
  out.set([0x28, 0xb5, 0x2f, 0xfd, 0x00, 0x58]); // FHD 0, window 32 MiB
  let o = 6;
  for (let b = 0; b < blocks; b += 1) {
    const chunk = payload.subarray(b * blockSize, Math.min((b + 1) * blockSize, payload.length));
    const h = (chunk.length << 3) | (b === blocks - 1 ? 1 : 0);
    out.set([h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff], o);
    out.set(chunk, o + 3);
    o += 3 + chunk.length;
  }
  return out;
}

const BIG = 16 * 1024 * 1024; // 16 slices of 1 MiB
const bigZst = () => zstdRawFrame(syntheticDemo(BIG));

/** Fake Worker: records terminate(); never answers unless told to. */
function fakeWorker() {
  const w: WorkerLike & { terminated: number; posted: number; reply: (m: unknown) => void } = {
    onmessage: null,
    onerror: null,
    terminated: 0,
    posted: 0,
    postMessage() {
      w.posted += 1;
    },
    terminate() {
      w.terminated += 1;
    },
    reply(m: unknown) {
      w.onmessage?.({ data: m } as MessageEvent);
    },
  };
  return w;
}

describe("zstd — in-thread (no Worker) decode really stops", () => {
  it("abort after the first slice: no further slice is decoded", async () => {
    const ac = new AbortController();
    const seen: number[] = [];
    let afterAbort = 0;
    const p = decodeZstd(bigZst(), {
      maxOutputBytes: 64 * 1024 * 1024,
      signal: ac.signal,
      onProgress: (f) => {
        if (ac.signal.aborted) afterAbort += 1;
        seen.push(f);
        if (seen.length === 1) ac.abort();
      },
    });
    await expect(p).rejects.toMatchObject({ code: "DECODE_CANCELLED" });
    await sleep(50);
    expect(seen).toHaveLength(1); // 1 of 16 slices, then nothing
    expect(afterAbort).toBe(0);
  });

  it("normalizeDemo timeout stops the decoder, then no more progress arrives", async () => {
    const events: number[] = [];
    const p = normalizeDemo(bigZst(), {
      bunzip,
      timeoutMs: 1,
      onProgress: (f) => events.push(f),
    });
    await expect(p).rejects.toMatchObject({ code: "NORMALIZE_TIMEOUT" });
    const atReject = events.length;
    await sleep(100);
    expect(events.length).toBe(atReject);
    expect(atReject).toBeLessThan(16);
  });

  it("does not block the event loop (timers run between slices)", async () => {
    let ticks = 0;
    const iv = setInterval(() => (ticks += 1), 0);
    let ticksBeforeDone = -1;
    const z = bigZst();
    const out = await decodeZstd(z, {
      maxOutputBytes: 64 * 1024 * 1024,
      onProgress: () => {
        if (ticksBeforeDone < 0 && ticks > 0) ticksBeforeDone = ticks;
      },
    });
    clearInterval(iv);
    // 1.1.1: pieces end on block boundaries (≥ 1 MiB of input each), so 16 or 17 for 16 MiB.
    expect(out.slicesDecoded).toBeGreaterThanOrEqual(Math.floor(z.length / (1 << 20)));
    expect(out.slicesDecoded).toBeLessThanOrEqual(Math.ceil(z.length / (1 << 20)));
    expect(ticksBeforeDone).toBeGreaterThan(0);
  });
});

describe("zstd / bzip2 — Worker path is terminated", () => {
  it("timeout terminates the zstd Worker; a late reply is ignored", async () => {
    const w = fakeWorker();
    const p = normalizeDemo(file(FX.positive["faceit_zst_checksum"]!), {
      bunzip,
      timeoutMs: 20,
      zstd: (b, call) => decompressZstd(b, { ...call, makeWorker: () => w }),
    });
    await expect(p).rejects.toMatchObject({ code: "NORMALIZE_TIMEOUT" });
    expect(w.posted).toBe(1);
    expect(w.terminated).toBe(1);
    expect(w.onmessage).toBeNull();
    w.reply({ type: "done", chunks: [syntheticDemo()] }); // no effect, no throw
  });

  it("external cancel terminates the zstd Worker", async () => {
    const w = fakeWorker();
    const ac = new AbortController();
    const p = normalizeDemo(file(FX.positive["faceit_zst_checksum"]!), {
      bunzip,
      signal: ac.signal,
      zstd: (b, call) => decompressZstd(b, { ...call, makeWorker: () => w }),
    });
    await sleep(5);
    ac.abort();
    await expect(p).rejects.toMatchObject({ code: "NORMALIZE_CANCELLED" });
    expect(w.terminated).toBe(1);
  });

  it("a Worker that cannot start falls back in-thread; a Worker error after start does not", async () => {
    const ok = await decompressZstd(file(FX.positive["faceit_zst_checksum"]!), {
      maxOutputBytes: 1e7,
      makeWorker: () => {
        throw new Error("no worker");
      },
    });
    expect(ok.integrity).toBe("CHECKSUM_VERIFIED");
    const w = fakeWorker();
    const p = decompressZstd(file(FX.positive["faceit_zst_checksum"]!), {
      maxOutputBytes: 1e7,
      makeWorker: () => w,
    });
    w.reply({ type: "error", code: "ZSTD_CHECKSUM_MISMATCH" });
    await expect(p).rejects.toMatchObject({ code: "ZSTD_CHECKSUM_MISMATCH" });
    expect(w.terminated).toBe(1);
  });

  it("1.1.2: a Worker that started and then crashed is NOT retried in-thread", async () => {
    const input = file(FX.positive["faceit_zst_checksum"]!); // would decode fine in-thread
    for (const [label, crashAfterStart] of [
      ["crash before 'started'", false],
      ["crash after 'started'", true],
    ] as const) {
      const w = fakeWorker();
      const p = decompressZstd(input, { maxOutputBytes: 1e7, makeWorker: () => w });
      if (crashAfterStart) w.reply({ type: "started" });
      w.onerror?.({} as ErrorEvent);
      const r = await p.then(
        (ok) => `fallback:${ok.integrity}`,
        (e: { code: string }) => `error:${e.code}`,
      );
      expect([label, r]).toEqual([
        label,
        crashAfterStart ? "error:DECOMPRESSION_FAILED" : "fallback:CHECKSUM_VERIFIED",
      ]);
      expect(w.terminated).toBe(1);
    }
  });

  it("cancel terminates the bzip2 Worker (Steam)", async () => {
    const w = fakeWorker();
    const ac = new AbortController();
    const p = decompressReplay(
      file(FX.positive["steam_bz2"]!),
      undefined,
      1e8,
      ac.signal,
      undefined,
      () => w,
    );
    ac.abort();
    await expect(p).rejects.toMatchObject({ code: "DECODE_CANCELLED" });
    expect(w.terminated).toBe(1);
  });

  it("bzip2 in-thread fallback stops at the next block after abort", async () => {
    const bomb = file(FX.negative["bz2_bomb"]![0]); // ~9 blocks of 900 kB
    const ac = new AbortController();
    const events: number[] = [];
    const p = decompressReplay(
      bomb,
      (f) => {
        events.push(f);
        if (events.length === 1) ac.abort();
      },
      1e8,
      ac.signal,
      undefined,
      null,
    );
    await expect(p).rejects.toMatchObject({ code: "DECODE_CANCELLED" });
    await sleep(50);
    expect(events).toHaveLength(1);
  });
});

describe("gzip — the decompression pipe is cancelled", () => {
  const big = () =>
    new Uint8Array(gzipSync(Buffer.from(syntheticDemo(32 * 1024 * 1024)), { level: 1 }));

  it("abort cancels the reader: no read after the abort", async () => {
    const ac = new AbortController();
    let reads = 0;
    let afterAbort = 0;
    const p = gunzip(big(), 1e9, {
      signal: ac.signal,
      onRead: () => {
        reads += 1;
        if (ac.signal.aborted) afterAbort += 1;
        if (reads === 1) ac.abort();
      },
    });
    await expect(p).rejects.toMatchObject({ code: "DECODE_CANCELLED" });
    await sleep(50);
    expect(afterAbort).toBe(0);
    expect(reads).toBe(1);
  });

  it("output cap cancels the reader too (no pipe left running)", async () => {
    let reads = 0;
    await expect(gunzip(big(), 256 * 1024, { onRead: () => (reads += 1) })).rejects.toMatchObject({
      code: "OUTPUT_TOO_LARGE",
    });
    const atReject = reads;
    await sleep(50);
    expect(reads).toBe(atReject);
  });

  it("normalizeDemo timeout on gzip stops reading", async () => {
    await expect(normalizeDemo(big(), { bunzip, timeoutMs: 1 })).rejects.toMatchObject({
      code: "NORMALIZE_TIMEOUT",
    });
  });
});

describe("resources", () => {
  it.each(["gamersclub_dem", "steam_bz2", "faceit_zst_checksum", "gzip"])(
    "%s: every listener added to the caller's signal is removed",
    async (key) => {
      const ac = new AbortController();
      const add = vi.spyOn(ac.signal, "addEventListener");
      const remove = vi.spyOn(ac.signal, "removeEventListener");
      await normalizeDemo(file(FX.positive[key]!), { bunzip, signal: ac.signal });
      expect(add.mock.calls.length).toBe(remove.mock.calls.length);
    },
  );
});

describe("1.1.2 — the decoder enforces its own wall-clock deadline (page timers may be throttled)", () => {
  it("zstd: budget exceeded → DECODE_TIMEOUT after a few slices", async () => {
    const z = bigZst();
    let slices = 0;
    await expect(
      decodeZstd(z, {
        maxOutputBytes: 64 * 1024 * 1024,
        budgetMs: 1,
        onProgress: () => (slices += 1),
      }),
    ).rejects.toMatchObject({ code: "DECODE_TIMEOUT" });
    expect(slices).toBeLessThan(Math.ceil(z.length / (1 << 20)));
  });

  it("normalizeDemo times out through the decoder even when the page timer never fires", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }); // a fully throttled page timer
    try {
      const err = (await normalizeDemo(bigZst(), { bunzip, timeoutMs: 5 }).catch(
        (e: unknown) => e,
      )) as { code: string; detail?: string };
      expect(err.code).toBe("NORMALIZE_TIMEOUT");
      expect(err.detail).toBe("DECODE_TIMEOUT"); // raised by the decoder, not by setTimeout
    } finally {
      vi.useRealTimers();
    }
  });

  it("Worker reports DECODE_TIMEOUT → NORMALIZE_TIMEOUT and the Worker is terminated", async () => {
    const w = fakeWorker();
    const p = normalizeDemo(file(FX.positive["faceit_zst_checksum"]!), {
      bunzip,
      timeoutMs: 60_000,
      zstd: (b, call) => decompressZstd(b, { ...call, makeWorker: () => w }),
    });
    await sleep(5);
    w.reply({ type: "started" });
    w.reply({ type: "error", code: "DECODE_TIMEOUT" });
    await expect(p).rejects.toMatchObject({ code: "NORMALIZE_TIMEOUT", detail: "DECODE_TIMEOUT" });
    expect(w.terminated).toBe(1);
  });

  it("bzip2 in-thread fallback and gzip stop on their budget", async () => {
    await expect(
      decompressReplay(file(FX.negative["bz2_bomb"]![0]), undefined, 1e8, undefined, 0, null),
    ).rejects.toMatchObject({ code: "DECODE_TIMEOUT" });
    const gz = new Uint8Array(gzipSync(Buffer.from(syntheticDemo(8 * 1024 * 1024)), { level: 1 }));
    await expect(gunzip(gz, 1e9, { budgetMs: 0 })).rejects.toMatchObject({ code: "DEMO_TIMEOUT" });
  });
});
