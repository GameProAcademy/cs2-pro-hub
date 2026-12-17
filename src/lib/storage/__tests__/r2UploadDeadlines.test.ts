import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CONTROL_ATTEMPTS,
  CONTROL_TIMEOUT_MS,
  MAX_PART_ATTEMPTS,
  PART_TIMEOUT_MS,
  uploadDemoToR2,
  type R2UploadDeps,
} from "@/lib/pipeline/r2Upload";
import {
  completeMultipart,
  DEMO_PART_SIZE,
  startMultipart,
  uploadPart,
} from "@/lib/pipeline/r2Upload.server";
import { FakeR2 } from "./fakeR2";

/** The real 16/12 demo: 404,367,289 bytes = 49 parts. Chunks are allocated one at a time. */
const BIG = 404_367_289;
function lazyFile(size: number): Blob {
  return {
    size,
    slice: (a: number, b: number) => new Blob([new Uint8Array(Math.max(0, Math.min(b, size) - a))]),
  } as unknown as Blob;
}
const never = <T>() => new Promise<T>(() => undefined);

function counting(size: number) {
  const seen = { parts: [] as number[], completes: 0, aborts: 0, sleeps: [] as number[] };
  const deps: R2UploadDeps = {
    start: async () => ({
      ok: true,
      complete: false,
      mpuId: "m",
      partSize: DEMO_PART_SIZE,
      parts: Math.ceil(size / DEMO_PART_SIZE),
    }),
    part: async ({ data }) => {
      const n = Number(data.get("partNumber"));
      const chunk = data.get("chunk") as Blob;
      const expected =
        n * DEMO_PART_SIZE <= size ? DEMO_PART_SIZE : size - (n - 1) * DEMO_PART_SIZE;
      if (chunk.size !== expected) return { ok: false, error: "UPLOAD_PART_SIZE" };
      seen.parts.push(n);
      return { ok: true, partNumber: n, etag: `e${n}` };
    },
    complete: async ({ data }) => {
      seen.completes += 1;
      expect(data.parts.map((p) => p.partNumber)).toEqual(
        Array.from({ length: Math.ceil(size / DEMO_PART_SIZE) }, (_, i) => i + 1),
      );
      return { ok: true, size };
    },
    abort: async () => {
      seen.aborts += 1;
    },
    sleep: async (ms) => {
      seen.sleeps.push(ms);
    },
  };
  return { deps, seen };
}

afterEach(() => vi.useRealTimers());

