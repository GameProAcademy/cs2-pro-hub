import { describe, expect, it } from "vitest";

import {
  browserAddressFor,
  classifyImportEnvironment,
  detectDeviceType,
  shouldProbeBridge,
  type EnvironmentSignals,
} from "../importEnvironment";

const UA = {
  chromeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  edgeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0",
  firefoxWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  braveLikeLinux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
  androidTablet:
    "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0 Mobile/15E148 Safari/604.1",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  samsungAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
};

function env(over: Partial<EnvironmentSignals>) {
  return classifyImportEnvironment({
    userAgent: UA.chromeWin,
    maxTouchPoints: 0,
    displayMode: "browser",
    bridge: "none",
    ...over,
  });
}

describe("import environment — compatibility matrix (§3.2)", () => {
  it("Chrome desktop, normal tab, extension answered → normal flow", () => {
    const e = env({ bridge: "ok" });
    expect(e).toMatchObject({
      deviceType: "desktop",
      browser: "chrome",
      isPWA: false,
      extensionSupported: true,
      extensionDetected: true,
      recommendedAction: "use_extension",
    });
  });
  it("Chrome desktop without an answer → install instructions (never 'installed')", () => {
    const e = env({ bridge: "none" });
    expect(e.extensionDetected).toBe(false);
    expect(e.recommendedAction).toBe("install_extension");
  });
  it("handshake still running → neutral detecting state", () => {
    expect(env({ bridge: "pending" }).recommendedAction).toBe("detecting");
  });
  it("Edge desktop is supported and detected only through the bridge", () => {
    expect(env({ userAgent: UA.edgeWin, bridge: "none" })).toMatchObject({
      browser: "edge",
      extensionSupported: true,
      recommendedAction: "install_extension",
    });
    expect(env({ userAgent: UA.edgeWin, bridge: "ok" }).recommendedAction).toBe("use_extension");
  });
  it("other desktop browsers → use Chrome or Edge; a Chromium that answers still works", () => {
    expect(env({ userAgent: UA.firefoxWin }).recommendedAction).toBe("unsupported_browser");
    expect(env({ userAgent: UA.safariMac }).recommendedAction).toBe("unsupported_browser");
    // The decision is the bridge, not the browser name.
    expect(env({ userAgent: UA.firefoxWin, bridge: "ok" }).recommendedAction).toBe("use_extension");
  });
  it("Chrome Android → continue on a computer, no bridge, never detected", () => {
    const e = env({ userAgent: UA.chromeAndroid, uaMobile: true, bridge: "ok" });
    expect(e).toMatchObject({
      deviceType: "mobile",
      extensionBridgeAvailable: false,
      extensionDetected: false,
      extensionSupported: false,
      recommendedAction: "use_computer",
    });
  });
  it("Safari iOS and Chrome iOS → continue on a computer", () => {
    expect(env({ userAgent: UA.safariIphone, maxTouchPoints: 5 }).recommendedAction).toBe(
      "use_computer",
    );
    expect(env({ userAgent: UA.chromeIphone, maxTouchPoints: 5 }).recommendedAction).toBe(
      "use_computer",
    );
  });
  it("other mobile browsers and tablets → continue on a computer", () => {
    expect(env({ userAgent: UA.samsungAndroid }).recommendedAction).toBe("use_computer");
    expect(env({ userAgent: UA.androidTablet }).deviceType).toBe("tablet");
    expect(env({ userAgent: UA.androidTablet }).recommendedAction).toBe("use_computer");
    // iPadOS asks for the desktop site: touch points give it away.
    expect(env({ userAgent: UA.ipadDesktopMode, maxTouchPoints: 5 })).toMatchObject({
      deviceType: "tablet",
      recommendedAction: "use_computer",
    });
  });
  it("installed app on a phone → app-specific 'continue on a computer'", () => {
    expect(
      env({ userAgent: UA.chromeAndroid, uaMobile: true, displayMode: "standalone" })
        .recommendedAction,
    ).toBe("use_computer_app");
    expect(
      env({
        userAgent: UA.safariIphone,
        maxTouchPoints: 5,
        displayMode: null,
        iosStandalone: true,
      }),
    ).toMatchObject({ isPWA: true, recommendedAction: "use_computer_app" });
  });
  it("installed app on desktop: never assumed broken — the bridge decides", () => {
    expect(env({ displayMode: "standalone", bridge: "ok" })).toMatchObject({
      isPWA: true,
      recommendedAction: "use_extension",
    });
    expect(env({ displayMode: "window-controls-overlay", bridge: "ok" }).recommendedAction).toBe(
      "use_extension",
    );
    expect(env({ displayMode: "standalone", bridge: "none" }).recommendedAction).toBe(
      "open_in_browser",
    );
    expect(env({ displayMode: "standalone", bridge: "pending" }).recommendedAction).toBe(
      "detecting",
    );
  });
  it("a standalone window is not assumed to be mobile", () => {
    expect(env({ displayMode: "standalone" }).deviceType).toBe("desktop");
  });
  it("Chrome on Linux desktop is supported; the name alone never claims detection", () => {
    const e = env({ userAgent: UA.braveLikeLinux, bridge: "none" });
    expect(e.extensionSupported).toBe(true);
    expect(e.extensionDetected).toBe(false);
  });
  it("only desktops probe the bridge", () => {
    expect(shouldProbeBridge(UA.chromeWin, 0)).toBe(true);
    expect(shouldProbeBridge(UA.chromeAndroid, 5, true)).toBe(false);
    expect(shouldProbeBridge(UA.safariIphone, 5)).toBe(false);
    expect(shouldProbeBridge(UA.ipadDesktopMode, 5)).toBe(false);
    expect(detectDeviceType(UA.chromeWin, 0, false)).toBe("desktop");
  });
  it("open-in-browser keeps the player's own origin and path", () => {
    expect(browserAddressFor("/connected-accounts", "https://gamepro.network")).toBe(
      "https://gamepro.network/connected-accounts",
    );
    expect(browserAddressFor("steam-import", "http://localhost:3000")).toBe(
      "http://localhost:3000/steam-import",
    );
  });
});
