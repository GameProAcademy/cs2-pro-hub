/**
 * VGL 5.1 / PWA Install 2.0 — browser side of the installable app. One module-level store, so
 * the state survives route changes (pages remount <AppShell>) and the `beforeinstallprompt`
 * event — which fires once, early — is captured as soon as the app's client bundle runs.
 *
 * "Installed" comes only from real signals: running standalone (display-mode or iOS
 * `navigator.standalone`), the `appinstalled` event, or `navigator.getInstalledRelatedApps()`
 * (Chromium, with `related_applications` in the manifest). localStorage only counts visits and
 * invite closes.
 */
import { useSyncExternalStore } from "react";

import {
  PWA_DISMISSED_KEY,
  PWA_DISMISS_COUNT_KEY,
  PWA_FIRST_SHOWN_KEY,
  PWA_LEGACY_INSTALLED_KEY,
  PWA_VISITS_KEY,
  detectPlatform,
  installState,
  shouldShowInvite,
  type PwaInstallState,
  type PwaPlatform,
} from "./install";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform?: string }>;
}

interface PwaState {
  ready: boolean;
  installed: boolean;
  standalone: boolean;
  canPrompt: boolean;
  /** The invite decision for this page load (computed once, not per route). */
  inviteOpen: boolean;
  platform: PwaPlatform | null;
  state: PwaInstallState;
}

let state: PwaState = {
  ready: false,
  installed: false,
  standalone: false,
  canPrompt: false,
  inviteOpen: false,
  platform: null,
  state: "unknown",
};
let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const set = (next: Partial<PwaState>) => {
  const merged = { ...state, ...next };
  state = { ...merged, state: installState(merged) };
  listeners.forEach((l) => l());
};

const read = (k: string) => {
  try {
    return globalThis.localStorage?.getItem(k) ?? null;
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    globalThis.localStorage?.setItem(k, v);
  } catch {
    /* storage unavailable (private mode): the invite simply follows the session */
  }
};
const remove = (k: string) => {
  try {
    globalThis.localStorage?.removeItem(k);
  } catch {
    /* ignore */
  }
};

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mq = (q: string) => window.matchMedia?.(q).matches === true;
  return (
    mq("(display-mode: standalone)") ||
    mq("(display-mode: window-controls-overlay)") ||
    mq("(display-mode: minimal-ui)") ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function platformNow(): PwaPlatform {
  return detectPlatform({
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    standalone: state.standalone,
    hasPrompt: deferred !== null,
  });
}

function inviteDecision(now: number = Date.now()): boolean {
  const show = shouldShowInvite({
    now,
    state: installState(state),
    visits: Number(read(PWA_VISITS_KEY)) || 0,
    dismissedAt: read(PWA_DISMISSED_KEY),
    firstShownAt: read(PWA_FIRST_SHOWN_KEY),
  });
  // The 30-day window starts the first time the invite is actually shown.
  const first = Number(read(PWA_FIRST_SHOWN_KEY));
  if (show && !(Number.isFinite(first) && first > 0 && first <= now))
    write(PWA_FIRST_SHOWN_KEY, String(now));
  return show;
}

/** Chromium: is this web app installed in this browser profile? null when the API is missing. */
async function relatedAppInstalled(): Promise<boolean | null> {
  const nav = navigator as Navigator & {
    getInstalledRelatedApps?: () => Promise<Array<{ platform: string; url?: string }>>;
  };
  if (typeof nav.getInstalledRelatedApps !== "function") return null;
  try {
    const apps = await nav.getInstalledRelatedApps();
    return apps.some((a) => a.platform === "webapp");
  } catch {
    return null;
  }
}

let started = false;
/** Idempotent: wires the listeners and registers the service worker (production only). */
export function startPwa(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  // The old "installed" flag was a guess (a click), never proof: drop it.
  remove(PWA_LEGACY_INSTALLED_KEY);
  write(PWA_VISITS_KEY, String((Number(read(PWA_VISITS_KEY)) || 0) + 1));
  const standalone = isStandalone();
  set({ ready: true, standalone, installed: standalone });
  set({ platform: platformNow() });
  set({ inviteOpen: inviteDecision() });

  if (!standalone)
    void relatedAppInstalled().then((installed) => {
      if (installed) set({ installed: true, inviteOpen: false });
    });

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // we show our own, non-blocking invite
    deferred = e as BeforeInstallPromptEvent;
    // The browser offering installation means it is NOT installed in this browser profile.
    set({ canPrompt: true, installed: false, platform: platformNow() });
    if (!state.inviteOpen) set({ inviteOpen: inviteDecision() });
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    set({ installed: true, canPrompt: false, inviteOpen: false, platform: platformNow() });
  });
  window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", (e) => {
    if (e.matches) set({ standalone: true, installed: true, inviteOpen: false });
  });

  if ("serviceWorker" in navigator && import.meta.env.PROD && window.isSecureContext) {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      /* the app works without it; installability does not depend on it */
    });
  }
}

/**
 * Opens the native dialog (only after a real click, only where the browser supports it).
 * "accepted" closes the invite, but the app counts as installed only when `appinstalled`
 * arrives: userChoice alone is not proof on every browser.
 */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  const e = deferred;
  if (!e) return "unavailable";
  try {
    await e.prompt();
    const choice = await e.userChoice;
    deferred = null; // a prompt can be used once
    set({ canPrompt: false, platform: platformNow() });
    if (choice.outcome === "accepted") set({ inviteOpen: false });
    return choice.outcome;
  } catch {
    deferred = null;
    set({ canPrompt: false, platform: platformNow() });
    return "unavailable";
  }
}

/** Closing the invite: it returns every 3 days within 30 days of the first showing (menu stays). */
export function dismissInvite(now: number = Date.now()): void {
  write(PWA_DISMISSED_KEY, String(now));
  write(PWA_DISMISS_COUNT_KEY, String((Number(read(PWA_DISMISS_COUNT_KEY)) || 0) + 1));
  set({ inviteOpen: false });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const SERVER: PwaState = { ...state };

export function usePwaInstall(): PwaState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => SERVER,
  );
}
