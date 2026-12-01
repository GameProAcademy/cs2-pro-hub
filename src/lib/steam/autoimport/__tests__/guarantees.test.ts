import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
// The extension file is a classic script (no module system): evaluate it against a sandbox `self`.
const sandbox: Record<string, unknown> = {};
new Function("self", read("extensions/steam-companion/allowlist.js"))(sandbox);
const allow = sandbox["CS2PRO_ALLOWLIST"] as {
  isAllowedTextUrl: (u: string) => boolean;
  isAllowedReplayUrl: (u: string) => boolean;
  isAllowedFinalUrl: (u: string) => boolean;
};

describe("companion extension allowlist", () => {
  it("allows only the player's own GCPD tabs and profile XML", () => {
    expect(
      allow.isAllowedTextUrl(
        "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorypremier",
      ),
    ).toBe(true);
    expect(
      allow.isAllowedTextUrl(
        "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorywingman&continue_token=ab_1",
      ),
    ).toBe(true);
    expect(allow.isAllowedTextUrl("https://steamcommunity.com/my/?xml=1")).toBe(true);
    for (const bad of [
      "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=accountmain",
      "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorypremier&x=1",
      "https://steamcommunity.com/my/gcpd/730?tab=matchhistorypremier",
      "https://steamcommunity.com/profiles/76561198000000001/gcpd/730?ajax=1&tab=matchhistorypremier",
      "https://steamcommunity.com/my/inventory",
      "http://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorypremier",
      "https://steamcommunity.com.evil.com/my/gcpd/730?ajax=1&tab=matchhistorypremier",
      "https://store.steampowered.com/account/",
      "https://gamepro.network/api/anything",
    ]) {
      expect(allow.isAllowedTextUrl(bad), bad).toBe(false);
    }
  });

  it("allows only Valve replay files", () => {
    expect(
      allow.isAllowedReplayUrl(
        "http://replay183.valve.net/730/003741234567890123456_1234567890.dem.bz2",
      ),
    ).toBe(true);
    expect(allow.isAllowedReplayUrl("http://replay183.valve.net.evil.com/730/1_2.dem.bz2")).toBe(
      false,
    );
    expect(allow.isAllowedReplayUrl("http://replay183.valve.net/570/1_2.dem.bz2")).toBe(false);
    expect(allow.isAllowedReplayUrl("http://replay183.valve.net/730/1_2.dem")).toBe(false);
    expect(allow.isAllowedFinalUrl("https://login.steampowered.com/jwt/refresh")).toBe(true);
    expect(allow.isAllowedFinalUrl("https://evil.example/")).toBe(false);
  });

  it("the extension stores nothing and never reads cookies", () => {
    const manifest = JSON.parse(read("extensions/steam-companion/manifest.json")) as {
      permissions: string[];
      host_permissions: string[];
      content_scripts: Array<{ matches: string[] }>;
    };
    expect(manifest.permissions).toEqual([]);
    expect(
      manifest.host_permissions.every((h) =>
        /steamcommunity\.com|steampowered\.com|valve\.net/.test(h),
      ),
    ).toBe(true);
    expect(
      manifest.content_scripts[0]!.matches.every((m) =>
        /gamepro\.network|gameprohub\.lovable\.app|localhost/.test(m),
      ),
    ).toBe(true);
    const code =
      read("extensions/steam-companion/background.js") +
      read("extensions/steam-companion/content.js");
    expect(code).not.toMatch(
      /chrome\.cookies|chrome\.storage|localStorage|indexedDB|document\.cookie/,
    );
    expect(code).not.toMatch(/gamepro\.network\/api|fetch\([^)]*gamepro/);
  });
});

describe("server guarantees (source)", () => {
  const fns = read("src/lib/steamAutoImport.functions.ts");
  const sync = read("src/lib/steam/autoimport/sync.server.ts");
  const migration = read("supabase/migrations/20261201140000_steam_autoimport_history.sql");

  it("the authorization code is never logged, echoed or returned", () => {
    for (const src of [fns, sync]) {
      expect(src).not.toMatch(/console\.[a-z]+\([^)]*authCode/);
      expect(src).not.toMatch(/console\.[a-z]+\([^)]*auth_code/);
    }
    // The status projection exposes only the 2+2 hint, never the ciphertext.
    const status = fns.slice(
      fns.indexOf("export const getSteamAutoImportStatus"),
      fns.indexOf("export const listSteamDiscoveredMatches"),
    );
    expect(status).not.toMatch(/auth_code_ciphertext|auth_code_iv/);
  });

  it("the SteamID always comes from the OpenID-verified identity", () => {
    expect(fns).toMatch(/readVerifiedSteamId64/);
    expect(fns).toMatch(/parsed\.data\.steamId64 !== steamId64/);
  });

  it("codes are validated with Valve before anything is stored", () => {
    const connect = fns.slice(fns.indexOf("export const connectSteamMatchHistory"));
    expect(connect.indexOf("fetchNextShareCode(")).toBeGreaterThan(0);
    expect(connect.indexOf("fetchNextShareCode(")).toBeLessThan(
      connect.indexOf("encryptAuthCode("),
    );
  });

  it("revocation erases the encrypted code", () => {
    const revoke = fns.slice(
      fns.indexOf("export const revokeSteamMatchHistory"),
      fns.indexOf("/* -----", fns.indexOf("export const revokeSteamMatchHistory")),
    );
    expect(revoke).toMatch(/auth_code_ciphertext: null/);
    expect(revoke).toMatch(/auth_code_iv: null/);
  });

  it("the upload origin label only moves from the default 'manual' to 'steam'", () => {
    expect(fns).toMatch(/\.update\(\{ source: "steam" \}\)[\s\S]{0,200}\.eq\("source", "manual"\)/);
  });

  it("the migration is additive, server-only and stores no clear-text code", () => {
    const executable = migration
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n");
    expect(executable.replace(/ON DELETE CASCADE/g, "")).not.toMatch(/\b(DROP|TRUNCATE|DELETE)\b/i);
    expect(migration).not.toMatch(/ALTER TABLE public\.(uploads|demo_jobs|matches|match_sources)/);
    expect(migration).not.toMatch(/CREATE POLICY/);
    expect((migration.match(/ENABLE ROW LEVEL SECURITY/g) ?? []).length).toBe(3);
    expect(migration).not.toMatch(/auth_code\s+text/);
    expect(migration).toMatch(/steam_history_revoked_has_no_secret/);
  });

  it("no demo is downloaded server-side and FACEIT / OpenID / upload code is untouched by this feature", () => {
    expect(fns).not.toMatch(/valve\.net|\.dem\.bz2/);
    expect(sync).not.toMatch(/valve\.net|\.dem\.bz2/);
    expect(fns).not.toMatch(/faceit/i);
  });
});
