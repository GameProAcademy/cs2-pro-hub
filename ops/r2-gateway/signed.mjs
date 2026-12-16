// gamepro-r2-gateway v2 — verification of short-lived signed object URLs (pure; unit tested).
// Same canonical string as src/lib/storage/signedUrls.server.ts:
//   HMAC-SHA256(secret_of_kid, "v1\n{kid}\n{METHOD}\n{bucket}\n{key}\n{exp}") hex
export const MAX_TTL_SECONDS = 15 * 60;
// (kid, bucket) -> binding + allowed method. A kid only ever maps to its own environment's buckets.
export const ROUTES = {
  stg: {
    demos: { binding: "DEMOS_STG", method: "GET" },
    evidence: { binding: "EVIDENCE_STG", method: "PUT" },
    media: { binding: "MEDIA_STG", method: "GET" },
  },
  prd: {
    demos: { binding: "DEMOS_PRD", method: "GET" },
    evidence: { binding: "EVIDENCE", method: "PUT" },
    media: { binding: "MEDIA_PRD", method: "GET" },
  },
};
export const SECRET_NAMES = { stg: "SIGNING_KEY_STG", prd: "SIGNING_KEY_PRD" };

const enc = new TextEncoder();

export function canonical(kid, method, bucket, key, exp) {
  return ["v1", kid, method, bucket, key, String(exp)].join("\n");
}

export async function hmacHex(secret, message) {
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i += 1) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function validObjectKey(key) {
  return (
    typeof key === "string" &&
    key.length > 0 &&
    key.length <= 1024 &&
    !key.startsWith("/") &&
    !key.endsWith("/") &&
    !key.includes("//") &&
    !key.split("/").some((p) => p === "." || p === "..") &&
    !/[\u0000-\u001f\u007f\\]/.test(key)
  );
}

/**
 * Parses and verifies /v2/o/{kid}/{bucket}/{key}?m=&e=&s= . Returns {ok:true, route, key} or
 * {ok:false, status}. Never returns or logs the signature.
 */
export async function verifySignedRequest(url, method, env, nowSeconds) {
  const m = url.pathname.match(/^\/v2\/o\/(stg|prd)\/(demos|evidence|media)\/(.+)$/);
  if (!m) return { ok: false, status: 404 };
  const [, kid, bucket, rawKey] = m;
  let key;
  try {
    key = rawKey.split("/").map(decodeURIComponent).join("/");
  } catch {
    return { ok: false, status: 400 };
  }
  if (!validObjectKey(key)) return { ok: false, status: 400 };
  const route = ROUTES[kid][bucket];
  const signedMethod = url.searchParams.get("m") || "";
  const effective = method === "HEAD" ? "GET" : method;
  if (signedMethod !== route.method || effective !== route.method)
    return { ok: false, status: 405 };
  const exp = Number(url.searchParams.get("e"));
  if (!Number.isInteger(exp)) return { ok: false, status: 403 };
  if (exp <= nowSeconds) return { ok: false, status: 403, reason: "expired" };
  if (exp - nowSeconds > MAX_TTL_SECONDS) return { ok: false, status: 403 };
  const secret = env[SECRET_NAMES[kid]];
  if (typeof secret !== "string" || secret.length < 32) return { ok: false, status: 503 };
  const want = await hmacHex(secret, canonical(kid, signedMethod, bucket, key, exp));
  if (!constantTimeEqualHex(url.searchParams.get("s") || "", want))
    return { ok: false, status: 403 };
  return { ok: true, kid, bucket, key, route };
}
