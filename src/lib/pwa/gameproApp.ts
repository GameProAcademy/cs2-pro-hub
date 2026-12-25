/**
 * GamePro App — one installable app for Insights, Academy, Lobby and the GamePro ID account
 * (owner's request, 2026-12-25). It lives at https://id.gamepro.gg/app; every platform loads the
 * same script, which owns the invite (every 2 days, for 30 days from the first time, even when
 * closed), the detection of an installed app and the shortest install path of each browser.
 *
 * Here: only the menu entry (React) and the pages where the invite must wait. The former
 * "CS2 INSIGHTS" app keeps working where it is installed (manifest and service worker stay).
 */
import { useSyncExternalStore } from "react";

export const GAMEPRO_APP_SCRIPT = "https://id.gamepro.gg/assets/app.js";
/** Sign-in and account recovery steps: never interrupted by the invite. */
export const GAMEPRO_APP_SKIP = [
  "/login",
  "/register",
  "/reset-password",
  "/reactivate",
  "/mfa",
  "/auth",
  "/faceit",
  "/team/invite",
  "/unsubscribe",
];
/** While an element with this mark is on the page, the invite waits. */
export const GAMEPRO_APP_HOLD = "data-gp-app-hold";

/** available: show "Install App" · installed: hide it · inside: the entry becomes "Switch area". */
export type GameProAppState = "unknown" | "available" | "installed" | "inside";

declare global {
  interface Window {
    GameProApp?: { state: GameProAppState; act: () => Promise<void> };
  }
}

const EVENT = "gamepro-app";
const subscribe = (listener: () => void) => {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
};

export function useGameProApp(): GameProAppState {
  return useSyncExternalStore(
    subscribe,
    () => window.GameProApp?.state ?? "unknown",
    () => "unknown",
  );
}

export function openGameProApp(): void {
  void window.GameProApp?.act();
}

let registered = false;
/** Service worker of this origin (offline notice + hashed assets): production only, once. */
export function registerServiceWorker(): void {
  if (registered || typeof window === "undefined") return;
  registered = true;
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD || !window.isSecureContext) return;
  navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
    /* the site works without it */
  });
}
