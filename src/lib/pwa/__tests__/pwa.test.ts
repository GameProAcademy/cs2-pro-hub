/** VGL 5.1 — Frente 1: installable app (pure rules, manifest, service worker guards, wiring). */
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  PWA_MIN_VISITS,
  PWA_INVITE_WINDOW_MS,
  PWA_REMIND_EVERY_MS,
  detectPlatform,
  installState,
  shouldShowInvite,
  type PwaEnv,
} from "@/lib/pwa/install";

const read = (p: string) => readFileSync(p, "utf8");
const env = (userAgent: string, over: Partial<PwaEnv> = {}): PwaEnv => ({
  userAgent,
  maxTouchPoints: 0,
  standalone: false,
  hasPrompt: false,
  ...over,
});

const UA = {
  chromeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  edgeWin:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0",
  firefoxWin: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
};

describe("platform detection", () => {
  it.each([
    ["chromeWin", {}, { os: "windows", browser: "chrome", device: "desktop", mode: "chromium" }],
    ["edgeWin", {}, { os: "windows", browser: "edge", device: "desktop", mode: "chromium" }],
    [
      "firefoxWin",
      {},
      { os: "windows", browser: "firefox", device: "desktop", mode: "unsupported" },
    ],
    ["safariMac", {}, { os: "macos", browser: "safari", device: "desktop", mode: "mac-safari" }],
    ["chromeMac", {}, { os: "macos", browser: "chrome", device: "desktop", mode: "chromium" }],
    [
      "chromeAndroid",
      {},
      { os: "android", browser: "chrome", device: "mobile", mode: "android-menu" },
    ],
    ["safariIphone", {}, { os: "ios", browser: "safari", device: "mobile", mode: "ios-share" }],
    ["chromeIphone", {}, { os: "ios", browser: "chrome", device: "mobile", mode: "ios-share" }],
    [
      "ipadDesktopMode",
      { maxTouchPoints: 5 },
      { os: "ipados", device: "mobile", mode: "ios-share" },
    ],
  ] as const)("%s", (key, over, expected) => {
    expect(detectPlatform(env(UA[key], over))).toMatchObject(expected);
  });

  it("a captured beforeinstallprompt wins on Chromium desktop and Android; never on iOS", () => {
    expect(detectPlatform(env(UA.chromeWin, { hasPrompt: true })).mode).toBe("prompt");
    expect(detectPlatform(env(UA.chromeAndroid, { hasPrompt: true })).mode).toBe("prompt");
    // iOS never fires the event; even a bogus flag would only be honoured if it existed.
    expect(detectPlatform(env(UA.safariIphone)).mode).toBe("ios-share");
  });
});

describe("install state (PWA Install 2.0)", () => {
  const p = (ua: string, over: Partial<PwaEnv> = {}) => detectPlatform(env(ua, over));
  it("installed only from a real signal; installable with a captured prompt; manual elsewhere", () => {
    expect(installState({ ready: false, installed: false, platform: null })).toBe("unknown");
    expect(installState({ ready: true, installed: true, platform: p(UA.chromeWin) })).toBe(
      "installed",
    );
    expect(
      installState({
        ready: true,
        installed: false,
        platform: p(UA.chromeWin, { hasPrompt: true }),
      }),
    ).toBe("installable");
    for (const ua of [UA.chromeWin, UA.safariIphone, UA.safariMac, UA.chromeAndroid])
      expect(installState({ ready: true, installed: false, platform: p(ua) })).toBe(
        "manual_install_required",
      );
    expect(installState({ ready: true, installed: false, platform: p(UA.firefoxWin) })).toBe(
      "unsupported",
    );
  });
  it("in-app browsers (Instagram, Facebook, TikTok, Android WebView) are told to open the browser", () => {
    for (const ua of [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0",
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/480.0]",
      "Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 musical_ly_2024",
    ])
      expect(p(ua).mode).toBe("in-app");
    // A captured native prompt still wins (the browser itself can install).
    expect(p(UA.chromeAndroid, { hasPrompt: true }).mode).toBe("prompt");
  });
  it("localStorage is never proof of installation", () => {
    const hook = read("src/lib/pwa/usePwaInstall.ts");
    expect(hook).not.toMatch(/read\(PWA_LEGACY_INSTALLED_KEY\)/);
    expect(hook).toContain("remove(PWA_LEGACY_INSTALLED_KEY)");
    expect(hook).toContain("getInstalledRelatedApps");
    expect(hook).toContain('addEventListener("appinstalled"');
    // userChoice "accepted" closes the banner but does not mark the app installed.
    const accept = hook.slice(hook.indexOf('choice.outcome === "accepted"'));
    expect(accept.slice(0, 80)).not.toContain("installed: true");
  });
});

