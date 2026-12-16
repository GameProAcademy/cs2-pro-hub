import { afterEach, describe, expect, it, vi } from "vitest";

// @ts-expect-error -- plain ESM module without type declarations
import { verifySignedRequest } from "../../../../ops/r2-gateway/signed.mjs";
import { publishBindings } from "../bindings.server";
import { imageMagicMatches, listMedia, putMedia, removeMedia } from "../media.server";
import {
  compatRemove,
  compatRemovePrefixR2,
  compatSignedUrl,
  compatUploadImage,
} from "../storageCompat.server";
import { FakeR2 } from "./fakeR2";

const SECRET = "k".repeat(48);
const WEBP = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38,
]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const HTML = new TextEncoder().encode("<svg onload=alert(1)></svg>");

function supabaseDbFake() {
  const calls: string[] = [];
  const from = (bucket: string) => ({
    createSignedUrl: async (p: string) => {
      calls.push(`sign:${bucket}:${p}`);
      return { data: { signedUrl: `https://supabase.example/${bucket}/${p}` }, error: null };
    },
    upload: async (p: string) => {
      calls.push(`upload:${bucket}:${p}`);
      return { data: { path: p }, error: null };
    },
    remove: async (ps: string[]) => {
      calls.push(`remove:${bucket}:${ps.join(",")}`);
      return { data: ps, error: null };
    },
  });
  return { calls, db: { storage: { from } } };
}

function r2() {
  const DEMOS = new FakeR2();
  const MEDIA = new FakeR2();
  const EVIDENCE = new FakeR2();
  publishBindings({ DEMOS, MEDIA, EVIDENCE });
  vi.stubEnv("OBJECT_URL_BASE", "https://gamepro-r2-gateway.site-f51.workers.dev");
  vi.stubEnv("OBJECT_URL_KEY_ID", "stg");
  vi.stubEnv("OBJECT_URL_SIGNING_KEY", SECRET);
  return { DEMOS, MEDIA, EVIDENCE };
}
afterEach(() => {
  publishBindings(null);
  vi.unstubAllEnvs();
});

describe("Lovable (no bindings): Supabase Storage calls are unchanged", () => {
  it("sign, upload and remove go to supabase-js with the same arguments", async () => {
    const { calls, db } = supabaseDbFake();
    expect((await compatSignedUrl(db, "avatars", "u/avatar.webp", 600)).data?.signedUrl).toContain(
      "supabase.example",
    );
    await compatUploadImage(db, "team-media", "t/logo-1.png", PNG, {
      contentType: "image/png",
      upsert: false,
      maxBytes: 100,
    });
    await compatRemove(db, "team-media", ["t/logo-1.png"]);
    expect(calls).toEqual([
      "sign:avatars:u/avatar.webp",
      "upload:team-media:t/logo-1.png",
      "remove:team-media:t/logo-1.png",
    ]);
    expect(await compatRemovePrefixR2("demos", "u")).toBeNull();
  });
});

