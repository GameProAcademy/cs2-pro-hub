/**
 * VGLX — where a successful sign-in lands.
 *
 * - An explicit `returnTo` (the page the visitor was sent away from) wins, when it is a safe
 *   in-app path. Admin pages reached that way are still gated server-side by the admin route.
 * - Otherwise the role decides: the Master Admin goes to the Command Center, every other
 *   account to the dashboard. The role comes from the server-side probe (session + active
 *   profile + `is_admin_master`), never from the e-mail or anything the client could claim.
 * - Auth pages are never a target, so the flow cannot loop back into the login.
 */
const AUTH_PATHS = ["/login", "/register", "/reset-password", "/auth/"];

export function safeReturnTo(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  // Same-origin path only: "/x", never "//host", "/\\host", a scheme or control characters.
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return null;
  if (v.length > 512 || [...v].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f))
    return null;
  const path = v.split(/[?#]/)[0]!;
  if (AUTH_PATHS.some((p) => (p.endsWith("/") ? path.startsWith(p) : path === p))) return null;
  if (path === "/") return null;
  return v;
}

export function postLoginTarget(input: {
  returnTo?: string | null | undefined;
  isAdmin: boolean;
}): string {
  const back = safeReturnTo(input.returnTo ?? null);
  if (back) return back;
  return input.isAdmin ? "/admin" : "/dashboard";
}
