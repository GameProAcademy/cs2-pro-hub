/**
 * STEAM DUAL CONNECT — the two independent ways a player brings Steam matches in, over ONE
 * verified Steam identity (OpenID SteamID64; never changeable by the player once linked):
 *
 *  1. "codes"     — Game Authentication Code + last Match Sharing Code, stored encrypted
 *                   (AES-256-GCM, server secret); the SERVER discovers new matches on a schedule
 *                   through Valve's match-history API. It cannot download demos by itself.
 *  2. "extension" — CS2 INSIGHTS Match Importer in the player's desktop browser reads his own Steam
 *                   match pages (GCPD) with his existing Steam session, downloads the replays and
 *                   sends them through the existing upload pipeline. No codes involved.
 *
 * Both write the SAME rows (`steam_discovered_matches`, UNIQUE(user_id, valve_match_id)), so a
 * match found by both is one row; the demo itself is de-duplicated again by the pipeline's SHA-256
 * and the canonical fingerprint. Pure state derivation for the UI lives here (tested).
 */

export type SteamAuthorizationStatus =
  "active" | "paused" | "invalid" | "cursor_expired" | "revoked" | null;

export type SteamCodesState = "not_configured" | "configured" | "needs_auth";

export function steamCodesState(status: SteamAuthorizationStatus): SteamCodesState {
  if (status === "active" || status === "paused") return "configured";
  if (status === "invalid" || status === "cursor_expired") return "needs_auth";
  return "not_configured";
}

export type SteamExtensionState =
  | "desktop_only"
  | "detecting"
  | "not_installed"
  | "installed"
  | "running"
  | "done"
  | "session_unavailable"
  | "error";

/** Errors the player fixes by signing in to Steam in this browser. */
const SESSION_CODES = new Set(["STEAM_LOGIN_REQUIRED", "STEAM_ID_UNKNOWN"]);

export function steamExtensionState(args: {
  /** This window cannot use the extension (phone, tablet, app window without a bridge…). */
  blocked: boolean;
  companion: unknown;
  running: boolean;
  last: null | { ok: false; code: string } | { ok: true; failed: number };
}): SteamExtensionState {
  if (args.blocked) return "desktop_only";
  if (args.companion === undefined) return "detecting";
  if (!args.companion) return "not_installed";
  if (args.running) return "running";
  if (!args.last) return "installed";
  if (!args.last.ok) return SESSION_CODES.has(args.last.code) ? "session_unavailable" : "error";
  return args.last.failed > 0 ? "error" : "done";
}
