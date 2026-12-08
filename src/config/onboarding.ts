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
  "/connected-accounts",
  "/upload",
  "/steam-import",
  "/notifications",
  "/admin",
] as const;

/** Is this authenticated path usable before activation? (exact path or a child of it) */
export function isSetupAllowedPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return SETUP_ALLOWED_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}
