import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  auditCredentials,
  credentialFingerprint,
  duplicateFingerprints,
  probeCredentials,
} from "../credentialAudit.server";

const SECRET = "sk-or-v1-0123456789abcdef0123456789abcdef";

afterEach(() => vi.unstubAllGlobals());

describe("W6 — credential fingerprints", () => {
  it("is SHA-256 over the versioned prefix, 16 hex, identical to the owner's local script", async () => {
    const expected = createHash("sha256")
      .update(`gamepro-fp-v1:${SECRET}`)
      .digest("hex")
      .slice(0, 16);
    expect(await credentialFingerprint(SECRET)).toBe(expected);
    const cliPath = "../../../../scripts/ops/credential-fingerprint.mjs";
    const cli = (await import(/* @vite-ignore */ cliPath)) as {
      fingerprint: (v: string) => string;
    };
    expect(cli.fingerprint(SECRET)).toBe(expected);
  });

  it("the report never contains a value", async () => {
    const report = await auditCredentials({
      OPENROUTER_API_KEY: SECRET,
      FACEIT_DATA_API_KEY: "faceit-data-key-value-123456",
      SENDER_API_TOKEN: "  sender-token-value-987654  ",
    });
    const text = JSON.stringify(report);
    for (const v of [SECRET, "faceit-data-key-value-123456", "sender-token-value-987654"])
      expect(text).not.toContain(v);
    const sender = report.find((r) => r.name === "SENDER_API_TOKEN");
    expect(sender).toMatchObject({ present: true, length: 25, source: "SENDER_API_TOKEN" });
    expect(report.find((r) => r.name === "STEAM_WEB_API_KEY")).toMatchObject({
      present: false,
      fingerprint: null,
    });
  });

  it("FACEIT data key follows the app's alias order (FACEIT_API_KEY wins)", async () => {
    const r = await auditCredentials({
      FACEIT_API_KEY: "a-key-aaaa",
      FACEIT_DATA_API_KEY: "b-key-bbbb",
    });
    expect(r.find((x) => x.name === "FACEIT_DATA_API_KEY")?.source).toBe("FACEIT_API_KEY");
  });

  it("flags one value reused under two credential names", async () => {
    const r = await auditCredentials({
      FACEIT_DATA_API_KEY: "same-value-1234",
      STEAM_WEB_API_KEY: "same-value-1234",
    });
    expect(duplicateFingerprints(r)).toEqual([["FACEIT_DATA_API_KEY", "STEAM_WEB_API_KEY"]]);
  });

  it("probes are GET only, report the status only, and skip missing credentials", async () => {
    const calls: Array<{ url: string; method: string | undefined }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method });
      return new Response('{"secret":"body"}', { status: url.includes("openrouter") ? 200 : 401 });
    });
    const res = await probeCredentials({
      OPENROUTER_API_KEY: SECRET,
      SENDER_API_TOKEN: "tok-123456",
    });
    expect(res["OPENROUTER_API_KEY"]).toEqual({ status: 200, outcome: "accepted" });
    expect(res["SENDER_API_TOKEN"]).toEqual({ status: 401, outcome: "rejected" });
    expect(res["STEAM_WEB_API_KEY"]).toEqual({ status: null, outcome: "skipped" });
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    expect(JSON.stringify(res)).not.toContain("body");
  });

  it("the route is behind the scheduler authentication and answers no-store", () => {
    const route = readFileSync("src/routes/api/public/ops-credential-audit.ts", "utf8");
    expect(route).toMatch(
      /authenticatePipelineCronRequest\(request\);\s*if \(unauthorized\) return unauthorized;/,
    );
    expect(route).toContain('"cache-control": "no-store"');
  });

  it("FACEIT client probe: invalid_grant = client accepted, invalid_client = rejected, body never returned", async () => {
    const { probeFaceitClient } = await import("../credentialAudit.server");
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(
        JSON.stringify({ error: "invalid_grant", access_token: "should-not-leak" }),
        { status: 400 },
      );
    });
    const ok = await probeFaceitClient("cid-123", "secret-xyz", {});
    expect(ok).toEqual({ status: 400, outcome: "accepted", oauthError: "invalid_grant" });
    expect(JSON.stringify(ok)).not.toContain("should-not-leak");
    expect(calls[0]?.url).toBe("https://api.faceit.com/auth/v1/oauth/token");
    expect(calls[0]?.init.method).toBe("POST");
    expect(String(calls[0]?.init.body)).toContain("code=gamepro-credential-audit-invalid-code");
    vi.stubGlobal(
      "fetch",
      async () => new Response(JSON.stringify({ error: "invalid_client" }), { status: 401 }),
    );
    expect((await probeFaceitClient("cid", "bad", {})).outcome).toBe("rejected");
    vi.stubGlobal("fetch", async () => new Response("<html>", { status: 500 }));
    expect(await probeFaceitClient("cid", "s", {})).toEqual({
      status: 500,
      outcome: "error",
      oauthError: undefined,
    });
  });
});
