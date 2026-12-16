/**
 * Contract between the app signer (src/lib/storage/signedUrls.server.ts) and the gateway verifier
 * (ops/r2-gateway/signed.mjs): a URL produced by one must be accepted by the other, and nothing else.
 */
import { describe, expect, it } from "vitest";

// @ts-expect-error -- plain ESM module without type declarations
import * as gateway from "../../../../ops/r2-gateway/signed.mjs";

const { MAX_TTL_SECONDS, ROUTES, verifySignedRequest } = gateway;
import { signedObjectUrl } from "../signedUrls.server";

const STG = "a".repeat(40);
const PRD = "b".repeat(40);
const env = { SIGNING_KEY_STG: STG, SIGNING_KEY_PRD: PRD };
const base = "https://gamepro-r2-gateway.site-f51.workers.dev";
const now = 1_800_000_000;

async function sign(
  kid: "stg" | "prd",
  method: "GET" | "PUT",
  bucket: "demos" | "evidence",
  key: string,
  ttl = 900,
) {
  return new URL(
    await signedObjectUrl(
      { method, bucket, key, ttlSeconds: ttl },
      { config: { base, keyId: kid, secret: kid === "stg" ? STG : PRD }, now: now * 1000 },
    ),
  );
}

describe("gateway v2 signed URLs", () => {
  it("accepts what the app signs (GET demo, PUT evidence) and maps each kid to its own buckets", async () => {
    const g = await verifySignedRequest(
      await sign("stg", "GET", "demos", "u1/up 1.dem"),
      "GET",
      env,
      now,
    );
    expect(g).toMatchObject({ ok: true, kid: "stg", bucket: "demos", key: "u1/up 1.dem" });
    expect(g.route.binding).toBe("DEMOS_STG");
    const h = await verifySignedRequest(
      await sign("stg", "GET", "demos", "u1/a.dem"),
      "HEAD",
      env,
      now,
    );
    expect(h.ok).toBe(true);
    const p = await verifySignedRequest(
      await sign(
        "prd",
        "PUT",
        "evidence",
        "cs2-raw-evidence/u/j/attempt-1/events/chunk-000000.jsonl.gz",
      ),
      "PUT",
      env,
      now,
    );
    expect(p).toMatchObject({ ok: true, kid: "prd" });
    expect(p.route.binding).toBe("EVIDENCE");
    expect(ROUTES.stg.demos.binding).toMatch(/_STG$/);
    expect(ROUTES.stg.evidence.binding).toMatch(/_STG$/);
  });
  it("refuses tampering: other key, other bucket, other kid, other method, edited signature", async () => {
    const u = await sign("stg", "GET", "demos", "u1/a.dem");
    const otherKey = new URL(u);
    otherKey.pathname = "/v2/o/stg/demos/u2/a.dem";
    expect((await verifySignedRequest(otherKey, "GET", env, now)).status).toBe(403);
    const otherKid = new URL(u);
    otherKid.pathname = "/v2/o/prd/demos/u1/a.dem";
    expect((await verifySignedRequest(otherKid, "GET", env, now)).status).toBe(403);
    expect((await verifySignedRequest(u, "PUT", env, now)).status).toBe(405);
    expect((await verifySignedRequest(u, "DELETE", env, now)).status).toBe(405);
    const edited = new URL(u);
    edited.searchParams.set("s", "0".repeat(64));
    expect((await verifySignedRequest(edited, "GET", env, now)).status).toBe(403);
    const longer = new URL(u);
    longer.searchParams.set("e", String(Number(u.searchParams.get("e")) + 1));
    expect((await verifySignedRequest(longer, "GET", env, now)).status).toBe(403);
  });
  it("demos cannot be written and evidence cannot be read through v2", async () => {
    const wr = await sign("stg", "GET", "demos", "u1/a.dem");
    wr.searchParams.set("m", "PUT");
    expect((await verifySignedRequest(wr, "PUT", env, now)).status).toBe(405);
    const rd = await sign("stg", "PUT", "evidence", "cs2-raw-evidence/x/y.gz");
    expect((await verifySignedRequest(rd, "GET", env, now)).status).toBe(405);
  });
  it("expired URLs and TTLs above 15 minutes are refused", async () => {
    const u = await sign("stg", "GET", "demos", "u1/a.dem", 60);
    expect((await verifySignedRequest(u, "GET", env, now + 61)).reason).toBe("expired");
    const far = new URL(u);
    far.searchParams.set("e", String(now + MAX_TTL_SECONDS + 1));
    expect((await verifySignedRequest(far, "GET", env, now)).status).toBe(403);
  });
  it("a missing environment secret fails closed (503); malformed keys are refused", async () => {
    const u = await sign("prd", "GET", "demos", "u1/a.dem");
    expect((await verifySignedRequest(u, "GET", { SIGNING_KEY_STG: STG }, now)).status).toBe(503);
    const bad = new URL(`${base}/v2/o/stg/demos/u1//x.dem?m=GET&e=${now + 60}&s=${"0".repeat(64)}`);
    expect((await verifySignedRequest(bad, "GET", env, now)).status).toBe(400);
    // "%2E%2E" is normalised away by the URL parser before the gateway sees it: never a traversal.
    const dots = new URL(
      `${base}/v2/o/stg/demos/u1/%2E%2E/x.dem?m=GET&e=${now + 60}&s=${"0".repeat(64)}`,
    );
    expect(dots.pathname).toBe("/v2/o/stg/demos/x.dem");
    expect((await verifySignedRequest(dots, "GET", env, now)).status).toBe(403);
    expect(
      (await verifySignedRequest(new URL(`${base}/v2/o/dev/demos/a?m=GET`), "GET", env, now))
        .status,
    ).toBe(404);
  });
});
