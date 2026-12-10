/**
 * VGL 5.1 / PWA Install 2.0 — installable app (PWA). Pure logic: platform detection, the
 * install state and the invite frequency rule. No DOM access here (tested with plain inputs).
 *
 * Installation is only ever concluded from real browser signals (running standalone, the
 * `appinstalled` event, `getInstalledRelatedApps`). A click, a prompt's `userChoice` or a value
 * in localStorage is never taken as proof (localStorage only keeps the invite frequency).
 */

export const PWA_DISMISSED_KEY = "cs2pro.pwa.inviteDismissedAt";
export const PWA_DISMISS_COUNT_KEY = "cs2pro.pwa.inviteDismissCount";
export const PWA_VISITS_KEY = "cs2pro.pwa.visits";
/** Legacy flag (VGL 5.1) that used to mean "installed"; cleared, never read as proof. */
export const PWA_LEGACY_INSTALLED_KEY = "cs2pro.pwa.installed";
const DAY = 24 * 60 * 60 * 1000;
/** After the 1st close the invite returns in 7 days, after the 2nd in 30, after the 3rd never. */
export const PWA_REMIND_AFTER_MS = [7 * DAY, 30 * DAY] as const;
/** The invite never appears on the first visit. */
export const PWA_MIN_VISITS = 2;

export type PwaOs =
  "windows" | "macos" | "android" | "ios" | "ipados" | "linux" | "chromeos" | "other";
export type PwaBrowser =
  "edge" | "chrome" | "samsung" | "opera" | "firefox" | "safari" | "in-app" | "other";
/**
 * How this device installs the app:
 *  - prompt:      the browser fired `beforeinstallprompt`; our button opens the native dialog.
 *  - ios-share:   iPhone / iPad — Share → Add to Home Screen (iOS 16.4+ in Safari, Chrome, Edge,
 *                 Firefox and Orion; older iOS only in Safari).
 *  - mac-safari:  Safari on macOS 14+ — File → Add to Dock.
 *  - chromium:    Chromium without a captured prompt — the install icon in the address bar /
 *                 browser menu → Install app.
 *  - android-menu: Android browsers without a prompt — browser menu → Install app / Add to Home.
 *  - in-app:      the built-in browser of another app (Instagram, Facebook, TikTok, LINE…), which
 *                 cannot install web apps — open the page in Chrome / Safari first.
 *  - unsupported: e.g. Firefox desktop (no web app install) — suggest Chrome or Edge.
 */
export type PwaInstallMode =
  "prompt" | "ios-share" | "mac-safari" | "chromium" | "android-menu" | "in-app" | "unsupported";

/** Conceptual install state (Prompt Mestre §5.5). */
export type PwaInstallState =
  "installed" | "installable" | "manual_install_required" | "unsupported" | "unknown";

export interface PwaEnv {
  userAgent: string;
  /** navigator.maxTouchPoints (iPadOS reports a Mac user agent with touch points). */
  maxTouchPoints: number;
  /** `display-mode: standalone` / `window-controls-overlay` or navigator.standalone (iOS). */
  standalone: boolean;
  /** A `beforeinstallprompt` event was captured and not used yet. */
  hasPrompt: boolean;
}

export interface PwaPlatform {
  os: PwaOs;
  browser: PwaBrowser;
  device: "desktop" | "mobile";
  mode: PwaInstallMode;
}

export function detectOs(ua: string, maxTouchPoints: number): PwaOs {
  if (/iPhone|iPod/i.test(ua)) return "ios";
  if (/iPad/i.test(ua)) return "ipados";
  // iPadOS 13+ asks for the desktop site and reports "Macintosh" — touch points give it away.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) return "ipados";
  if (/Android/i.test(ua)) return "android";
  if (/CrOS/i.test(ua)) return "chromeos";
  if (/Windows/i.test(ua)) return "windows";
  if (/Macintosh|Mac OS X/i.test(ua)) return "macos";
  if (/Linux/i.test(ua)) return "linux";
  return "other";
}

/** Built-in browsers of social / messaging apps (they never install web apps). */
const IN_APP =
  /FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|BytedanceWebview|Snapchat|Twitter|LinkedInApp|Pinterest|; wv\)|GSA\//i;

export function detectBrowser(ua: string): PwaBrowser {
  if (IN_APP.test(ua)) return "in-app";
  if (/Edg(e|A|iOS)?\//i.test(ua)) return "edge";
  if (/SamsungBrowser/i.test(ua)) return "samsung";
  if (/OPR\/|Opera/i.test(ua)) return "opera";
  if (/Firefox\/|FxiOS/i.test(ua)) return "firefox";
  if (/Chrome\/|CriOS|Chromium/i.test(ua)) return "chrome";
  if (/Safari\//i.test(ua)) return "safari";
  return "other";
}

export function detectPlatform(env: PwaEnv): PwaPlatform {
  const os = detectOs(env.userAgent, env.maxTouchPoints);
  const browser = detectBrowser(env.userAgent);
  const device: PwaPlatform["device"] =
    os === "ios" || os === "ipados" || os === "android" ? "mobile" : "desktop";
  let mode: PwaInstallMode;
  if (env.hasPrompt) mode = "prompt";
  else if (browser === "in-app") mode = "in-app";
  else if (os === "ios" || os === "ipados") mode = "ios-share";
  else if (os === "android") mode = "android-menu";
  else if (os === "macos" && browser === "safari") mode = "mac-safari";
  else if (browser === "chrome" || browser === "edge" || browser === "opera") mode = "chromium";
  else mode = "unsupported";
  return { os, browser, device, mode };
}

export function installState(args: {
  ready: boolean;
  installed: boolean;
  platform: PwaPlatform | null;
}): PwaInstallState {
  if (!args.ready || !args.platform) return "unknown";
  if (args.installed) return "installed";
  if (args.platform.mode === "prompt") return "installable";
  if (args.platform.mode === "unsupported") return "unsupported";
  return "manual_install_required";
}

const int = (v: string | null) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

/**
 * Whether the invite may appear now: never when installed or when this browser cannot install
 * at all; never on the first visit; after a close, again only after 7 days, then 30 days, and
 * never after the third close (the menu entry stays). Invalid stored values count as "never".
 */
export function shouldShowInvite(args: {
  now: number;
  state: PwaInstallState;
  visits: number;
  dismissedAt: string | null;
  dismissCount: string | null;
}): boolean {
  if (args.state !== "installable" && args.state !== "manual_install_required") return false;
  if (args.visits < PWA_MIN_VISITS) return false;
  const count = int(args.dismissCount);
  const at = int(args.dismissedAt);
  if (count === 0 && at === 0) return true;
  if (count >= 3) return false;
  if (at === 0 || at > args.now) return true;
  const wait = PWA_REMIND_AFTER_MS[Math.min(Math.max(count, 1), 2) - 1]!;
  return args.now - at >= wait;
}
