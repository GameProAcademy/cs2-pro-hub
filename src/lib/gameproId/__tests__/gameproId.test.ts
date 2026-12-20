import { beforeEach, describe, expect, it } from "vitest";

import {
  markSigningOut,
  shouldRetryExpiredState,
  signingOut,
  gameproLogoutUrl,
  markSilentAttempt,
  readCallbackOutcome,
  silentAttemptAllowed,
} from "../config";
import {
  BACKCHANNEL_EVENT,
  logoutClaimProblems,
  resetJwksCache,
  verifyLogoutToken,
} from "../backchannel.server";

const SITE = "https://gamepro.network";

describe("GamePro ID config", () => {
  it("global logout goes to id.gamepro.gg with this client and the registered return address", () => {
    const url = new URL(gameproLogoutUrl());
    expect(url.origin).toBe("https://id.gamepro.gg");
    expect(url.pathname).toBe("/oauth/logout");
    expect(url.searchParams.get("client_id")).toBe("cs2pro");
    expect(url.searchParams.get("post_logout_redirect_uri")).toBe("https://gamepro.network/");
  });

  it("reads the callback: ok, silent miss (login_required) and real errors", () => {
    expect(readCallbackOutcome("", "#access_token=x")).toEqual({ kind: "ok" });
    expect(readCallbackOutcome("?error=login_required", "")).toEqual({ kind: "silent_miss" });
    expect(readCallbackOutcome("", "#error=server_error&error_description=login+required")).toEqual(
      { kind: "silent_miss" },
    );
    expect(readCallbackOutcome("?error=access_denied", "")).toEqual({ kind: "error" });
  });

  it("only one silent attempt per tab session; blocked storage never loops", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    expect(silentAttemptAllowed(storage, "https://cs2pro-web.site-f51.workers.dev")).toBe(false);
    expect(silentAttemptAllowed(storage, SITE)).toBe(true);
    markSilentAttempt(storage);
    expect(silentAttemptAllowed(storage, SITE)).toBe(false);
    expect(silentAttemptAllowed(null, SITE)).toBe(false);
    const throwing = {
      getItem: () => {
        throw new Error("blocked");
      },
    };
    expect(silentAttemptAllowed(throwing, SITE)).toBe(false);
  });
});

const now = 1_800_000_000;
const good = {
  iss: "https://id.gamepro.gg",
  aud: "cs2pro",
  iat: now,
  exp: now + 120,
  jti: "j1",
  sub: "5b959b15-8e9a-4d7e-b224-47b083a6f092",
  sid: "s1",
  events: { [BACKCHANNEL_EVENT]: {} },
};

describe("logout_token claims", () => {
  it("accepts a valid logout token", () => {
    expect(logoutClaimProblems(good, now)).toEqual([]);
  });
  it.each([
    [{ iss: "https://evil.example.com" }, "ISSUER"],
    [{ aud: "academy" }, "AUDIENCE"],
    [{ iat: now - 3600 }, "IAT"],
    [{ events: {} }, "EVENT"],
    [{ nonce: "n" }, "NONCE"],
    [{ sub: "" }, "SUB"],
  ])("refuses %o", (patch, problem) => {
    expect(logoutClaimProblems({ ...good, ...patch }, now)).toContain(problem);
  });
});

async function keyPair() {
  return crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
}
async function sign(priv: CryptoKey, header: object, payload: object) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const input = `${enc(header)}.${enc(payload)}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", priv, new TextEncoder().encode(input));
  return `${input}.${Buffer.from(sig).toString("base64url")}`;
}

describe("logout_token signature", () => {
  let pair: CryptoKeyPair;
  let fetchImpl: typeof fetch;
  beforeEach(async () => {
    resetJwksCache();
    pair = await keyPair();
    const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
    fetchImpl = (async () =>
      Response.json({ keys: [{ ...jwk, kid: "k1", alg: "RS256", use: "sig" }] })) as typeof fetch;
  });

  it("verifies a token signed by the GamePro ID key", async () => {
    const token = await sign(pair.privateKey, { alg: "RS256", kid: "k1", typ: "logout+jwt" }, good);
    await expect(verifyLogoutToken(token, { nowSeconds: now, fetchImpl })).resolves.toMatchObject({
      sub: good.sub,
    });
  });

  it("refuses another key, a tampered payload and alg none", async () => {
    const other = await keyPair();
    const forged = await sign(other.privateKey, { alg: "RS256", kid: "k1" }, good);
    await expect(verifyLogoutToken(forged, { nowSeconds: now, fetchImpl })).rejects.toThrow(
      "SIGNATURE",
    );
    const token = await sign(pair.privateKey, { alg: "RS256", kid: "k1" }, good);
    const [h, , s] = token.split(".");
    const tampered = `${h}.${Buffer.from(JSON.stringify({ ...good, sub: "other" })).toString("base64url")}.${s}`;
    await expect(verifyLogoutToken(tampered, { nowSeconds: now, fetchImpl })).rejects.toThrow(
      "SIGNATURE",
    );
    const none = `${Buffer.from(JSON.stringify({ alg: "none", kid: "k1" })).toString("base64url")}.${Buffer.from(JSON.stringify(good)).toString("base64url")}.`;
    await expect(verifyLogoutToken(none, { nowSeconds: now, fetchImpl })).rejects.toThrow("ALG");
  });

  it("refuses a valid signature with wrong claims", async () => {
    const token = await sign(
      pair.privateKey,
      { alg: "RS256", kid: "k1" },
      { ...good, aud: "academy" },
    );
    await expect(verifyLogoutToken(token, { nowSeconds: now, fetchImpl })).rejects.toThrow(
      "AUDIENCE",
    );
  });
});

describe("global sign-out in progress", () => {
  it("blocks a new sign-in for one minute only", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    expect(signingOut(storage, 1_000)).toBe(false);
    markSigningOut(storage, 1_000);
    expect(signingOut(storage, 30_000)).toBe(true);
    expect(signingOut(storage, 62_000)).toBe(false);
    expect(signingOut(null)).toBe(false);
  });
  it("the sign-out marks before ending the session and leaves before anyone navigates", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/auth.ts", "utf8");
    const mark = src.indexOf("markSigningOut(window.sessionStorage)");
    const end = src.indexOf("await supabase.auth.signOut();", mark);
    const leave = src.indexOf("window.location.assign(gameproLogoutUrl())", end);
    expect(mark).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(mark);
    expect(leave).toBeGreaterThan(end);
    expect(src).toContain("return new Promise<void>(() => undefined);");
    const login = readFileSync("src/routes/login.tsx", "utf8");
    expect(login).toContain("signingOut(window.sessionStorage)");
    // Back from the sign-out: the button, never an endless "signing in" screen.
    expect(login).toContain('setState("idle")');
  });
});

describe("expired OAuth state", () => {
  it("retries once per tab, only for bad_oauth_state", () => {
    const mem = new Map<string, string>();
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    };
    expect(shouldRetryExpiredState("?error=access_denied", storage)).toBe(false);
    expect(
      shouldRetryExpiredState("?error=invalid_request&error_code=bad_oauth_state", storage),
    ).toBe(true);
    expect(
      shouldRetryExpiredState("?error=invalid_request&error_code=bad_oauth_state", storage),
    ).toBe(false);
  });
});
