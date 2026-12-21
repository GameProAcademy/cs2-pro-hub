import { beforeEach, describe, expect, it } from "vitest";
import { GAMEPRO_ID_CLIENT_ID, GAMEPRO_ID_ISSUER } from "../config";
import { resetJwksCache } from "../backchannel.server";
import {
  eventClaimProblems,
  handleAccountEvent,
  verifyEventToken,
  type AccountEvent,
} from "../accountEvents.server";

const now = 1_800_000_000;
const good = {
  iss: GAMEPRO_ID_ISSUER,
  aud: GAMEPRO_ID_CLIENT_ID,
  sub: "11111111-2222-4333-8444-555555555555",
  iat: now,
  exp: now + 300,
  jti: "j1",
  event: { type: "account.provision", data: { email: "a@b.c", name: "A" } },
};

async function keyPair() {
  return (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
}
async function sign(priv: CryptoKey, header: object, payload: object) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const input = `${enc(header)}.${enc(payload)}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", priv, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(sig).toString("base64url")}`;
}
const H = { alg: "RS256", kid: "k1", typ: "gamepro-event+jwt" };

describe("GamePro ID account event claims", () => {
  it("accepts a valid event", () => {
    expect(eventClaimProblems(good, now)).toEqual([]);
  });
  it("accepts entitlements.update (snapshot of access rights from GamePro Core plans)", () => {
    expect(
      eventClaimProblems(
        {
          ...good,
          event: {
            type: "entitlements.update",
            data: { version: "1766300000000000", entitlements: [{ app: "cs2pro" }] },
          },
        },
        now,
      ),
    ).toEqual([]);
  });
  it("commercial.mode (Pagamento Global) only from the Core subject; person events never with it", () => {
    const mode = {
      type: "commercial.mode",
      data: { payment_mode: "paid", version: "1797860000000000" },
    };
    expect(eventClaimProblems({ ...good, sub: "gamepro-core", event: mode }, now)).toEqual([]);
    expect(eventClaimProblems({ ...good, event: mode }, now)).toContain("SUBJECT_KIND");
    expect(eventClaimProblems({ ...good, sub: "gamepro-core" }, now)).toContain("SUBJECT_KIND");
  });

  it("refuses wrong issuer, audience, stale or future tokens, no sub and unknown events", () => {
    expect(eventClaimProblems({ ...good, iss: "https://evil" }, now)).toContain("ISSUER");
    expect(eventClaimProblems({ ...good, aud: "academy" }, now)).toContain("AUDIENCE");
    expect(eventClaimProblems({ ...good, iat: now - 3600, exp: now - 3000 }, now)).toEqual(
      expect.arrayContaining(["IAT", "EXP"]),
    );
    expect(eventClaimProblems({ ...good, exp: undefined }, now)).toContain("EXP");
    expect(eventClaimProblems({ ...good, sub: "" }, now)).toContain("SUB");
    expect(eventClaimProblems({ ...good, event: { type: "account.make_admin" } }, now)).toContain(
      "EVENT",
    );
    expect(
      eventClaimProblems({ ...good, event: { type: "account.delete", data: [1] } }, now),
    ).toContain("DATA");
  });
});

describe("GamePro ID account event signature", () => {
  let pair: CryptoKeyPair;
  let fetchImpl: typeof fetch;
  beforeEach(async () => {
    resetJwksCache();
    pair = await keyPair();
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    fetchImpl = (async () =>
      Response.json({ keys: [{ ...jwk, kid: "k1", alg: "RS256", use: "sig" }] })) as typeof fetch;
  });

  it("verifies an event signed by the GamePro ID key", async () => {
    const token = await sign(pair.privateKey, H, good);
    await expect(verifyEventToken(token, { nowSeconds: now, fetchImpl })).resolves.toEqual({
      sub: good.sub,
      type: "account.provision",
      data: { email: "a@b.c", name: "A" },
    });
  });

  it("refuses another key, a logout token passed as an event, and wrong claims", async () => {
    const other = await keyPair();
    await expect(
      verifyEventToken(await sign(other.privateKey, H, good), { nowSeconds: now, fetchImpl }),
    ).rejects.toThrow("SIGNATURE");
    await expect(
      verifyEventToken(await sign(pair.privateKey, { ...H, typ: "logout+jwt" }, good), {
        nowSeconds: now,
        fetchImpl,
      }),
    ).rejects.toThrow("TYP");
    await expect(
      verifyEventToken(await sign(pair.privateKey, H, { ...good, aud: "academy" }), {
        nowSeconds: now,
        fetchImpl,
      }),
    ).rejects.toThrow("AUDIENCE");
  });
});

describe("GamePro ID account event endpoint", () => {
  const form = (body: string) =>
    new Request("https://gamepro.network/api/public/gamepro-events", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
    });
  const ev: AccountEvent = { sub: good.sub, type: "account.deactivate", data: {} };

  it("applies a verified event and answers the result", async () => {
    const applied: AccountEvent[] = [];
    const res = await handleAccountEvent(form("event_token=x.y.z"), {
      verify: async () => ev,
      apply: async (e) => (applied.push(e), { result: "inactive" }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result: "inactive" });
    expect(applied).toEqual([ev]);
  });

  it("never applies an unverified token", async () => {
    let applied = false;
    const res = await handleAccountEvent(form("event_token=x.y.z"), {
      verify: async () => {
        throw new Error("SIGNATURE");
      },
      apply: async () => ((applied = true), { result: "x" }),
    });
    expect(res.status).toBe(401);
    expect(applied).toBe(false);
    expect((await handleAccountEvent(form(""), {})).status).toBe(400);
  });

  it("asks for a retry when the database is unavailable", async () => {
    const res = await handleAccountEvent(form("event_token=x.y.z"), {
      verify: async () => ev,
      apply: async () => null,
    });
    expect(res.status).toBe(503);
  });
});
