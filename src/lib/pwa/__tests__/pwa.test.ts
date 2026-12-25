/**
 * GamePro App on Insights: the shared script, the menu entry, the origin association, the former
 * app kept alive, and the service worker guards. (The invite rules are tested in gamepro-core.)
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { dictionaries } from "@/i18n/config";
import { GAMEPRO_APP_HOLD, GAMEPRO_APP_SCRIPT, GAMEPRO_APP_SKIP } from "@/lib/pwa/gameproApp";
import { detectBrowser, detectOs } from "@/lib/pwa/install";

const read = (p: string) => readFileSync(p, "utf8");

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

describe("platform detection (Match Importer guide)", () => {
  it.each([
    ["chromeWin", 0, "windows", "chrome"],
    ["edgeWin", 0, "windows", "edge"],
    ["firefoxWin", 0, "windows", "firefox"],
    ["safariMac", 0, "macos", "safari"],
    ["chromeMac", 0, "macos", "chrome"],
    ["chromeAndroid", 5, "android", "chrome"],
    ["safariIphone", 5, "ios", "safari"],
    ["chromeIphone", 5, "ios", "chrome"],
    ["ipadDesktopMode", 5, "ipados", "safari"],
  ] as const)("%s", (key, touch, os, browser) => {
    expect(detectOs(UA[key], touch)).toBe(os);
    expect(detectBrowser(UA[key])).toBe(browser);
  });
});

describe("one GamePro App for the whole ecosystem", () => {
  const root = read("src/routes/__root.tsx");
  it("every page loads the shared script from GamePro ID, with the pages it never interrupts", () => {
    expect(GAMEPRO_APP_SCRIPT).toBe("https://id.gamepro.gg/assets/app.js");
    expect(root).toContain("src: GAMEPRO_APP_SCRIPT,");
    expect(root).toContain('"data-skip": GAMEPRO_APP_SKIP.join(",")');
    expect(root).toContain('"data-after": `[${GAMEPRO_APP_HOLD}]`');
    for (const p of ["/login", "/mfa", "/reset-password"]) expect(GAMEPRO_APP_SKIP).toContain(p);
  });
  it("this origin confirms it belongs to the app (no address bar inside it on desktop)", () => {
    expect(JSON.parse(read("public/.well-known/web-app-origin-association"))).toEqual({
      "https://id.gamepro.gg/app": { scope: "/" },
    });
  });
  it("the linked manifest is not installable: it only points to the GamePro App", () => {
    expect(root).toContain('{ rel: "manifest", href: "/gamepro-app.webmanifest" }');
    expect(root).not.toContain('href: "/manifest.webmanifest"');
    const m = JSON.parse(read("public/gamepro-app.webmanifest"));
    expect(m.display).toBe("browser");
    expect(m.icons).toBeUndefined();
    expect(m.related_applications).toEqual([
      {
        platform: "webapp",
        url: "https://id.gamepro.gg/app.webmanifest",
        id: "https://id.gamepro.gg/app",
      },
    ]);
    // Never the identity of the former app, or browsers would take this file as its update.
    expect(m.id).not.toBe(JSON.parse(read("public/manifest.webmanifest")).id);
  });
  it("menu entry below support and above the account; the invite waits for setup and composers", () => {
    const shell = read("src/components/layout/AppShell.tsx");
    expect(shell).toContain("<InstallAppButton compact={compact} />");
    expect(shell.indexOf('t("acad.nav")')).toBeLessThan(shell.indexOf("<InstallAppButton"));
    expect(shell.indexOf("<InstallAppButton")).toBeLessThan(shell.indexOf("<AccountBlock"));
    expect(shell).toContain(
      "suppressed={!activated || COMPOSER_PAGES.some((p) => isOnPath(pathname, p))}",
    );
    expect(shell).toContain('const COMPOSER_PAGES = ["/coach", "/team/coach"];');
    const ui = read("src/components/pwa/InstallApp.tsx");
    expect(ui).toContain("[GAMEPRO_APP_HOLD]");
    expect(GAMEPRO_APP_HOLD).toBe("data-gp-app-hold");
    // Hidden once installed; inside the app the same entry changes area.
    expect(ui).toContain('if (state !== "available" && state !== "inside") return null;');
  });
  it("the invite never covers the bottom navigation or the Coach button", () => {
    const css = read("src/styles.css");
    expect(css).toMatch(/\[data-mobile-bottom-nav\]\) \[data-gp-app-invite\]/);
    expect(css).toMatch(/\[data-coach-fab\]\) \[data-gp-app-invite\]/);
  });
  it("texts exist in the five languages", () => {
    for (const d of Object.values(dictionaries) as Record<string, string>[])
      for (const k of ["vgl51.pwa.button", "vgl51.pwa.switch"]) expect(d[k]).toBeTruthy();
  });
});

describe("the former CS2 INSIGHTS app keeps working where it is installed", () => {
  const m = JSON.parse(read("public/manifest.webmanifest"));
  it("same identity, start and display; offline notice on disk", () => {
    expect(m.id).toBe("/");
    expect(m.start_url).toBe("/dashboard?source=pwa");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
    expect(existsSync("public/pwa/offline.html")).toBe(true);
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

describe("service worker registration", () => {
  it("only in production, over HTTPS", () => {
    expect(read("src/lib/pwa/gameproApp.ts")).toContain(
      "!import.meta.env.PROD || !window.isSecureContext",
    );
  });
});