describe("Worker (bindings): media in R2 with the old layout", () => {
  it("team media upload refuses overwrite, wrong types and HTML disguised as PNG", async () => {
    const { MEDIA } = r2();
    const { calls, db } = supabaseDbFake();
    const ok = await compatUploadImage(db, "team-media", "t1/logo-1.png", PNG, {
      contentType: "image/png",
      upsert: false,
      maxBytes: 1000,
    });
    expect(ok.error).toBeNull();
    expect(MEDIA.objects.has("team-media/t1/logo-1.png")).toBe(true);
    expect(
      (
        await compatUploadImage(db, "team-media", "t1/logo-1.png", PNG, {
          contentType: "image/png",
          upsert: false,
          maxBytes: 1000,
        })
      ).error?.message,
    ).toBe("The resource already exists");
    expect(
      (
        await compatUploadImage(db, "team-media", "t1/x.png", HTML, {
          contentType: "image/png",
          upsert: false,
          maxBytes: 1000,
        })
      ).error?.message,
    ).toBe("MEDIA_TYPE");
    expect(
      (
        await compatUploadImage(db, "team-media", "t1/x.svg", HTML, {
          contentType: "image/svg+xml",
          upsert: false,
          maxBytes: 1000,
        })
      ).error?.message,
    ).toBe("MEDIA_TYPE");
    expect(
      (
        await compatUploadImage(db, "demos", "u/a.dem", PNG, {
          contentType: "image/png",
          upsert: true,
          maxBytes: 1000,
        })
      ).error?.message,
    ).toBe("UPLOAD_NOT_ALLOWED");
    expect(calls).toEqual([]);
  });
  it("signed media URLs are GET-only, bounded and accepted by the gateway for MEDIA_STG only", async () => {
    r2();
    const { db } = supabaseDbFake();
    const res = await compatSignedUrl(db, "avatars", "u1/avatar.webp", 3600);
    const url = new URL(res.data!.signedUrl);
    expect(url.pathname).toBe("/v2/o/stg/media/avatars/u1/avatar.webp");
    const v = await verifySignedRequest(
      url,
      "GET",
      { SIGNING_KEY_STG: SECRET },
      Math.floor(Date.now() / 1000),
    );
    expect(v.ok).toBe(true);
    expect(v.route.binding).toBe("MEDIA_STG");
    expect(Number(url.searchParams.get("e")) - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(
      900,
    );
    expect(
      (
        await verifySignedRequest(
          url,
          "PUT",
          { SIGNING_KEY_STG: SECRET },
          Math.floor(Date.now() / 1000),
        )
      ).ok,
    ).toBe(false);
    expect((await compatSignedUrl(db, "demos", "u1/a.dem", 60)).error?.message).toBe(
      "SIGNED_URL_NOT_ALLOWED",
    );
  });
  it("account deletion removes only the user's prefix in each bucket", async () => {
    const { DEMOS, MEDIA, EVIDENCE } = r2();
    await DEMOS.put("u1/a.dem", "x");
    await DEMOS.put("u1/b.dem", "x");
    await DEMOS.put("u10/c.dem", "x");
    await MEDIA.put("avatars/u1/avatar.webp", WEBP);
    await MEDIA.put("avatars/u2/avatar.webp", WEBP);
    await EVIDENCE.put("cs2-raw-evidence/u1/j/attempt-1/m.json", "{}");
    await EVIDENCE.put("cs2-raw-evidence/u2/j/attempt-1/m.json", "{}");
    expect(await compatRemovePrefixR2("demos", "u1")).toBe(2);
    expect(await compatRemovePrefixR2("avatars", "u1")).toBe(1);
    expect(await compatRemovePrefixR2("cs2-raw-evidence", "u1")).toBe(1);
    expect([...DEMOS.objects.keys()]).toEqual(["u10/c.dem"]);
    expect([...MEDIA.objects.keys()]).toEqual(["avatars/u2/avatar.webp"]);
    expect([...EVIDENCE.objects.keys()]).toEqual(["cs2-raw-evidence/u2/j/attempt-1/m.json"]);
    await expect(compatRemovePrefixR2("demos", "../x")).rejects.toThrow("STORAGE_PREFIX");
    await expect(compatRemovePrefixR2("unknown-bucket", "u1")).rejects.toThrow(
      "STORAGE_BUCKET_NOT_MAPPED",
    );
  });
  it("media helpers: magic bytes, list, remove", async () => {
    const { MEDIA } = r2();
    expect(imageMagicMatches(WEBP, "image/webp")).toBe(true);
    expect(imageMagicMatches(PNG, "image/webp")).toBe(false);
    expect(imageMagicMatches(HTML, "image/png")).toBe(false);
    await putMedia("avatars", "u1/avatar.webp", WEBP, "image/webp", 1000);
    await expect(putMedia("avatars", "u1/avatar.webp", HTML, "image/webp", 1000)).rejects.toThrow(
      "MEDIA_TYPE",
    );
    await expect(putMedia("avatars", "u1/avatar.webp", WEBP, "image/webp", 5)).rejects.toThrow(
      "TOO_LARGE",
    );
    expect(await listMedia("avatars", "u1/")).toEqual(["u1/avatar.webp"]);
    expect(await removeMedia("avatars", ["u1/avatar.webp", "u1/avatar.webp"])).toBe(1);
    expect(MEDIA.objects.size).toBe(0);
  });
});
