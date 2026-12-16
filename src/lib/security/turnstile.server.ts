/**
 * Security Program Phase 3 — Cloudflare Turnstile (Free plan) server-side verification.
 *
 * Used by OUR server functions (the public support form). Sign-up, sign-in and password reset are
 * verified by the auth server itself (Lovable Cloud → Users → Settings → Advanced → CAPTCHA), which
 * receives the same widget token as `captchaToken`.
 *
 * Rules: the secret only lives in the server runtime (`TURNSTILE_SECRET_KEY`); the token is never
 * logged or stored; a used token is rejected by Cloudflare (`timeout-or-duplicate`, replay); the
 * answer's hostname and action must match; the call times out.
 */
export const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
export const TURNSTILE_TIMEOUT_MS = 5000;
/** Hostnames a valid token may have been solved on (production default). */
export const TURNSTILE_ALLOWED_HOSTNAMES = ["gamepro.network", "www.gamepro.network"] as const;

const HOSTNAME_RE =
  /^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

/**
 * Hostnames accepted for this environment. `TURNSTILE_ALLOWED_HOSTNAMES` (comma separated) replaces
 * the production default, e.g. on the staging Worker, whose widget only covers its own host. Any
 * malformed entry invalidates the override (fail closed to the production list, which a staging token
 * can never match).
 */
export function turnstileAllowedHostnames(
  raw: string | undefined = process.env["TURNSTILE_ALLOWED_HOSTNAMES"],
): readonly string[] {
  if (!raw || !raw.trim()) return TURNSTILE_ALLOWED_HOSTNAMES;
  const list = raw
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  if (list.length === 0 || list.some((h) => !HOSTNAME_RE.test(h)))
    return TURNSTILE_ALLOWED_HOSTNAMES;
  return list;
}

export type TurnstileVerdict =
  | { ok: true; mode: "verified" | "disabled" }
  | { ok: false; reason: "missing" | "invalid" }
  /** Cloudflare unreachable / timed out / 5xx: the caller applies its documented fail policy. */
  | { ok: false; reason: "unavailable" };

type Fetch = typeof fetch;

export function turnstileSecret(): string | null {
  const v = process.env["TURNSTILE_SECRET_KEY"];
  return v && v.trim() ? v.trim() : null;
}

export async function verifyTurnstileToken(
  input: { token: string | null | undefined; action: string; remoteIp?: string | null },
  deps: {
    secret?: string | null;
    fetchImpl?: Fetch;
    timeoutMs?: number;
    allowedHostnames?: readonly string[];
  } = {},
): Promise<TurnstileVerdict> {
  const secret = deps.secret === undefined ? turnstileSecret() : deps.secret;
  // Not configured yet: the protection is off (the flow keeps its other controls).
  if (!secret) return { ok: true, mode: "disabled" };
  const token = typeof input.token === "string" ? input.token.trim() : "";
  // Cloudflare tokens are at most 2048 characters.
  if (!token || token.length > 2048) return { ok: false, reason: "missing" };

  const body = new FormData();
  body.append("secret", secret);
  body.append("response", token);
  if (input.remoteIp) body.append("remoteip", input.remoteIp);
  body.append("idempotency_key", crypto.randomUUID());

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? TURNSTILE_TIMEOUT_MS);
  try {
    const res = await (deps.fetchImpl ?? fetch)(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: controller.signal,
    });
    if (res.status >= 500) return { ok: false, reason: "unavailable" };
    const out = (await res.json().catch(() => null)) as {
      success?: boolean;
      hostname?: string;
      action?: string;
      "error-codes"?: string[];
    } | null;
    if (!out) return { ok: false, reason: "unavailable" };
    if (out.success !== true) {
      const codes = out["error-codes"] ?? [];
      // Our own configuration problem / Cloudflare internal error is not the visitor's fault.
      if (codes.includes("internal-error") || codes.includes("invalid-input-secret"))
        return { ok: false, reason: "unavailable" };
      return { ok: false, reason: "invalid" };
    }
    const allowed = deps.allowedHostnames ?? turnstileAllowedHostnames();
    if (!out.hostname || !allowed.includes(out.hostname)) return { ok: false, reason: "invalid" };
    if (out.action !== input.action) return { ok: false, reason: "invalid" };
    return { ok: true, mode: "verified" };
  } catch {
    return { ok: false, reason: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}
