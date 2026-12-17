/**
 * Staging gate — Worker-level implementation (plain JS, no deps). Same contract as
 * src/lib/stagingGate.ts (parity enforced by scripts/__tests__/staging-gate-entry.test.ts).
 *
 * Why it exists: under the nitro cloudflare-module build the Worker entry is nitro's
 * `fetch-entry.mjs`, which calls the app with the request only — `env` never reaches
 * src/server.ts, and static files never pass through it. The gate must therefore wrap nitro
 * itself (staging-gate-entry.mjs), where the real bindings are available.
 */
export const STAGING_COOKIE = "__Host-gp_staging";
export const STAGING_HEADER = "x-staging-access";
export const STAGING_PATH = "/__staging";
export const STAGING_COOKIE_MAX_AGE_SECONDS = 12 * 60 * 60;
const MIN_TOKEN_LENGTH = 32;
const MAX_TOKEN_LENGTH = 256;
const HEX64 = /^[0-9a-f]{64}$/;

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqualHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function tokenMatches(token, expectedHex) {
  if (typeof token !== "string") return false;
  if (token.length < MIN_TOKEN_LENGTH || token.length > MAX_TOKEN_LENGTH) return false;
  const digest = await sha256Hex(token);
  let matched = false;
  for (const hex of typeof expectedHex === "string" ? [expectedHex] : expectedHex) {
    if (constantTimeEqualHex(digest, hex)) matched = true;
  }
  return matched;
}

export const MAX_ACCEPTED_TOKENS = 4;
export function parseAcceptedDigests(raw) {
  if (typeof raw !== "string") return null;
  const list = raw.split(",").map((v) => v.trim().toLowerCase());
  if (list.length < 1 || list.length > MAX_ACCEPTED_TOKENS) return null;
  return list.every((v) => HEX64.test(v)) ? list : null;
}

export function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

const BASE_HEADERS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};

function plain(status, body) {
  return new Response(body, {
    status,
    headers: { ...BASE_HEADERS, "content-type": "text/plain; charset=utf-8" },
  });
}

function unlockPage(error) {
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

export async function evaluateStagingGate(request, rawEnv) {
  const env = rawEnv && typeof rawEnv === "object" && !Array.isArray(rawEnv) ? rawEnv : {};
  if (env.STAGING_GATE === undefined || env.STAGING_GATE === null || env.STAGING_GATE === "") {
    return { kind: "off" };
  }
  const expected = parseAcceptedDigests(env.STAGING_ACCESS_TOKEN_SHA256);
  if (!expected) return { kind: "respond", response: plain(503, "Staging gate misconfigured.") };

  let url;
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
    let token = null;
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
          "set-cookie": `${STAGING_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${STAGING_COOKIE_MAX_AGE_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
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

export function markStagingResponse(response) {
  try {
    response.headers.set("x-robots-tag", "noindex, nofollow");
    return response;
  } catch {
    const copy = new Response(response.body, response);
    copy.headers.set("x-robots-tag", "noindex, nofollow");
    return copy;
  }
}

/**
 * Builds the outermost Worker handler around the real app. In staging the gate must be ON:
 * a missing STAGING_GATE is a misconfiguration and answers 503 (never the app).
 */
export function createGatedWorker(app) {
  return {
    async fetch(request, env, ctx) {
      let gate;
      try {
        gate = await evaluateStagingGate(request, env);
      } catch {
        return plain(503, "Staging gate error.");
      }
      if (gate.kind === "off") return plain(503, "Staging gate is required on this Worker.");
      if (gate.kind === "respond") return gate.response;
      // W3: the nitro entry never passes env to the app; publish the bindings (R2 buckets) for it.
      globalThis.__CS2PRO_BINDINGS__ = env;
      return markStagingResponse(await app.fetch(request, env, ctx));
    },
  };
}
