/**
 * W6 — external credential audit WITHOUT revealing values.
 *
 * Each credential is reduced to a fingerprint: the first 16 hex characters of
 * SHA-256("gamepro-fp-v1:" + value). It identifies a key (to compare staging with production
 * or with the provider dashboard) but cannot be used as the key nor feasibly reversed for
 * high-entropy API keys. The same function runs on the owner's machine in
 * `scripts/ops/credential-fingerprint.mjs`, so production values never have to leave it.
 *
 * Optional liveness probes make one read-only GET per provider and report only the HTTP
 * status: no body, no account data, no value.
 */

export const FINGERPRINT_PREFIX = "gamepro-fp-v1:";

/** Credential → env names accepted by the app (first set wins, as in the app's own config). */
export const AUDITED_CREDENTIALS: Record<string, readonly string[]> = {
  ANTHROPIC_API_KEY: ["ANTHROPIC_API_KEY"],
  OPENROUTER_API_KEY: ["OPENROUTER_API_KEY"],
  FACEIT_DATA_API_KEY: ["FACEIT_API_KEY", "FACEIT_DATA_API_KEY"],
  FACEIT_CLIENT_ID: ["FACEIT_CLIENT_ID"],
  FACEIT_CLIENT_SECRET: ["FACEIT_CLIENT_SECRET"],
  STEAM_WEB_API_KEY: ["STEAM_WEB_API_KEY"],
  SENDER_API_TOKEN: ["SENDER_API_TOKEN"],
};

export async function credentialFingerprint(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(FINGERPRINT_PREFIX + value);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface CredentialAuditEntry {
  name: string;
  /** Which env name supplied it (names are not secret). */
  source: string | null;
  present: boolean;
  length: number | null;
  fingerprint: string | null;
}

type Env = Record<string, string | undefined>;

function pick(env: Env, names: readonly string[]): { source: string; value: string } | null {
  for (const n of names) {
    const v = env[n]?.trim();
    if (v) return { source: n, value: v };
  }
  return null;
}

export async function auditCredentials(env: Env): Promise<CredentialAuditEntry[]> {
  const out: CredentialAuditEntry[] = [];
  for (const [name, names] of Object.entries(AUDITED_CREDENTIALS)) {
    const found = pick(env, names);
    out.push({
      name,
      source: found?.source ?? null,
      present: Boolean(found),
      length: found ? found.value.length : null,
      fingerprint: found ? await credentialFingerprint(found.value) : null,
    });
  }
  return out;
}

/** Fingerprints that appear under more than one credential name (a value reused across roles). */
export function duplicateFingerprints(entries: CredentialAuditEntry[]): string[][] {
  const by = new Map<string, string[]>();
  for (const e of entries)
    if (e.fingerprint) by.set(e.fingerprint, [...(by.get(e.fingerprint) ?? []), e.name]);
  return [...by.values()].filter((names) => names.length > 1);
}

export type ProbeResult = {
  status: number | null;
  outcome: "accepted" | "rejected" | "error" | "skipped";
  /** OAuth error code only (e.g. invalid_grant), never a body or a token. */
  oauthError?: string;
};

const PROBE_TIMEOUT_MS = 5000;

async function probe(url: string, init: RequestInit = {}): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      ...init,
      method: "GET",
      redirect: "manual",
      signal: controller.signal,
    });
    await res.body?.cancel();
    const outcome = res.ok
      ? "accepted"
      : res.status === 401 || res.status === 403
        ? "rejected"
        : "error";
    return { status: res.status, outcome };
  } catch {
    return { status: null, outcome: "error" };
  } finally {
    clearTimeout(timer);
  }
}

/** One read-only GET per provider; reports the HTTP status only. */
export async function probeCredentials(env: Env): Promise<Record<string, ProbeResult>> {
  const skip: ProbeResult = { status: null, outcome: "skipped" };
  const an = pick(env, AUDITED_CREDENTIALS["ANTHROPIC_API_KEY"] ?? []);
  const or = pick(env, AUDITED_CREDENTIALS["OPENROUTER_API_KEY"] ?? []);
  const fd = pick(env, AUDITED_CREDENTIALS["FACEIT_DATA_API_KEY"] ?? []);
  const st = pick(env, AUDITED_CREDENTIALS["STEAM_WEB_API_KEY"] ?? []);
  const se = pick(env, AUDITED_CREDENTIALS["SENDER_API_TOKEN"] ?? []);
  const bearer = (v: string) => ({ headers: { authorization: `Bearer ${v}` } });
  const [anthropic, openrouter, faceitData, steam, sender] = await Promise.all([
    // Lists models: checks the key without generating (or billing) anything.
    an
      ? probe("https://api.anthropic.com/v1/models?limit=1", {
          headers: { "x-api-key": an.value, "anthropic-version": "2023-06-01" },
        })
      : skip,
    or ? probe("https://openrouter.ai/api/v1/key", bearer(or.value)) : skip,
    fd ? probe("https://open.faceit.com/data/v4/games/cs2", bearer(fd.value)) : skip,
    st
      ? probe(
          `https://api.steampowered.com/ISteamWebAPIUtil/GetSupportedAPIList/v1/?key=${encodeURIComponent(st.value)}`,
        )
      : skip,
    se
      ? probe("https://api.sender.net/v2/groups?limit=1", {
          headers: { authorization: `Bearer ${se.value}`, accept: "application/json" },
        })
      : skip,
  ]);
  // FACEIT OAuth client: exchange a deliberately invalid code. The token endpoint answers
  // invalid_grant when it ACCEPTED the client id/secret, invalid_client when it did not.
  const cid = pick(env, AUDITED_CREDENTIALS["FACEIT_CLIENT_ID"] ?? []);
  const csec = pick(env, AUDITED_CREDENTIALS["FACEIT_CLIENT_SECRET"] ?? []);
  const faceitOauth: ProbeResult =
    cid && csec ? await probeFaceitClient(cid.value, csec.value, env) : skip;
  return {
    FACEIT_OAUTH_CLIENT: faceitOauth,
    ANTHROPIC_API_KEY: anthropic,
    OPENROUTER_API_KEY: openrouter,
    FACEIT_DATA_API_KEY: faceitData,
    STEAM_WEB_API_KEY: steam,
    SENDER_API_TOKEN: sender,
  };
}

export const FACEIT_TOKEN_URL = "https://api.faceit.com/auth/v1/oauth/token";

export async function probeFaceitClient(
  clientId: string,
  clientSecret: string,
  env: Env,
): Promise<ProbeResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: "gamepro-credential-audit-invalid-code",
      redirect_uri:
        (env["FACEIT_OAUTH_REDIRECT_URI"] ?? "").trim() ||
        "https://gamepro.network/faceit/callback",
      code_verifier: "gamepro-credential-audit-invalid-verifier-0000000000000000000000",
    });
    const res = await fetch(FACEIT_TOKEN_URL, {
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
      headers: {
        authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`,
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body,
    });
    let code = "";
    try {
      const j = (await res.json()) as Record<string, unknown>;
      const e = j["error"];
      code = typeof e === "string" && /^[a-z_]{3,40}$/.test(e) ? e : "";
    } catch {
      code = "";
    }
    const outcome: ProbeResult["outcome"] =
      code === "invalid_grant"
        ? "accepted"
        : code === "invalid_client" || res.status === 401
          ? "rejected"
          : "error";
    return code
      ? { status: res.status, outcome, oauthError: code }
      : { status: res.status, outcome };
  } catch {
    return { status: null, outcome: "error" };
  } finally {
    clearTimeout(timer);
  }
}