describe("banner frequency", () => {
  const now = Date.UTC(2026, 11, 10, 12);
  const base = {
    now,
    state: "manual_install_required" as const,
    visits: 2,
    dismissedAt: null as string | null,
    firstShownAt: null as string | null,
  };
  it("never on the first visit; never when installed or unsupported", () => {
    expect(shouldShowInvite({ ...base, visits: 1 })).toBe(false);
    expect(shouldShowInvite(base)).toBe(true);
    expect(shouldShowInvite({ ...base, state: "installable" })).toBe(true);
    expect(shouldShowInvite({ ...base, state: "installed" })).toBe(false);
    expect(shouldShowInvite({ ...base, state: "unsupported" })).toBe(false);
    expect(shouldShowInvite({ ...base, state: "unknown" })).toBe(false);
  });
  it("after closing: again every 3 days, for at most 30 days from the first showing", () => {
    const day = 24 * 3600_000;
    const at = (d: number) => String(now - d * day);
    const first = at(10);
    // Closed earlier than 3 days ago: hidden; 3+ days ago: shown again (several cycles).
    expect(shouldShowInvite({ ...base, firstShownAt: first, dismissedAt: at(2) })).toBe(false);
    expect(shouldShowInvite({ ...base, firstShownAt: first, dismissedAt: at(3) })).toBe(true);
    expect(shouldShowInvite({ ...base, firstShownAt: at(27), dismissedAt: at(3) })).toBe(true);
    // 30 days after the first showing it stops for good, closed or not.
    expect(shouldShowInvite({ ...base, firstShownAt: at(30), dismissedAt: at(5) })).toBe(false);
    expect(shouldShowInvite({ ...base, firstShownAt: at(45), dismissedAt: null })).toBe(false);
    // Installed at any moment: never again.
    expect(shouldShowInvite({ ...base, state: "installed", firstShownAt: at(1) })).toBe(false);
    expect(PWA_REMIND_EVERY_MS).toBe(3 * day);
    expect(PWA_INVITE_WINDOW_MS).toBe(30 * day);
    expect(PWA_MIN_VISITS).toBe(2);
  });
  it("the 30-day window starts when the invite is first shown and closing never counts as installed", () => {
    const hook = read("src/lib/pwa/usePwaInstall.ts");
    expect(hook).toMatch(
      /if \(show && !\(Number\.isFinite\(first\)[^\n]*\n\s*write\(PWA_FIRST_SHOWN_KEY, String\(now\)\)/,
    );
    const dismiss = hook.slice(hook.indexOf("export function dismissInvite"));
    expect(dismiss.slice(0, 400)).not.toContain("installed: true");
  });
  it("garbage or future timestamps count as never closed", () => {
    for (const v of ["abc", "-1", String(now + 1000)]) {
      expect(shouldShowInvite({ ...base, dismissedAt: v })).toBe(true);
      expect(shouldShowInvite({ ...base, firstShownAt: v })).toBe(true);
    }
  });
});

describe("manifest and icons", () => {
  const m = JSON.parse(read("public/manifest.webmanifest"));
  it("names, standalone display, start_url inside scope, brand colors", () => {
    expect(m.name).toBe("CS2 INSIGHTS");
    expect(m.short_name).toBe("CS2 INSIGHTS");
    expect(m.display).toBe("standalone");
    expect(m.scope).toBe("/");
    expect(m.start_url.startsWith("/")).toBe(true);
    expect(m.theme_color).toBe("#0d1117");
  });
  it("192, 512 and a maskable icon exist on disk (made from the current logo)", () => {
    const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(m.icons.some((i: { purpose: string }) => i.purpose === "maskable")).toBe(true);
    for (const i of m.icons) expect(statSync(`public${i.src}`).size).toBeGreaterThan(1000);
    expect(statSync("public/pwa/apple-touch-icon.png").size).toBeGreaterThan(1000);
  });
});

describe("service worker never caches private data", () => {
  const sw = read("public/sw.js");
  it("ignores non-GET and other origins (Supabase, server functions, AI Coach, auth)", () => {
    expect(sw).toContain('if (request.method !== "GET") return;');
    expect(sw).toContain("if (url.origin !== self.location.origin) return;");
  });
  it("navigations are network-first and never stored; only hashed assets and public art are cached", () => {
    const nav = sw.slice(
      sw.indexOf('if (request.mode === "navigate")'),
      sw.indexOf("if (!CACHEABLE"),
    );
    expect(nav).not.toContain("cache.put");
    expect(sw).toContain(
      "const CACHEABLE = [/^\\/assets\\//, /^\\/cs2\\//, /^\\/radars\\//, /^\\/pwa\\//];",
    );
    expect(sw).toContain("|| url.search) return;");
    expect(sw).not.toMatch(/_serverFn|supabase|\/api\//);
  });
  it("old caches are dropped on activation and new versions take over", () => {
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).toContain("self.clients.claim()");
    expect(sw).toMatch(/keys\.filter\(\(k\) => !k\.startsWith\(VERSION\)\)/);
  });
});

describe("banner placement (never over the content center)", () => {
  it("mobile: slim bar above the bottom navigation and left of the Coach button; desktop: content column bottom", () => {
    const ui = read("src/components/pwa/InstallApp.tsx");
    const aside = ui.slice(ui.indexOf("<aside"), ui.indexOf("data-pwa-invite="));
    expect(aside).not.toContain("top-1/2");
    expect(aside).toContain("bottom-[calc(4.25rem+env(safe-area-inset-bottom))]");
    expect(aside).toContain("right-[4.75rem]");
    expect(aside).toContain("lg:bottom-6");
    expect(read("src/components/coach/CoachFab.tsx")).toContain("lg:bottom-6");
  });
  it("the manifest declares itself as related app (installed detection on Chromium); identity kept", () => {
    const m = JSON.parse(read("public/manifest.webmanifest"));
    expect(m.related_applications).toEqual([
      { platform: "webapp", url: "https://gamepro.network/manifest.webmanifest" },
    ]);
    expect(m.prefer_related_applications).toBe(false);
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/dashboard?source=pwa");
  });
});

describe("wiring", () => {
  it("head links the manifest and iOS metadata; the shell shows the invite and the menu entry", () => {
    const root = read("src/routes/__root.tsx");
    expect(root).toContain('{ rel: "manifest", href: "/manifest.webmanifest" }');
    expect(root).toContain('{ rel: "apple-touch-icon", href: "/pwa/apple-touch-icon.png" }');
    const shell = read("src/components/layout/AppShell.tsx");
    expect(shell).toContain("<InstallInvite");
    expect(shell).toContain(
      "suppressed={!activated || COMPOSER_PAGES.some((p) => isOnPath(pathname, p))}",
    );
    expect(shell).toContain('const COMPOSER_PAGES = ["/coach", "/team/coach"];');
    expect(shell).toContain("<InstallAppButton compact={compact} />");
    // Below "Tutorial e Suporte", above the account block (PWA Install 2.0 §5.2).
    expect(shell.indexOf('t("acad.nav")')).toBeLessThan(shell.indexOf("<InstallAppButton"));
    expect(shell.indexOf("<InstallAppButton")).toBeLessThan(shell.indexOf("<AccountBlock"));
  });
  it("the prompt is only called from a click; the SW registers only in production over HTTPS", () => {
    const hook = read("src/lib/pwa/usePwaInstall.ts");
    expect(hook).toContain("e.preventDefault(); // we show our own, non-blocking invite");
    expect(hook).toContain("import.meta.env.PROD && window.isSecureContext");
    const ui = read("src/components/pwa/InstallApp.tsx");
    expect(ui).toMatch(/onClick=\{\(\) => void act\(\)\}/);
    expect(ui).not.toMatch(/useEffect\([^)]*promptInstall/);
  });
  it("texts exist in the five languages", () => {
    for (const l of ["pt-BR", "en", "es", "fr", "pt-PT"]) {
      const b = read(`src/i18n/locales/vgl5/${l}.ts`);
      for (const k of [
        "vgl51.pwa.button",
        "vgl51.pwa.invite.titleDesktop",
        "vgl51.pwa.invite.titleMobile",
        "vgl51.pwa.ios.1",
        "vgl51.pwa.macSafari.2",
        "vgl51.pwa.chromium.3",
        "vgl51.pwa.android.2",
        "vgl51.pwa.unsupported",
      ])
        expect(b).toContain(`"${k}"`);
    }
  });
});
