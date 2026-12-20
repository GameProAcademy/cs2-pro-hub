/**
 * GamePro ID back-channel logout (OIDC Back-Channel Logout 1.0). When a person signs out of any
 * GamePro product, id.gamepro.gg POSTs a signed `logout_token` here; every session of that person
 * in this product is ended (refresh tokens go with them).
 *
 * Fail-closed: the token must be an RS256 JWT signed by a key in the GamePro ID JWKS, issued by
 * https://id.gamepro.gg for this client, recent, with the back-channel logout event, a `sub` and no
 * `nonce`. The person is found by issuer + subject, never by e-mail.
 */
import { GAMEPRO_ID_CLIENT_ID, GAMEPRO_ID_ISSUER } from "./config";

export const BACKCHANNEL_EVENT = "http://schemas.openid.net/event/backchannel-logout";
const MAX_AGE_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 60;

type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
export type LogoutClaims = { sub: string; sid?: string; jti?: string };

function b64urlJson(part: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("MALFORMED");
  return parsed as Record<string, unknown>;
}

/** Pure claim checks (exported for tests). Returns the problems found; empty = valid. */
export function logoutClaimProblems(claims: Record<string, unknown>, nowSeconds: number): string[] {
  const problems: string[] = [];
  if (claims["iss"] !== GAMEPRO_ID_ISSUER) problems.push("ISSUER");
  const aud = claims["aud"];
  const audOk =
    aud === GAMEPRO_ID_CLIENT_ID || (Array.isArray(aud) && aud.includes(GAMEPRO_ID_CLIENT_ID));
  if (!audOk) problems.push("AUDIENCE");
  const iat = claims["iat"];
  if (
    typeof iat !== "number" ||
    iat > nowSeconds + CLOCK_SKEW_SECONDS ||
    nowSeconds - iat > MAX_AGE_SECONDS
  )
    problems.push("IAT");
  const exp = claims["exp"];
  if (exp !== undefined && (typeof exp !== "number" || exp < nowSeconds - CLOCK_SKEW_SECONDS))
    problems.push("EXP");
  const events = claims["events"];
  if (!events || typeof events !== "object" || !(BACKCHANNEL_EVENT in (events as object)))
    problems.push("EVENT");
  if ("nonce" in claims) problems.push("NONCE");
  if (typeof claims["sub"] !== "string" || !claims["sub"]) problems.push("SUB");
  return problems;
}

let jwksCache: { at: number; keys: Jwk[] } | null = null;

async function jwks(force: boolean, fetchImpl: typeof fetch): Promise<Jwk[]> {
  if (!force && jwksCache && Date.now() - jwksCache.at < 10 * 60_000) return jwksCache.keys;
  const res = await fetchImpl(`${GAMEPRO_ID_ISSUER}/oauth/jwks`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error("JWKS_UNAVAILABLE");
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = (body.keys ?? []).filter((k) => k.kty === "RSA" && (!k.use || k.use === "sig"));
  jwksCache = { at: Date.now(), keys };
  return keys;
}

/**
 * Checks the RS256 signature of a JWT against the GamePro ID JWKS (refreshing it once for an unknown
 * `kid`) and that its header `typ` is one of `typs` (undefined = no typ header allowed). Returns the
 * claims; the caller checks them.
 */
export async function verifyGameproJwt(
  token: string,
  typs: ReadonlyArray<string | undefined>,
  fetchImpl: typeof fetch = fetch,
): Promise<Record<string, unknown>> {
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("MALFORMED");
  const [h, p, sig] = parts as [string, string, string];
  const header = b64urlJson(h);
  if (header["alg"] !== "RS256" || typeof header["kid"] !== "string") throw new Error("ALG");
  if (!typs.includes(header["typ"] as string | undefined)) throw new Error("TYP");
  let jwk = (await jwks(false, fetchImpl)).find((k) => k.kid === header["kid"]);
  if (!jwk) jwk = (await jwks(true, fetchImpl)).find((k) => k.kid === header["kid"]);
  if (!jwk) throw new Error("KEY");
  if (!jwk.n || !jwk.e) throw new Error("KEY");
  const pub: JsonWebKey = { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true };
  const key = await crypto.subtle.importKey(
    "jwk",
    pub,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    Buffer.from(sig, "base64url"),
    new TextEncoder().encode(`${h}.${p}`),
  );
  if (!ok) throw new Error("SIGNATURE");
  return b64urlJson(p);
}

export async function verifyLogoutToken(
  token: string,
  opts: { nowSeconds?: number; fetchImpl?: typeof fetch } = {},
): Promise<LogoutClaims> {
  const claims = await verifyGameproJwt(token, [undefined, "logout+jwt", "JWT"], opts.fetchImpl);
  const problems = logoutClaimProblems(claims, opts.nowSeconds ?? Math.floor(Date.now() / 1000));
  if (problems.length) throw new Error(`CLAIMS:${problems.join(",")}`);
  return {
    sub: claims["sub"] as string,
    ...(typeof claims["sid"] === "string" ? { sid: claims["sid"] } : {}),
    ...(typeof claims["jti"] === "string" ? { jti: claims["jti"] } : {}),
  };
}

/** Test hook: forget the cached JWKS. */
export function resetJwksCache(): void {
  jwksCache = null;
}

export async function handleBackchannelLogout(request: Request): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  const type = request.headers.get("content-type") ?? "";
  if (!type.includes("application/x-www-form-urlencoded"))
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  const form = new URLSearchParams(await request.text());
  const token = form.get("logout_token") ?? "";
  if (!token || token.length > 8192)
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  let claims: LogoutClaims;
  try {
    claims = await verifyLogoutToken(token);
  } catch {
    return Response.json({ error: "invalid_request" }, { status: 400, headers });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: ids, error } = await supabaseAdmin.rpc(
    "gamepro_user_ids_by_subject" as never,
    {
      _subject: claims.sub,
    } as never,
  );
  if (error) return Response.json({ error: "temporarily_unavailable" }, { status: 503, headers });
  for (const row of (ids ?? []) as Array<{ user_id: string } | string>) {
    const userId = typeof row === "string" ? row : row.user_id;
    const { error: revokeError } = await supabaseAdmin.rpc(
      "revoke_account_sessions" as never,
      {
        _user_id: userId,
      } as never,
    );
    if (revokeError)
      return Response.json({ error: "temporarily_unavailable" }, { status: 503, headers });
  }
  // Unknown subject = nothing to end here; still a success for the GamePro ID.
  return new Response(null, { status: 200, headers });
}
