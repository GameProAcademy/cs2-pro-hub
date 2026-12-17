import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { evaluateStagingGate, markStagingResponse } from "./lib/stagingGate";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

const ATTESTATION_RUNTIME_SECRET_NAMES = [
  "PARSER_ATTESTATION_TRANSPORT_SECRET",
  "PARSER_ATTESTATION_HMAC_SECRET",
  "PARSER_ATTESTATION_ENDPOINT",
] as const;

/**
 * Lovable supplies custom server secrets as Worker bindings. TanStack's
 * server route reads server-only values through process.env, so copy only the
 * attestation bindings into that server environment before dispatch.
 */
export function bindAttestationRuntimeSecrets(env: unknown): void {
  if (!env || typeof env !== "object" || Array.isArray(env)) return;
  const bindings = env as Record<string, unknown>;
  for (const name of ATTESTATION_RUNTIME_SECRET_NAMES) {
    const value = bindings[name];
    if (typeof value === "string") process.env[name] = value;
  }
}

/**
 * Security Program Phase 8 — headers the platform does not already send.
 *
 * Lovable's hosting used to send HSTS (1 year, includeSubDomains), X-Content-Type-Options and
 * Referrer-Policy (verified 2026-12-10). After the cutover to the `cs2pro-web` Worker (17/12) nothing
 * sends them, so the app sends them itself, with the same HSTS policy browsers already cached.
 * Added here, on the production hosts only (the Lovable editor previews the app in an iframe on
 * its own host, which must keep working):
 *  - HSTS, `nosniff` and `strict-origin-when-cross-origin`;
 *  - framing forbidden (clickjacking): CSP `frame-ancestors 'none'` + `X-Frame-Options: DENY`;
 *  - `base-uri 'self'` and `object-src 'none'` (no script-affecting CSP: no breakage risk);
 *  - Permissions-Policy denying sensors the app never uses;
 *  - COOP `same-origin-allow-popups` (OAuth / FACEIT / Steam pop-ups keep working).
 * Existing values are never overwritten.
 */
export const PRODUCTION_HOSTS = new Set(["gamepro.network", "www.gamepro.network"]);
export const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["Strict-Transport-Security", "max-age=31536000; includeSubDomains"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Content-Security-Policy", "frame-ancestors 'none'; base-uri 'self'; object-src 'none'"],
  ["X-Frame-Options", "DENY"],
  [
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), usb=(), serial=(), hid=(), payment=(), interest-cohort=()",
  ],
  ["Cross-Origin-Opener-Policy", "same-origin-allow-popups"],
];

export function withSecurityHeaders(request: Request, response: Response): Response {
  let host = "";
  try {
    host = new URL(request.url).hostname.toLowerCase();
  } catch {
    return response;
  }
  if (!PRODUCTION_HOSTS.has(host)) return response;
  const missing = SECURITY_HEADERS.filter(([name]) => !response.headers.has(name));
  if (missing.length === 0) return response;
  try {
    for (const [name, value] of missing) response.headers.set(name, value);
    return response;
  } catch {
    // Immutable headers (a fetched response): copy once.
    const copy = new Response(response.body, response);
    for (const [name, value] of missing) copy.headers.set(name, value);
    return copy;
  }
}

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    // Staging gate first: nothing of the app (pages, assets, server functions, /api/*) runs for a
    // request that does not prove the staging token. Off unless env STAGING_GATE is set.
    let gate: Awaited<ReturnType<typeof evaluateStagingGate>>;
    try {
      gate = await evaluateStagingGate(request, env);
    } catch {
      return new Response("Staging gate error.", {
        status: 503,
        headers: { "cache-control": "no-store", "content-type": "text/plain; charset=utf-8" },
      });
    }
    if (gate.kind === "respond") return gate.response;
    try {
      bindAttestationRuntimeSecrets(env);
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      const finalResponse = withSecurityHeaders(
        request,
        await normalizeCatastrophicSsrResponse(response),
      );
      return gate.kind === "pass" ? markStagingResponse(finalResponse) : finalResponse;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
