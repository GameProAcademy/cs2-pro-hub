import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { MAX_PART_ATTEMPTS, uploadDemoToR2, type R2UploadDeps } from "@/lib/pipeline/r2Upload";
import {
  abortMultipart,
  assertPendingRow,
  completeMultipart,
  DEMO_PART_SIZE,
  expectedPartLength,
  parseOwnedPath,
  startMultipart,
  totalParts,
  uploadErrorCode,
  uploadPart,
  type UploadRow,
} from "@/lib/pipeline/r2Upload.server";
import { FakeR2 } from "./fakeR2";

const sha = async (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

const U = "5a6c7ea3-21af-42d3-85b7-0e80df30a0b0";
const OTHER = "7a680ca4-dbb5-4506-9aea-ebcbdf5bf6e1";
const UP = "0f29a642-0589-43f1-8385-afb1555cf4aa";
const PATH = `${U}/${UP}.dem`;
const MAGIC = [0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00];

function demo(size: number): Uint8Array<ArrayBuffer> {
  const b = new Uint8Array(size);
  b.set(MAGIC, 0);
  for (let i = 8; i < size; i += 4096) b[i] = i % 251;
  return b;
}
function row(size: number, status = "pending"): UploadRow {
  return { id: UP, user_id: U, storage_path: PATH, file_size: size, status };
}

/** Wires the client uploader to the real server-side functions over an in-memory R2. */
function harness(
  bucket: FakeR2,
  size: number,
  opts: { status?: string; failParts?: Map<number, number> } = {},
) {
  const calls = { parts: 0, aborts: 0, sleeps: [] as number[] };
  const deps: R2UploadDeps = {
    start: async ({ data }) => {
      try {
        parseOwnedPath(data.storagePath, U);
        const fs = assertPendingRow(row(size, opts.status), U, data.storagePath);
        return { ok: true, ...(await startMultipart(bucket, data.storagePath, fs)) };
      } catch (e) {
        return { ok: false, error: uploadErrorCode(e) };
      }
    },
    part: async ({ data }) => {
      calls.parts += 1;
      const n = Number(data.get("partNumber"));
      const left = opts.failParts?.get(n) ?? 0;
      if (left > 0) {
        opts.failParts!.set(n, left - 1);
        throw new TypeError("network down");
      }
      try {
        const bytes = new Uint8Array(await (data.get("chunk") as Blob).arrayBuffer());
        const p = await uploadPart(
          bucket,
          String(data.get("storagePath")),
          String(data.get("mpuId")),
          size,
          n,
          bytes,
        );
        return { ok: true, partNumber: p.partNumber, etag: p.etag };
      } catch (e) {
        return { ok: false, error: uploadErrorCode(e) };
      }
    },
    complete: async ({ data }) => {
      try {
        return {
          ok: true,
          ...(await completeMultipart(bucket, data.storagePath, data.mpuId, size, data.parts)),
        };
      } catch (e) {
        return { ok: false, error: uploadErrorCode(e) };
      }
    },
    abort: async ({ data }) => {
      calls.aborts += 1;
      await abortMultipart(bucket, data.storagePath, data.mpuId);
    },
    sleep: async (ms) => {
      calls.sleeps.push(ms);
    },
  };
  return { deps, calls };
}

describe("chunked R2 demo upload — server checks", () => {
  it("only the caller's own {uid}/{upload}.dem of a pending row is accepted", () => {
    expect(parseOwnedPath(PATH, U)).toEqual({ uploadId: UP });
    for (const p of [`${OTHER}/${UP}.dem`, `${U}/${UP}.txt`, `${U}/../${UP}.dem`, `${U}/x.dem`])
      expect(() => parseOwnedPath(p, U)).toThrow();
    expect(assertPendingRow(row(100), U, PATH)).toBe(100);
    expect(() => assertPendingRow(null, U, PATH)).toThrow();
    expect(() => assertPendingRow({ ...row(100), user_id: OTHER }, U, PATH)).toThrow();
    expect(() => assertPendingRow(row(100, "processing"), U, PATH)).toThrow();
    expect(() => assertPendingRow(row(100, "processed"), U, PATH)).toThrow();
  });
  it("part layout: fixed part size except the last; numbers bounded", () => {
    const size = DEMO_PART_SIZE * 2 + 123;
    expect(totalParts(size)).toBe(3);
    expect(expectedPartLength(size, 1)).toBe(DEMO_PART_SIZE);
    expect(expectedPartLength(size, 3)).toBe(123);
    expect(() => expectedPartLength(size, 0)).toThrow();
    expect(() => expectedPartLength(size, 4)).toThrow();
  });
});

describe("chunked R2 demo upload — end to end over an in-memory R2", () => {
  it("small demo (1 part) is stored byte-identical", async () => {
    const b = new FakeR2();
    const file = demo(300_000);
    const progress: number[] = [];
    await uploadDemoToR2(
      new Blob([file]),
      PATH,
      { onProgress: (p) => progress.push(p.bytesSent) },
      harness(b, file.length).deps,
    );
    expect(await sha(b.objects.get(PATH)!.bytes)).toBe(await sha(file));
    expect(progress.at(-1)).toBe(file.length);
  });
  it("large demo (3 parts) with a network drop on part 2: only part 2 is resent", async () => {
    const b = new FakeR2();
    const file = demo(DEMO_PART_SIZE * 2 + 5000);
    const h = harness(b, file.length, { failParts: new Map([[2, 2]]) });
    await uploadDemoToR2(new Blob([file]), PATH, {}, h.deps);
    expect(b.objects.get(PATH)!.bytes.length).toBe(file.length);
    expect(await sha(b.objects.get(PATH)!.bytes)).toBe(await sha(file));
    expect(h.calls.parts).toBe(5);
    expect(h.calls.sleeps).toEqual([1000, 2000]);
    expect(b.uploads.size).toBe(0);
  });
  it("a part that keeps failing aborts the multipart upload (nothing stored)", async () => {
    const b = new FakeR2();
    const file = demo(DEMO_PART_SIZE + 10);
    const h = harness(b, file.length, { failParts: new Map([[2, 99]]) });
    await expect(uploadDemoToR2(new Blob([file]), PATH, {}, h.deps)).rejects.toThrow(
      "STORAGE_ERROR: NETWORK",
    );
    expect(h.calls.parts).toBe(1 + MAX_PART_ATTEMPTS);
    expect(h.calls.aborts).toBe(1);
    expect(b.objects.has(PATH)).toBe(false);
    expect(b.uploads.size).toBe(0);
  });
  it("a renamed non-demo is stored like before; enqueue (readDemoHeader) stays the single refusal", async () => {
    const b = new FakeR2();
    const file = new Uint8Array(1000).fill(65);
    const h = harness(b, file.length);
    await uploadDemoToR2(new Blob([file]), PATH, {}, h.deps);
    expect(h.calls.parts).toBe(1);
    expect(b.objects.get(PATH)?.bytes.slice(0, 8)).toEqual(new Uint8Array(8).fill(65));
  });
  it("an upload that is no longer pending is refused before any byte is sent", async () => {
    const b = new FakeR2();
    const h = harness(b, 1000, { status: "processing" });
    await expect(uploadDemoToR2(new Blob([demo(1000)]), PATH, {}, h.deps)).rejects.toThrow(
      "UPLOAD_NOT_PENDING",
    );
    expect(h.calls.parts).toBe(0);
  });
  it("re-sending an already stored demo (duplicate submit) completes without uploading again", async () => {
    const b = new FakeR2();
    const file = demo(5000);
    await b.put(PATH, file);
    const h = harness(b, file.length);
    await uploadDemoToR2(new Blob([file]), PATH, {}, h.deps);
    expect(h.calls.parts).toBe(0);
  });
  it("interruption (abort signal) cancels the multipart upload", async () => {
    const b = new FakeR2();
    const file = demo(DEMO_PART_SIZE + 10);
    const ctl = new AbortController();
    const h = harness(b, file.length);
    const part = h.deps.part;
    h.deps.part = async (i) => {
      const r = await part(i);
      ctl.abort();
      return r;
    };
    await expect(
      uploadDemoToR2(new Blob([file]), PATH, { signal: ctl.signal }, h.deps),
    ).rejects.toThrow("aborted");
    expect(h.calls.aborts).toBe(1);
    expect(b.objects.has(PATH)).toBe(false);
  });
  it("the browser gets the specific refusal reason (permanent vs transient)", () => {
    expect(uploadErrorCode({ code: "STORAGE_ERROR", detail: "UPLOAD_NOT_PENDING" })).toBe(
      "UPLOAD_NOT_PENDING",
    );
    expect(uploadErrorCode({ code: "INVALID_DEMO_FORMAT", detail: "NOT_A_CS2_DEMO" })).toBe(
      "INVALID_DEMO_FORMAT",
    );
    expect(uploadErrorCode({ code: "STORAGE_ERROR", detail: "r2 internal: secret path" })).toBe(
      "STORAGE_ERROR",
    );
    expect(uploadErrorCode(new Error("x"))).toBe("STORAGE_ERROR");
  });
  it("completion refuses missing parts and wrong part sizes", async () => {
    const b = new FakeR2();
    const size = DEMO_PART_SIZE + 10;
    const s = await startMultipart(b, PATH, size);
    if (s.complete) throw new Error("unexpected");
    await expect(uploadPart(b, PATH, s.mpuId, size, 2, new Uint8Array(11))).rejects.toMatchObject({
      detail: "UPLOAD_PART_SIZE",
    });
    const p1 = await uploadPart(b, PATH, s.mpuId, size, 1, demo(DEMO_PART_SIZE));
    await expect(completeMultipart(b, PATH, s.mpuId, size, [p1])).rejects.toMatchObject({
      detail: "UPLOAD_PARTS_INCOMPLETE",
    });
  });
});
