/**
 * Security Program Phase 3 — Cloudflare Turnstile widget (Free plan), explicit rendering.
 *
 * Renders nothing while no site key is configured. The token goes only to the auth server
 * (`captchaToken`) or to our server function; it is never logged or stored. Tokens are single-use:
 * callers call `reset()` after every submit.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { useT } from "@/i18n";
import { getTurnstileSiteKey } from "@/lib/security/turnstile.functions";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi | null> | null = null;
function loadTurnstile(): Promise<TurnstileApi | null> {
  if (typeof window === "undefined") return Promise.resolve(null);
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise((resolve) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve(window.turnstile ?? null);
    s.onerror = () => {
      scriptPromise = null;
      resolve(null);
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export function useTurnstileSiteKey(): { siteKey: string | null; pending: boolean } {
  const q = useQuery({
    queryKey: ["security", "turnstile-site-key"],
    queryFn: () => getTurnstileSiteKey(),
    staleTime: Infinity,
    retry: 1,
  });
  return { siteKey: q.data?.siteKey ?? null, pending: q.isPending };
}

/**
 * PX 2.0 — explicit verification states. Root cause of the "Confirme a verificação anti-robô"
 * message with nothing to click: the widget runs in `interaction-only` (Managed, invisible while
 * Cloudflare checks the browser), which takes a moment to issue a token — and the token is reset
 * after every submit. A submit in that window was told to "confirm" a challenge that did not exist.
 * Now a submit WAITS for the pending check ("Verificando segurança…") and the interaction message
 * only appears when Cloudflare really asks for it (`before-interactive-callback`).
 */
export type TurnstileStatus =
  "idle" | "loading" | "pending" | "success" | "interaction_required" | "expired" | "error";

export type TurnstileOutcome =
  | { proceed: true; token: string | null }
  | {
      proceed: false;
      messageKey: "captcha.interaction" | "captcha.expired" | "captcha.timeout";
    };

/** How long a submit waits for an invisible check before giving up (ms). */
export const TURNSTILE_WAIT_MS = 15_000;

/** Pure: what a submit does right now, given the widget state. */
export function turnstileDecision(input: {
  enabled: boolean;
  status: TurnstileStatus;
  token: string | null;
  /** PX 2.0 fechamento: the site key is still being read — never send an unprotected request. */
  keyPending?: boolean;
}): "proceed" | "wait" | "interaction" | "expired" {
  if (input.keyPending) return "wait";
  if (!input.enabled) return "proceed";
  if (input.token) return "proceed";
  // Script blocked / widget error: send without a token — the auth server still decides (it
  // refuses when CAPTCHA is enforced, and that refusal has its own message).
  if (input.status === "error") return "proceed";
  if (input.status === "interaction_required") return "interaction";
  if (input.status === "expired") return "expired";
  return "wait";
}

/** One widget per form. `token` is null until solved (or when Turnstile is not configured). */
export function useTurnstile(action: string) {
  const t = useT();
  const { siteKey, pending: keyPending } = useTurnstileSiteKey();
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<TurnstileStatus>("idle");
  // Callback ref: the widget is (re)rendered whenever its container mounts (forms that switch mode).
  const [holder, setHolder] = useState<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);
  const live = useRef<{ token: string | null; status: TurnstileStatus }>({
    token: null,
    status: "idle",
  });
  const waiters = useRef(new Set<() => void>());
  // Read by a waiting submit: the site key may arrive after the click.
  const keyState = useRef({ siteKey, keyPending });
  useEffect(() => {
    keyState.current = { siteKey, keyPending };
    for (const w of waiters.current) w();
  }, [siteKey, keyPending]);

  const update = useCallback((next: { token?: string | null; status: TurnstileStatus }) => {
    live.current = {
      token: next.token === undefined ? live.current.token : next.token,
      status: next.status,
    };
    if (next.token !== undefined) setToken(next.token);
    setStatus(next.status);
    for (const w of waiters.current) w();
  }, []);

  useEffect(() => {
    if (!siteKey || !holder) return;
    let cancelled = false;
    update({ token: null, status: "loading" });
    void loadTurnstile().then((api) => {
      if (cancelled) return;
      if (!api) {
        update({ token: null, status: "error" });
        return;
      }
      update({ status: "pending" });
      widgetId.current = api.render(holder, {
        sitekey: siteKey,
        action,
        appearance: "interaction-only",
        "refresh-expired": "auto",
        callback: (t: string) => update({ token: t, status: "success" }),
        "before-interactive-callback": () => update({ status: "interaction_required" }),
        "after-interactive-callback": () => update({ status: "pending" }),
        "expired-callback": () => update({ token: null, status: "expired" }),
        "timeout-callback": () => update({ token: null, status: "expired" }),
        "unsupported-callback": () => update({ token: null, status: "error" }),
        "error-callback": () => {
          update({ token: null, status: "error" });
          return true; // handled: no console noise from the widget
        },
      });
    });
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, action, holder, update]);

  const reset = useCallback(() => {
    update({ token: null, status: widgetId.current ? "pending" : live.current.status });
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, [update]);

  /**
   * Called by a submit: resolves at once when there is a token (or nothing to verify), waits for
   * an invisible check that is still running, and never claims a challenge that is not shown.
   */
  const obtain = useCallback(
    (waitMs = TURNSTILE_WAIT_MS): Promise<TurnstileOutcome> =>
      new Promise((resolve) => {
        const timer: { id?: ReturnType<typeof setTimeout> } = {};
        const check = () => {
          const enabled = !!keyState.current.siteKey;
          const d = turnstileDecision({
            enabled,
            keyPending: keyState.current.keyPending,
            ...live.current,
          });
          if (d === "wait") return false;
          waiters.current.delete(check);
          if (timer.id) clearTimeout(timer.id);
          if (d === "proceed")
            resolve({ proceed: true, token: enabled ? live.current.token : null });
          else
            resolve({
              proceed: false,
              messageKey: d === "interaction" ? "captcha.interaction" : "captcha.expired",
            });
          return true;
        };
        if (check()) return;
        waiters.current.add(check);
        timer.id = setTimeout(() => {
          waiters.current.delete(check);
          resolve({ proceed: false, messageKey: "captcha.timeout" });
        }, waitMs);
      }),
    [],
  );

  const widget = siteKey ? (
    <div data-turnstile-wrap={action}>
      {status === "interaction_required" ? (
        // Only when Cloudflare really shows a challenge.
        <p className="mb-2 text-sm text-foreground" role="status" data-turnstile-hint>
          {t("captcha.interaction")}
        </p>
      ) : null}
      <div ref={setHolder} data-turnstile={action} data-turnstile-status={status} />
    </div>
  ) : null;
  return {
    enabled: !!siteKey,
    /** The site key is still being read: a submit must wait (no unprotected request). */
    keyPending,
    token,
    status,
    failed: status === "error",
    reset,
    obtain,
    widget,
  };
}
