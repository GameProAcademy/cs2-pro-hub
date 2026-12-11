/**
 * PX 2.0 — "Painel inicial": which panel opens right after signing in.
 *
 * The choice is a per-account display preference kept in the auth user's metadata
 * (`start_panel`), so no table or migration is needed. It NEVER grants anything: the team panel
 * is used only when the server-side team state (`getMyTeamState`, RLS + membership) says the user
 * is a member right now; otherwise the personal dashboard opens. The redirect runs once per
 * sign-in (a short-lived marker set by the login page and consumed by the first dashboard visit),
 * so it can never loop and never blocks the login.
 */
export type StartPanel = "personal" | "team";

export const START_PANEL_META_KEY = "start_panel";
const MARK_KEY = "gp.startPanel.signIn";
/** Long enough to cover the e-mail 2FA step, short enough not to surprise a later visit. */
export const START_PANEL_MARK_TTL_MS = 10 * 60_000;

/** Anything that is not exactly "team" is the safe default. */
export function readStartPanel(meta: Record<string, unknown> | null | undefined): StartPanel {
  return meta?.[START_PANEL_META_KEY] === "team" ? "team" : "personal";
}

/** Pure: where the first dashboard visit after a sign-in goes. Null = stay on /dashboard. */
export function startPanelTarget(input: { pref: StartPanel; member: boolean }): "/team" | null {
  return input.pref === "team" && input.member ? "/team" : null;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Called by the login page right after a successful password sign-in. */
export function markSignIn(now = Date.now()): void {
  try {
    storage()?.setItem(MARK_KEY, String(now));
  } catch {
    /* storage unavailable: the personal dashboard opens, which is the safe default */
  }
}

/** Reads AND removes the marker (one use only), true when it is fresh. */
export function consumeSignIn(now = Date.now()): boolean {
  const s = storage();
  if (!s) return false;
  try {
    const raw = s.getItem(MARK_KEY);
    s.removeItem(MARK_KEY);
    const at = raw ? Number(raw) : NaN;
    return Number.isFinite(at) && now - at >= 0 && now - at < START_PANEL_MARK_TTL_MS;
  } catch {
    return false;
  }
}
