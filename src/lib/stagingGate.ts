/**
 * Staging gate (infra migration W1, 2026-12-16).
 *
 * The staging copy of CS2 INSIGHTS runs on a public Cloudflare hostname against a database that holds a
 * copy of real accounts, so EVERY request — pages, assets, server functions, /api/*, uploads and
 * admin routes — must be refused unless it proves knowledge of the staging access token.
 *
 * Activation is explicit and fail-closed:
 * - env `STAGING_GATE` absent      -> gate off (production on Lovable / gamepro.network is untouched);
 * - env `STAGING_GATE` = "on"      -> gate on; if `STAGING_ACCESS_TOKEN_SHA256` is missing or not a
 *                                     64-hex digest, every request gets 503 (never open by mistake);
 * - any other value of STAGING_GATE -> treated as "on" (misconfiguration must not open the app).
 *
 * Proofs accepted (the token itself is never stored server-side; only its SHA-256):
 * - header `x-staging-access: <token>` (machine callers: scheduler, test runner);
 * - cookie `__Host-gp_staging=<token>` set by POST /__staging (HttpOnly, Secure, SameSite=Lax).
 * The token never travels in a URL. Refused requests get 404 with no app content and `noindex`.
 */

export const STAGING_COOKIE = "__Host-gp_staging";
export const STAGING_HEADER = "x-staging-access";
export const STAGING_PATH = "/__staging";
export const STAGING_COOKIE_MAX_AGE_SECONDS = 12 * 60 * 60;
const MIN_TOKEN_LENGTH = 32;
const MAX_TOKEN_LENGTH = 256;
const HEX64 = /^[0-9a-f]{64}$/;

export interface StagingGateEnv {
  STAGING_GATE?: unknown;
  STAGING_ACCESS_TOKEN_SHA256?: unknown;
}

export type GateDecision =
  { kind: "off" } | { kind: "pass" } | { kind: "respond"; response: Response };

function readEnv(env: unknown): StagingGateEnv {
  return env && typeof env === "object" && !Array.isArray(env) ? (env as StagingGateEnv) : {};
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function tokenMatches(
  token: string | null | undefined,
  expectedHex: string | readonly string[],
): Promise<boolean> {
  if (typeof token !== "string") return false;
  if (token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) return false;
  const digest = await sha256Hex(token);
  // Every accepted digest is compared (no early exit), so timing does not tell which one matched.
  let matched = false;
  for (const hex of typeof expectedHex === "string" ? [expectedHex] : expectedHex) {
    if (constantTimeEqualHex(digest, hex)) matched = true;
  }
  return matched;
}

/**
 * W6: `STAGING_ACCESS_TOKEN_SHA256` holds one digest or a comma-separated list of at most
 * MAX_ACCEPTED_TOKENS (e.g. the people's token and a scheduler's token, each revocable alone).
 * Any malformed entry rejects the whole value: the gate then answers 503 (never open).
 */
export const MAX_ACCEPTED_TOKENS = 4;
export function parseAcceptedDigests(raw: unknown): string[] | null {
  if (typeof raw !== "string") return null;
  const list = raw.split(",").map((v) => v.trim().toLowerCase());
  if (list.length < 1 || list.length > MAX_ACCEPTED_TOKENS) return null;
  return list.every((v) => HEX64.test(v)) ? list : null;
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      const raw = part.slice(i + 1).trim();
      try {
        return decodeURIComponent(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

const BASE_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

function plain(status: number, body: string): Response {
  return new Response(body, {
    status,
    headers: { ...BASE_HEADERS, "content-type": "text/plain; charset=utf-8" },
  });
}

function unlockPage(error: boolean): Response {
  const msg = error ? "<p role=alert>Token inválido.</p>" : "";
  const html = `<!doctype html><html lang=pt-BR><meta charset=utf-8><meta name=robots content="noindex,nofollow"><title>Staging</title>
<body style="font-family:system-ui;max-width:28rem;margin:4rem auto;padding:0 1rem">
<h1 style="font-size:1.2rem">Ambiente de staging restrito</h1>${msg}
<form method=post action="${STAGING_PATH}"><label>Token de acesso<br><input name=token type=password autocomplete=off required minlength=${MIN_TOKEN_LENGTH} style="width:100%"></label>
<p><button type=submit>Entrar</button></p></form></body></html>`;
  return new Response(html, {
    status: error ? 401 : 200,
    headers: { ...BASE_HEADERS, "content-type": "text/html; charset=utf-8" },
  });
}

/**
 * Decides what to do with a request before any app code runs. Never throws.
 */
export async function evaluateStagingGate(
  request: Request,
  rawEnv: unknown,
): Promise<GateDecision> {
  const env = readEnv(rawEnv);
  if (env.STAGING_GATE === undefined || env.STAGING_GATE === null || env.STAGING_GATE === "") {
    return { kind: "off" };
  }
  const expected = parseAcceptedDigests(env.STAGING_ACCESS_TOKEN_SHA256);
  if (!expected) {
    return { kind: "respond", response: plain(503, "Staging gate misconfigured.") };
  }

  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return { kind: "respond", response: plain(400, "Bad request.") };
  }

  if (url.pathname === STAGING_PATH) {
    if (request.method === "GET") return { kind: "respond", response: unlockPage(false) };
    if (request.method !== "POST")
      return { kind: "respond", response: plain(405, "Method not allowed.") };
    const len = Number(request.headers.get("content-length") ?? "0");
    if (!Number.isFinite(len) || len > 4096)
      return { kind: "respond", response: plain(413, "Too large.") };
    let token: string | null = null;
    try {
      const form = await request.formData();
      const value = form.get("token");
      token = typeof value === "string" ? value.trim() : null;
    } catch {
      token = null;
    }
    if (!(await tokenMatches(token, expected)))
      return { kind: "respond", response: unlockPage(true) };
    return {
      kind: "respond",
      response: new Response(null, {
        status: 303,
        headers: {
          ...BASE_HEADERS,
          location: "/",
          "set-cookie": `${STAGING_COOKIE}=${encodeURIComponent(token!)}; Path=/; Max-Age=${STAGING_COOKIE_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
        },
      }),
    };
  }

  const headerToken = request.headers.get(STAGING_HEADER);
  if (headerToken !== null && (await tokenMatches(headerToken, expected))) return { kind: "pass" };
  const cookieToken = readCookie(request.headers.get("cookie"), STAGING_COOKIE);
  if (cookieToken !== null && (await tokenMatches(cookieToken, expected))) return { kind: "pass" };

  return { kind: "respond", response: plain(404, "Not found.") };
}

/** Adds noindex to every gated response that the app produced. */
export function markStagingResponse(response: Response): Response {
  try {
    response.headers.set("x-robots-tag", "noindex, nofollow");
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set("x-robots-tag", "noindex, nofollow");
    return copy;
  }
}
