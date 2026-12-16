import { afterEach, describe, expect, it } from "vitest";

import { objectBackend, publishBindings, r2Bucket } from "../bindings.server";
import {
  assertObjectKey,
  copyObjectVerified,
  deleteObjectVerified,
  headObject,
  ObjectStoreError,
  putObject,
  readRange,
  readStream,
  readText,
} from "../objectStore.server";
import { FakeR2 } from "./fakeR2";

afterEach(() => publishBindings(null));

describe("bindings registry", () => {
  it("is Supabase (Lovable) until the Worker publishes all three buckets", () => {
    expect(objectBackend()).toBe("supabase");
    publishBindings({ DEMOS: new FakeR2(), MEDIA: new FakeR2() });
    expect(objectBackend()).toBe("supabase");
    publishBindings({ DEMOS: new FakeR2(), MEDIA: new FakeR2(), EVIDENCE: new FakeR2() });
    expect(objectBackend()).toBe("r2");
  });
  it("ignores values that are not R2 buckets (e.g. a plain-text variable)", () => {
    publishBindings({ DEMOS: "cs2pro-demos", MEDIA: {}, EVIDENCE: null });
    expect(r2Bucket("DEMOS")).toBeNull();
    expect(objectBackend()).toBe("supabase");
  });
});

describe("object keys", () => {
  it("accepts owned relative keys and refuses traversal or odd forms", () => {
    expect(() => assertObjectKey("u/5a6c/123.dem")).not.toThrow();
    for (const bad of [
      "",
      "/a",
      "a/",
      "a//b",
      "../a",
      "a/../b",
      "a/./b",
      "a\\b",
      "a\u0000b",
      "x".repeat(1025),
    ])
      expect(() => assertObjectKey(bad), JSON.stringify(bad)).toThrow(ObjectStoreError);
  });
});

describe("R2 primitives", () => {
  it("put → head → range → stream → text round-trip, with verified size", async () => {
    const b = new FakeR2();
    const bytes = new Uint8Array([0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00, 1, 2, 3]);
    const info = await putObject(b, "u/1/a.dem", bytes, {
      contentType: "application/octet-stream",
    });
    expect(info.size).toBe(11);
    expect((await headObject(b, "u/1/a.dem"))?.contentType).toBe("application/octet-stream");
    expect(Array.from((await readRange(b, "u/1/a.dem", 0, 8)) ?? [])).toEqual(
      Array.from(bytes.slice(0, 8)),
    );
    const s = await readStream(b, "u/1/a.dem");
    expect(s?.size).toBe(11);
    await putObject(b, "m.json", '{"a":1}');
    expect(await readText(b, "m.json")).toBe('{"a":1}');
    expect(await headObject(b, "nope")).toBeNull();
    expect(await readRange(b, "nope", 0, 8)).toBeNull();
  });
  it("refuses an object above maxBytes before writing", async () => {
    const b = new FakeR2();
    await expect(putObject(b, "k", new Uint8Array(10), { maxBytes: 9 })).rejects.toThrow(
      "TOO_LARGE",
    );
    expect(b.objects.size).toBe(0);
  });
  it("surfaces an R2 write failure", async () => {
    const b = new FakeR2();
    b.failNextPut = true;
    await expect(putObject(b, "k", "x")).rejects.toThrow("simulated R2 write failure");
  });
  it("deletion is idempotent and proven by head", async () => {
    const b = new FakeR2();
    await putObject(b, "k", "x");
    expect(await deleteObjectVerified(b, "k")).toBe("DELETE_VERIFIED");
    expect(await deleteObjectVerified(b, "k")).toBe("ALREADY_ABSENT");
    await putObject(b, "k2", "x");
    b.deleteIsNoop = true;
    await expect(deleteObjectVerified(b, "k2")).rejects.toThrow("DELETE_NOT_VERIFIED");
  });
  it("copy keeps the source and verifies the destination size", async () => {
    const b = new FakeR2();
    await putObject(b, "u/1/a.dem", new Uint8Array(1000).fill(7));
    expect(await copyObjectVerified(b, "u/1/a.dem", "u/1/b.dem")).toEqual({ size: 1000 });
    expect((await headObject(b, "u/1/a.dem"))?.size).toBe(1000);
    await expect(copyObjectVerified(b, "u/1/a.dem", "u/1/a.dem")).rejects.toThrow(
      "COPY_PATH_COLLISION",
    );
    await expect(copyObjectVerified(b, "missing", "x")).rejects.toThrow("NOT_FOUND");
  });
});
