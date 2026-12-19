/**
 * Import environment — the ONE place that decides how the "CS2 INSIGHTS — Match Importer" browser
 * extension can be offered in the current context (desktop browser, phone, installed app).
 *
 * Pure: no DOM access, tested with plain inputs. The browser-side hook lives in
 * `useImportEnvironment.ts`.
 *
 * Rules (from the product decision, see docs/match-importer/ENVIRONMENT.md):
 *  - the extension is a DESKTOP browser extension; phones and tablets never get an install or
 *    import button for it, only an instruction to continue on a computer;
 *  - the decision that the extension WORKS comes only from a real handshake over the existing
 *    page ↔ extension bridge — never from the browser name, and never from a click on "download";
 *  - an installed desktop app (standalone window) is NOT assumed incompatible: if the handshake
 *    answers there, the normal flow is shown; if it does not, the player is told to open the same
 *    address in the desktop browser where the extension is installed;
 *  - the Steam "codes" method is server-side and independent of all of this.
 */
import { detectBrowser, detectOs, type PwaBrowser, type PwaOs } from "@/lib/pwa/install";

export type DeviceType = "desktop" | "mobile" | "tablet";
export type DisplayMode = "browser" | "standalone" | "minimal-ui" | "window-controls-overlay";
/** pending = handshake not answered yet; ok = the extension answered; none = no answer. */
export type BridgeState = "pending" | "ok" | "none";

export type RecommendedAction =
  /** Handshake still running — show a neutral "checking" state, no CTA. */
  | "detecting"
  /** The extension answered in this window: normal import flow. */
  | "use_extension"
  /** Desktop Chrome/Edge without an answer: install instructions. */
  | "install_extension"
  /** Desktop installed app without an answer: open the same address in the browser. */
  | "open_in_browser"
  /** Phone/tablet browser: continue on a computer. */
  | "use_computer"
  /** Installed app on a phone/tablet: continue on a computer (app-specific wording). */
  | "use_computer_app"
  /** Desktop browser the extension is not built for (Firefox, Safari…): use Chrome or Edge. */
  | "unsupported_browser";

export interface EnvironmentSignals {
  userAgent: string;
  /** navigator.userAgentData.mobile, when the browser exposes it (Chromium). */
  uaMobile?: boolean | null;
  maxTouchPoints: number;
  /** Matched display mode, or null when no display-mode query matched. */
  displayMode: DisplayMode | null;
  /** navigator.standalone (iOS home-screen app). */
  iosStandalone?: boolean;
  bridge: BridgeState;
}

export interface ImportEnvironment {
  deviceType: DeviceType;
  os: PwaOs;
  browser: PwaBrowser;
  displayMode: DisplayMode;
  /** Running as the installed app (any non-browser display mode, or iOS home screen). */
  isPWA: boolean;
  /** The extension is built for this browser family on this device (Chrome or Edge, desktop). */
  extensionSupported: boolean;
  /** The extension answered the handshake in THIS window. */
  extensionDetected: boolean;
  /** The bridge could be tried here (false on phones/tablets: no extension API to talk to). */
  extensionBridgeAvailable: boolean;
  recommendedAction: RecommendedAction;
}

export function detectDeviceType(
  userAgent: string,
  maxTouchPoints: number,
  uaMobile?: boolean | null,
): DeviceType {
  const os = detectOs(userAgent, maxTouchPoints);
  if (os === "ipados") return "tablet";
  if (/iPhone|iPod/i.test(userAgent)) return "mobile";
  if (uaMobile === true) return "mobile";
  if (os === "android") return /Mobile/i.test(userAgent) ? "mobile" : "tablet";
  if (/Mobi|Windows Phone/i.test(userAgent)) return "mobile";
  return "desktop";
}

/** Browsers the extension package targets (Chrome Web Store / Edge add-ons, desktop). */
export function extensionTargetsBrowser(browser: PwaBrowser): boolean {
  return browser === "chrome" || browser === "edge";
}

/** Whether the page should even try the bridge (phones/tablets have no extension runtime). */
export function shouldProbeBridge(
  userAgent: string,
  maxTouchPoints: number,
  uaMobile?: boolean | null,
) {
  return detectDeviceType(userAgent, maxTouchPoints, uaMobile) === "desktop";
}

export function classifyImportEnvironment(s: EnvironmentSignals): ImportEnvironment {
  const deviceType = detectDeviceType(s.userAgent, s.maxTouchPoints, s.uaMobile);
  const os = detectOs(s.userAgent, s.maxTouchPoints);
  const browser = detectBrowser(s.userAgent);
  const displayMode: DisplayMode = s.iosStandalone ? "standalone" : (s.displayMode ?? "browser");
  const isPWA = displayMode !== "browser";
  const desktop = deviceType === "desktop";
  const extensionSupported = desktop && extensionTargetsBrowser(browser);
  const extensionBridgeAvailable = desktop;
  // A phone never "detects" the extension, whatever a page script claims.
  const extensionDetected = desktop && s.bridge === "ok";

  let recommendedAction: RecommendedAction;
  if (!desktop) recommendedAction = isPWA ? "use_computer_app" : "use_computer";
  else if (extensionDetected) recommendedAction = "use_extension";
  else if (s.bridge === "pending") recommendedAction = "detecting";
  else if (isPWA) recommendedAction = "open_in_browser";
  else if (extensionSupported) recommendedAction = "install_extension";
  else recommendedAction = "unsupported_browser";

  return {
    deviceType,
    os,
    browser,
    displayMode,
    isPWA,
    extensionSupported,
    extensionDetected,
    extensionBridgeAvailable,
    recommendedAction,
  };
}

/**
 * Address to continue in a normal desktop browser window. The same origin is used on purpose:
 * the player's session lives there, and the `www` host is not a supported entry point. Chrome and
 * Edge may keep in-scope links of an installed app inside its own window, so the UI pairs the
 * button with "copy address" and with the browser's own "Open in Chrome/Edge" menu entry.
 */
export function browserAddressFor(pathname: string, origin: string): string {
  const path = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${origin}${path}`;
}
