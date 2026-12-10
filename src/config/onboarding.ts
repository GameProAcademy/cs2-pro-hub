/**
 * ONBOARDING & GUIDED ACADEMY 1.0 — product configuration (one place).
 *
 * - `REQUIRED_VALID_MATCHES`: unique, processed, identity-attached DEMO matches a new account
 *   needs before the full experience opens. Change it here only; the server function, the gate,
 *   the setup and the copy all read this constant.
 * - `ONBOARDING_GATE_EFFECTIVE_AT`: accounts created BEFORE this instant are grandfathered
 *   (never gated, whatever their history). It is compared with `profiles.created_at`, which
 *   players cannot change (trigger `guard_profile_role`).
 * - Route policy: what a not-yet-activated account may open. Everything else in the
 *   authenticated area is the "full experience" and redirects to /setup.
 */
export const REQUIRED_VALID_MATCHES = 3;

/** Deployment instant of the activation gate (grandfathering cutoff). */
export const ONBOARDING_GATE_EFFECTIVE_AT = "2026-12-04T04:00:00.000Z";

/** Version of the setup flow (bump when its steps change). */
export const ONBOARDING_VERSION = "onboarding-v1";

/**
 * Pages a new account can use while setting up: the setup itself, account and security, the
 * connections (Steam/FACEIT return here), the official upload and its identification step, the
 * Steam import, notifications, the Academy and administration (admins are never gated anyway).
 */
export const SETUP_ALLOWED_PATHS = [
  "/setup",
  "/academy",
  "/support",
  "/profile",
  "/settings/security",
  "/connected-accounts",
  "/upload",
  "/steam-import",
  "/notifications",
  "/admin",
] as const;

/**
 * CS2 PRO TIMES — the PLAYER area of Times is usable before activation (owner decision,
 * 2026-12-09): the Times home (player hub or roster), finding teams / comparing them, the invites
 * received, the team request and the team settings (leaving or dissolving a team, and the
 * member's own sharing preferences, must never be blocked). Team tools (matches, stats, Lab,
 * review, Team Coach, opponents, calendar, recruiting, scouting) still need the activation.
 * EXACT paths only: `/team` must not open `/team/lab` and the rest.
 */
export const SETUP_ALLOWED_EXACT_PATHS = [
  "/team",
  "/teams",
  "/teams/compare",
  "/team/invites",
  "/team/activate",
  "/team/settings",
] as const;

/** Is this authenticated path usable before activation? (exact path or a child of it) */
export function isSetupAllowedPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  if ((SETUP_ALLOWED_EXACT_PATHS as readonly string[]).includes(path)) return true;
  return SETUP_ALLOWED_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}
