/**
 * GamePro ID (id.gamepro.gg) — single sign-on for every GamePro product (ADR-0012 in gamepro-core).
 *
 * Supabase Auth talks to the GamePro ID through the Custom OIDC Provider `custom:gamepro`
 * (code + PKCE, exact redirect). Existing accounts were linked by issuer + subject
 * (`auth.identities.provider_id` = GamePro ID `sub`), never by e-mail.
 */
export const GAMEPRO_ID_ISSUER = "https://id.gamepro.gg";
/** OIDC client of this product at the GamePro ID. */
export const GAMEPRO_ID_CLIENT_ID = "cs2pro";
/** Supabase provider identifier (custom providers must start with `custom:`). */
export const GAMEPRO_ID_PROVIDER = "custom:gamepro";
/** Where the GamePro ID sends the browser after a global sign-out (registered on the client). */
export const GAMEPRO_ID_POST_LOGOUT = "https://gamepro.network/";

/** RP-initiated logout at the GamePro ID: ends the global session and notifies every product. */
export function gameproLogoutUrl(): string {
  const url = new URL("/oauth/logout", GAMEPRO_ID_ISSUER);
  url.searchParams.set("client_id", GAMEPRO_ID_CLIENT_ID);
  url.searchParams.set("post_logout_redirect_uri", GAMEPRO_ID_POST_LOGOUT);
  return url.toString();
}

/** OIDC errors that mean "no GamePro ID session" during a silent (prompt=none) attempt. */
const SILENT_MISS = new Set([
  "login_required",
  "interaction_required",
  "consent_required",
  "account_selection_required",
]);

export type CallbackOutcome = { kind: "ok" } | { kind: "silent_miss" } | { kind: "error" };

/** Reads the OAuth result that Supabase put in the callback URL (query or fragment). */
export function readCallbackOutcome(search: string, hash: string): CallbackOutcome {
  const params = new URLSearchParams(search);
  const frag = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);
  const error = params.get("error") ?? frag.get("error");
  const code = params.get("error_code") ?? frag.get("error_code") ?? "";
  const description = (params.get("error_description") ?? frag.get("error_description") ?? "")
    .toLowerCase()
    .replace(/\s+/g, "_");
  if (!error) return { kind: "ok" };
  for (const miss of SILENT_MISS) {
    if (error === miss || code === miss || description.includes(miss))
      return { kind: "silent_miss" };
  }
  return { kind: "error" };
}

const SILENT_KEY = "gp_sso_silent_tried";

/** One silent attempt per browser tab session (never a redirect loop). */
/** Only on the real site: staging, local builds and E2E runs never jump to the production GamePro ID. */
export function silentAttemptAllowed(
  storage: Pick<Storage, "getItem"> | null,
  origin: string = typeof window === "undefined" ? "" : window.location.origin,
): boolean {
  if (origin !== "https://gamepro.network") return false;
  try {
    return !!storage && storage.getItem(SILENT_KEY) !== "1";
  } catch {
    return false;
  }
}

export function markSilentAttempt(storage: Pick<Storage, "setItem"> | null): void {
  try {
    storage?.setItem(SILENT_KEY, "1");
  } catch {
    // Storage blocked: the silent attempt is simply not repeated in this page.
  }
}

const SIGNING_OUT_KEY = "gp_signing_out";
const SIGNING_OUT_WINDOW_MS = 60_000;

/** Marks a global sign-out in progress: /login must not start a new GamePro ID sign-in meanwhile. */
export function markSigningOut(storage: Pick<Storage, "setItem"> | null, now = Date.now()): void {
  try {
    storage?.setItem(SIGNING_OUT_KEY, String(now));
  } catch {
    // Storage blocked: the sign-out still leaves the page right away.
  }
}

export function signingOut(storage: Pick<Storage, "getItem"> | null, now = Date.now()): boolean {
  try {
    const at = Number(storage?.getItem(SIGNING_OUT_KEY) ?? "");
    return Number.isFinite(at) && at > 0 && now - at < SIGNING_OUT_WINDOW_MS;
  } catch {
    return false;
  }
}

const STATE_RETRY_KEY = "gp_state_retry";

/**
 * Supabase gives about 5 minutes between "Entrar" and the way back. Whoever takes longer at the
 * GamePro ID (FACEIT, creating the account) comes back with `bad_oauth_state` — but is already
 * signed in at the GamePro ID, so one new attempt finishes at once. Once per tab, never a loop.
 */
export function shouldRetryExpiredState(
  search: string,
  storage: Pick<Storage, "getItem" | "setItem"> | null,
): boolean {
  if (new URLSearchParams(search).get("error_code") !== "bad_oauth_state") return false;
  try {
    if (!storage || storage.getItem(STATE_RETRY_KEY) === "1") return false;
    storage.setItem(STATE_RETRY_KEY, "1");
    return true;
  } catch {
    return false;
  }
}
