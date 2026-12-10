/**
 * Security Program Phase 3 — Cloudflare Turnstile widget (Free plan), explicit rendering.
 *
 * Renders nothing while no site key is configured. The token goes only to the auth server
 * (`captchaToken`) or to our server function; it is never logged or stored. Tokens are single-use:
 * callers call `reset()` after every submit.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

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

/** One widget per form. `token` is null until solved (or when Turnstile is not configured). */
export function useTurnstile(action: string) {
  const { siteKey } = useTurnstileSiteKey();
  const [token, setToken] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Callback ref: the widget is (re)rendered whenever its container mounts (forms that switch mode).
  const [holder, setHolder] = useState<HTMLDivElement | null>(null);
  const widgetId = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey || !holder) return;
    let cancelled = false;
    void loadTurnstile().then((api) => {
      if (cancelled) return;
      if (!api) {
        setFailed(true);
        return;
      }
      widgetId.current = api.render(holder, {
        sitekey: siteKey,
        action,
        appearance: "interaction-only",
        callback: (t: string) => {
          setToken(t);
          setFailed(false);
        },
        "expired-callback": () => setToken(null),
        "error-callback": () => {
          setToken(null);
          setFailed(true);
        },
      });
    });
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, action, holder]);

  const reset = useCallback(() => {
    setToken(null);
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }, []);

  const widget = siteKey ? <div ref={setHolder} data-turnstile={action} /> : null;
  return { enabled: !!siteKey, token, failed, reset, widget };
}
