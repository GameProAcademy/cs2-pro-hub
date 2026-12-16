import { describe, expect, it } from "vitest";

import { canonicalString, hmacHex, signedObjectUrl, signedUrlConfig } from "../signedUrls.server";

const SECRET = "s".repeat(40);
const config = {
  base: "https://gamepro-r2-gateway.site-f51.workers.dev",
  keyId: "stg",
  secret: SECRET,
};

describe("signed object URLs", () => {
  it("signs GET for demos with a bounded TTL and a verifiable HMAC", async () => {
    const now = 1_800_000_000_000;
    const url = new URL(
      await signedObjectUrl(
        { method: "GET", bucket: "demos", key: "u1/up 1.dem", ttlSeconds: 900 },
        { config, now },
      ),
    );
    expect(url.origin).toBe(config.base);
    expect(url.pathname).toBe("/v2/o/stg/demos/u1/up%201.dem");
    const exp = Number(url.searchParams.get("e"));
    expect(exp).toBe(now / 1000 + 900);
    const expected = await hmacHex(
      SECRET,
      canonicalString({ keyId: "stg", method: "GET", bucket: "demos", key: "u1/up 1.dem", exp }),
    );
    expect(url.searchParams.get("s")).toBe(expected);
    expect(url.searchParams.get("m")).toBe("GET");
    expect(url.toString()).not.toContain(SECRET);
  });
  it("caps the TTL at 15 minutes", async () => {
    const url = new URL(
      await signedObjectUrl(
        { method: "GET", bucket: "demos", key: "a/b.dem", ttlSeconds: 86_400 },
        { config, now: 0 },
      ),
    );
    expect(Number(url.searchParams.get("e"))).toBe(900);
  });
  it("demos are read-only and evidence write-only; bad keys are refused", async () => {
    await expect(
      signedObjectUrl(
        { method: "PUT", bucket: "demos", key: "a/b.dem", ttlSeconds: 60 },
        { config },
      ),
    ).rejects.toMatchObject({ code: "PARSER_CONFIG_ERROR", detail: "DEMO_URL_READ_ONLY" });
    await expect(
      signedObjectUrl(
        { method: "GET", bucket: "evidence", key: "a/b", ttlSeconds: 60 },
        { config },
      ),
    ).rejects.toMatchObject({ code: "PARSER_CONFIG_ERROR", detail: "EVIDENCE_URL_WRITE_ONLY" });
    await expect(
      signedObjectUrl({ method: "GET", bucket: "demos", key: "../x", ttlSeconds: 60 }, { config }),
    ).rejects.toThrow();
  });
  it("config fails closed (missing, http, path, unknown key id, short secret)", () => {
    const ok = {
      OBJECT_URL_BASE: config.base,
      OBJECT_URL_KEY_ID: "stg",
      OBJECT_URL_SIGNING_KEY: SECRET,
    };
    expect(signedUrlConfig(ok)).toEqual(config);
    for (const bad of [
      {},
      { ...ok, OBJECT_URL_BASE: "http://x.example" },
      { ...ok, OBJECT_URL_BASE: "https://x.example/path" },
      { ...ok, OBJECT_URL_KEY_ID: "dev" },
      { ...ok, OBJECT_URL_SIGNING_KEY: "short" },
    ])
      expect(() => signedUrlConfig(bad)).toThrow(
        expect.objectContaining({
          code: "PARSER_CONFIG_ERROR",
          detail: "SIGNED_URL_NOT_CONFIGURED",
        }),
      );
  });
  it("a staging signature does not validate as production (different key id in the signed string)", async () => {
    const a = await hmacHex(
      SECRET,
      canonicalString({ keyId: "stg", method: "GET", bucket: "demos", key: "k", exp: 1 }),
    );
    const b = await hmacHex(
      SECRET,
      canonicalString({ keyId: "prd", method: "GET", bucket: "demos", key: "k", exp: 1 }),
    );
    expect(a).not.toBe(b);
  });
});
