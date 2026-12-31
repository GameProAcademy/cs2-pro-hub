import { afterEach, describe, expect, it } from "vitest";

import { bindAttestationRuntimeSecrets } from "./server";

const TRANSPORT_NAME = "PARSER_ATTESTATION_TRANSPORT_SECRET";
const HMAC_NAME = "PARSER_ATTESTATION_HMAC_SECRET";
const originalTransport = process.env[TRANSPORT_NAME];
const originalHmac = process.env[HMAC_NAME];

afterEach(() => {
  if (originalTransport === undefined) delete process.env[TRANSPORT_NAME];
  else process.env[TRANSPORT_NAME] = originalTransport;
  if (originalHmac === undefined) delete process.env[HMAC_NAME];
  else process.env[HMAC_NAME] = originalHmac;
});

describe("attestation runtime secret bindings", () => {
  it("copies only the two named server bindings into process.env", () => {
    bindAttestationRuntimeSecrets({
      [TRANSPORT_NAME]: "t".repeat(32),
      [HMAC_NAME]: "h".repeat(32),
      UNRELATED_SECRET: "must-not-be-copied",
    });

    expect(process.env[TRANSPORT_NAME]).toBe("t".repeat(32));
    expect(process.env[HMAC_NAME]).toBe("h".repeat(32));
    expect(process.env["UNRELATED_SECRET"]).toBeUndefined();
  });

  it("does not serialize, return, or log secret material", () => {
    const log = console.log;
    const error = console.error;
    const logs: unknown[][] = [];
    console.log = (...args: unknown[]) => logs.push(args);
    console.error = (...args: unknown[]) => logs.push(args);
    try {
      const result = bindAttestationRuntimeSecrets({
        [TRANSPORT_NAME]: "transport-material-not-for-output",
        [HMAC_NAME]: "signing-material-not-for-output",
      });
      expect(result).toBeUndefined();
      expect(logs).toEqual([]);
    } finally {
      console.log = log;
      console.error = error;
    }
  });

  it("ignores absent and non-string bindings so the route remains fail-closed", () => {
    delete process.env[TRANSPORT_NAME];
    delete process.env[HMAC_NAME];

    bindAttestationRuntimeSecrets({
      [TRANSPORT_NAME]: undefined,
      [HMAC_NAME]: { invalid: true },
    });

    expect(process.env[TRANSPORT_NAME]).toBeUndefined();
    expect(process.env[HMAC_NAME]).toBeUndefined();
  });
});

describe("Security Program Phase 8 — security headers", () => {
  it("adds anti-framing, base/object restrictions, permissions and COOP on production hosts", async () => {
    const { withSecurityHeaders } = await import("./server");
    const res = withSecurityHeaders(
      new Request("https://gamepro.network/login"),
      new Response("ok", { headers: { "content-type": "text/html" } }),
    );
    expect(res.headers.get("content-security-policy")).toBe(
      "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    );
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("permissions-policy")).toContain("camera=()");
    expect(res.headers.get("cross-origin-opener-policy")).toBe("same-origin-allow-popups");
    expect(res.headers.get("strict-transport-security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(await res.text()).toBe("ok");
  });
  it("never touches the Lovable preview host or an existing value", async () => {
    const { withSecurityHeaders } = await import("./server");
    const preview = withSecurityHeaders(
      new Request("https://id-preview--x.lovable.app/"),
      new Response("ok"),
    );
    expect(preview.headers.get("x-frame-options")).toBeNull();
    const kept = withSecurityHeaders(
      new Request("https://www.gamepro.network/"),
      new Response("ok", { headers: { "X-Frame-Options": "SAMEORIGIN" } }),
    );
    expect(kept.headers.get("x-frame-options")).toBe("SAMEORIGIN");
  });
  it("works on immutable (fetched) responses", async () => {
    const { withSecurityHeaders } = await import("./server");
    const immutable = Response.redirect("https://gamepro.network/login", 302);
    const res = withSecurityHeaders(new Request("https://gamepro.network/x"), immutable);
    expect(res.status).toBe(302);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    // The production live check reads HSTS on the redirect response of `/`.
    expect(res.headers.get("strict-transport-security")).toContain("max-age=31536000");
  });
  it("pages allow only this site's scripts, by nonce; files keep the base policy", async () => {
    const { withSecurityHeaders } = await import("./server");
    const { newCspNonce } = await import("./lib/security/cspNonce");
    const nonce = newCspNonce();
    const req = new Request("https://gamepro.network/login");
    const csp = withSecurityHeaders(
      req,
      new Response("ok", { headers: { "content-type": "text/html; charset=utf-8" } }),
      nonce,
    ).headers.get("content-security-policy");
    const scripts = csp?.split("; ").find((d) => d.startsWith("script-src "));
    expect(scripts).toContain(`'nonce-${nonce}'`);
    expect(scripts).not.toMatch(/unsafe-inline|'unsafe-eval'|\*|data:/);
    expect(csp).toContain("script-src-attr 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    const js = withSecurityHeaders(
      req,
      new Response("ok", { headers: { "content-type": "text/javascript" } }),
      nonce,
    ).headers.get("content-security-policy");
    expect(js).not.toContain("script-src");
    expect(newCspNonce()).not.toBe(nonce);
  });
  it("replaces a nonce sent by the visitor", async () => {
    const { CSP_NONCE_HEADER, NONCE_RE, newCspNonce, withCspNonce } =
      await import("./lib/security/cspNonce");
    const nonce = newCspNonce();
    expect(nonce).toMatch(NONCE_RE);
    const req = withCspNonce(
      new Request("https://gamepro.network/", {
        headers: { [CSP_NONCE_HEADER]: "attacker", cookie: "a=1" },
      }),
      nonce,
    );
    expect(req.headers.get(CSP_NONCE_HEADER)).toBe(nonce);
    expect(req.headers.get("cookie")).toBe("a=1");
  });
  it("the error page works without inline handlers", async () => {
    const { renderErrorPage } = await import("./lib/error-page");
    expect(renderErrorPage()).not.toMatch(/\son\w+=|<script/);
  });
});
