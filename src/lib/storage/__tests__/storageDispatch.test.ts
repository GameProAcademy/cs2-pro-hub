import { afterEach, describe, expect, it } from "vitest";

import { publishBindings } from "../bindings.server";
import { FakeR2 } from "./fakeR2";
import {
  computeStoredDemoSha256,
  copyDemoForNewAttempt,
  deleteDemoVerified,
  demoExists,
  rawEvidenceObjectSha256,
  rawEvidenceR2Key,
  readDemoHeader,
  uploadRawEvidenceManifest,
} from "@/lib/pipeline/storage.server";

const MAGIC = [0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00];
function setup() {
  const DEMOS = new FakeR2();
  const MEDIA = new FakeR2();
  const EVIDENCE = new FakeR2();
  publishBindings({ DEMOS, MEDIA, EVIDENCE });
  return { DEMOS, EVIDENCE };
}
afterEach(() => publishBindings(null));

describe("pipeline storage on R2 (Worker runtime)", () => {
  it("demo existence, header, SHA-256 and verified deletion use the DEMOS bucket", async () => {
    const { DEMOS } = setup();
    const bytes = new Uint8Array([...MAGIC, ...new Array(100).fill(9)]);
    await DEMOS.put("u1/up1.dem", bytes);
    expect(await demoExists("u1/up1.dem")).toEqual({ size: 108 });
    expect(await demoExists("u1/none.dem")).toBeNull();
    expect(Array.from((await readDemoHeader("u1/up1.dem")) ?? [])).toEqual(MAGIC);
    const { createHash } = await import("node:crypto");
    expect(await computeStoredDemoSha256("u1/up1.dem")).toBe(
      createHash("sha256").update(bytes).digest("hex"),
    );
    expect(await deleteDemoVerified("u1/up1.dem", "u1", "up1")).toBe("DELETE_VERIFIED");
    expect(await deleteDemoVerified("u1/up1.dem", "u1", "up1")).toBe("ALREADY_ABSENT");
    await expect(computeStoredDemoSha256("u1/up1.dem")).rejects.toThrow();
  });
  it("deletion refuses a path that is not the owner's", async () => {
    setup();
    await expect(deleteDemoVerified("u2/up1.dem", "u1", "up1")).rejects.toMatchObject({
      code: "CLEANUP_ERROR",
      detail: "PATH_OWNERSHIP_MISMATCH",
    });
  });
  it("copy for a new attempt stays in the owner's folder and verifies size", async () => {
    const { DEMOS } = setup();
    await DEMOS.put("u1/a.dem", new Uint8Array(50));
    expect(
      await copyDemoForNewAttempt({
        userId: "u1",
        sourcePath: "u1/a.dem",
        sourceUploadId: "a",
        destinationPath: "u1/b.dem",
        destinationUploadId: "b",
        expectedSize: 50,
      }),
    ).toBe("COPIED");
    expect(DEMOS.objects.has("u1/a.dem")).toBe(true);
    expect(DEMOS.objects.get("u1/b.dem")?.bytes.length).toBe(50);
  });
  it("RAW evidence keeps the M6 layout (cs2-raw-evidence/<path>) in the EVIDENCE bucket", async () => {
    const { EVIDENCE } = setup();
    expect(rawEvidenceR2Key("u/j/attempt-1/manifest.json")).toBe(
      "cs2-raw-evidence/u/j/attempt-1/manifest.json",
    );
    await uploadRawEvidenceManifest("u/j/attempt-1/manifest.json", '{"v":1}');
    expect(EVIDENCE.objects.has("cs2-raw-evidence/u/j/attempt-1/manifest.json")).toBe(true);
    const { createHash } = await import("node:crypto");
    expect(await rawEvidenceObjectSha256("u/j/attempt-1/manifest.json")).toBe(
      createHash("sha256").update('{"v":1}').digest("hex"),
    );
  });
  it("a write failure in R2 is a persistence error", async () => {
    const { EVIDENCE } = setup();
    EVIDENCE.failNextPut = true;
    await expect(uploadRawEvidenceManifest("u/j/m.json", "{}")).rejects.toMatchObject({
      code: "PERSISTENCE_ERROR",
      detail: "simulated R2 write failure",
    });
  });
});