describe("W3 — upload deadlines (16/12: 385.6 MB stalled on part 28 with no error)", () => {
  it("a demo above 350 MB (49 parts) completes with progress up to 100%", async () => {
    const { deps, seen } = counting(BIG);
    const progress: number[] = [];
    await uploadDemoToR2(
      lazyFile(BIG),
      "p",
      { onProgress: (p) => progress.push(p.bytesSent) },
      deps,
    );
    expect(seen.parts).toHaveLength(49);
    expect(seen.completes).toBe(1);
    expect(progress.at(-1)).toBe(BIG);
  });

  it("a part that never answers expires and is retried; the upload completes", async () => {
    vi.useFakeTimers();
    const { deps, seen } = counting(BIG);
    const part = deps.part;
    let hung = false;
    deps.part = (i) => {
      if (Number(i.data.get("partNumber")) === 28 && !hung) {
        hung = true;
        return never();
      }
      return part(i);
    };
    const run = uploadDemoToR2(lazyFile(BIG), "p", {}, deps);
    await vi.advanceTimersByTimeAsync(PART_TIMEOUT_MS);
    await run;
    expect(seen.parts).toHaveLength(49);
    expect(seen.sleeps).toEqual([1000]);
    expect(seen.aborts).toBe(0);
  });

  it("a part that never answers on every attempt fails with UPLOAD_TIMEOUT and aborts the multipart", async () => {
    vi.useFakeTimers();
    const { deps, seen } = counting(DEMO_PART_SIZE * 3);
    deps.part = () => never();
    const run = uploadDemoToR2(lazyFile(DEMO_PART_SIZE * 3), "p", {}, deps);
    const outcome = expect(run).rejects.toThrow("STORAGE_ERROR: UPLOAD_TIMEOUT");
    await vi.advanceTimersByTimeAsync(PART_TIMEOUT_MS * MAX_PART_ATTEMPTS);
    await outcome;
    expect(seen.aborts).toBe(1);
  });

  it("a hung abort does not hold the error the user is waiting for", async () => {
    vi.useFakeTimers();
    const { deps } = counting(DEMO_PART_SIZE);
    deps.part = async () => ({ ok: false, error: "UPLOAD_PATH_NOT_OWNED" });
    deps.abort = () => never();
    const run = uploadDemoToR2(lazyFile(DEMO_PART_SIZE), "p", {}, deps);
    const outcome = expect(run).rejects.toThrow("UPLOAD_PATH_NOT_OWNED");
    await vi.advanceTimersByTimeAsync(CONTROL_TIMEOUT_MS);
    await outcome;
  });

  it("a start that never answers is retried, then reported (no endless loading)", async () => {
    vi.useFakeTimers();
    const { deps, seen } = counting(10);
    deps.start = () => never();
    const run = uploadDemoToR2(lazyFile(10), "p", {}, deps);
    const outcome = expect(run).rejects.toThrow("STORAGE_ERROR: UPLOAD_TIMEOUT");
    await vi.advanceTimersByTimeAsync(CONTROL_TIMEOUT_MS * CONTROL_ATTEMPTS);
    await outcome;
    expect(seen.parts).toEqual([]);
  });

  it("abort during a hung part rejects at once (closing / cancelling the flow)", async () => {
    vi.useFakeTimers();
    const { deps, seen } = counting(DEMO_PART_SIZE * 2);
    deps.part = () => never();
    const ctl = new AbortController();
    const run = uploadDemoToR2(lazyFile(DEMO_PART_SIZE * 2), "p", { signal: ctl.signal }, deps);
    const outcome = expect(run).rejects.toThrow("aborted");
    await vi.advanceTimersByTimeAsync(1000);
    ctl.abort();
    await outcome;
    expect(seen.aborts).toBe(1);
  });

  it("completion whose answer was lost: the retry finds the object complete (idempotent)", async () => {
    vi.useFakeTimers();
    const bucket = new FakeR2();
    const size = DEMO_PART_SIZE + 100;
    const bytes = new Uint8Array(size);
    const mpu = await startMultipart(bucket, "k", size);
    if (mpu.complete) throw new Error("multipart expected");
    const parts = [
      await uploadPart(bucket, "k", mpu.mpuId, size, 1, bytes.subarray(0, DEMO_PART_SIZE)),
      await uploadPart(bucket, "k", mpu.mpuId, size, 2, bytes.subarray(DEMO_PART_SIZE)),
    ];
    let first = true;
    const { deps } = counting(size);
    deps.start = async () => ({
      ok: true,
      complete: false,
      mpuId: mpu.mpuId,
      partSize: DEMO_PART_SIZE,
      parts: 2,
    });
    deps.part = async ({ data }) => ({ ok: true, ...parts[Number(data.get("partNumber")) - 1]! });
    deps.complete = async ({ data }) => {
      const done = await completeMultipart(bucket, "k", data.mpuId, size, data.parts);
      if (first) {
        first = false;
        return never(); // stored, but the answer never arrives
      }
      return { ok: true, ...done };
    };
    const run = uploadDemoToR2(lazyFile(size), "k", {}, deps);
    await vi.advanceTimersByTimeAsync(CONTROL_TIMEOUT_MS);
    await run;
    expect(bucket.objects.get("k")?.bytes.length).toBe(size);
  });
});
