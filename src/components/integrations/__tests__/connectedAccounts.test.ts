import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { derivePlatformConnections } from "../ConnectedAccountsSummary";

const read = (p: string) => readFileSync(new URL(`../../../../${p}`, import.meta.url), "utf8");

describe("Contas Conectadas — platform state", () => {
  it("Steam / FACEIT are connected only when the link is PROVEN; GC only when a link was saved", () => {
    const none = derivePlatformConnections([], null);
    expect(none.map((p) => [p.id, p.connected, p.stateKey])).toEqual([
      ["steam", false, "conacc.state.notConnected"],
      ["gamersclub", false, "conacc.state.notConnected"],
      ["faceit", false, "conacc.state.notConnected"],
    ]);
    const some = derivePlatformConnections(
      [
        { platform: "STEAM", state: "VERIFIED", lastSyncAt: "2026-12-02T03:57:00Z" },
        { platform: "FACEIT", state: "PENDING", lastSyncAt: null },
      ],
      "https://gamersclub.com.br/player/2846216",
    );
    expect(some.map((p) => [p.id, p.connected, p.stateKey])).toEqual([
      ["steam", true, "conacc.state.connected"],
      // a saved GC link is a declaration, never shown as a verified connection
      ["gamersclub", true, "conacc.state.declared"],
      ["faceit", false, "conacc.state.notConnected"],
    ]);
  });
});

describe("Contas Conectadas — wiring", () => {
  it("sidebar: 'Conectar Contas' sits between 'Ver perfil' and 'Sair', with logos + text state", () => {
    const shell = read("src/components/layout/AppShell.tsx");
    const view = shell.indexOf("vgl52.nav.viewProfile");
    const button = shell.indexOf("<ConnectedAccountsButton");
    const logout = shell.indexOf('t("nav.logout")');
    expect(view).toBeGreaterThan(0);
    expect(button).toBeGreaterThan(view);
    expect(logout).toBeGreaterThan(button);
    const summary = read("src/components/integrations/ConnectedAccountsSummary.tsx");
    expect(summary).toMatch(/connected \? color : "opacity-45 grayscale"/);
    expect(summary).toMatch(/aria-label=\{`\$\{t\("conacc\.nav"\)\} — \$\{description\}`\}/);
    expect(summary).toMatch(/className="sr-only"/);
  });

  it("the page is for every player (no admin gate) and reuses the existing connection cards", () => {
    const page = read("src/routes/_authenticated/connected-accounts.tsx");
    expect(page).toContain('createFileRoute("/_authenticated/connected-accounts")');
    expect(page).not.toMatch(/is_admin_master|useAdminSession|requireAdmin/);
    for (const c of [
      "<SteamPanel",
      "<FaceitPanel",
      "<GamersClubAccountCard",
      "<MatchImporterCard",
      "<GamersClubImportPanel",
    ]) {
      expect(page).toContain(c);
    }
    // No second FACEIT connection: the existing OAuth card only.
    expect(page.match(/<FaceitPanel/g)?.length).toBe(1);
  });

  it("the profile no longer manages integrations; it forwards OAuth/OpenID results", () => {
    const profile = read("src/routes/_authenticated/profile.tsx");
    expect(profile).not.toMatch(/<SteamPanel|<FaceitPanel|<GamersClubAccountCard/);
    // VGLX: no shortcut card; "Gerenciar contas" lives in the identities card.
    expect(profile).not.toContain("ConnectedAccountsShortcut");
    expect(profile).toMatch(/replace: true/);
  });

  it("the extension package served to players matches the extension source version", () => {
    const manifest = JSON.parse(read("extensions/match-importer/manifest.json")) as {
      version: string;
    };
    const importer = read("src/components/integrations/MatchImporter.tsx");
    // The app advertises the version PUBLISHED on the store; the source may be ahead while a new
    // version awaits store review, but never behind.
    const published = /MATCH_IMPORTER_VERSION = "(\d+)\.(\d+)\.(\d+)"/.exec(importer);
    expect(published).not.toBeNull();
    const num = (v: string[]) => v.reduce((a, n) => a * 1000 + Number(n), 0);
    expect(num(manifest.version.split("."))).toBeGreaterThanOrEqual(num(published!.slice(1)));
    expect(() =>
      readFileSync(
        new URL(
          `../../../../public/downloads/cs2pro-match-importer-${manifest.version}.zip`,
          import.meta.url,
        ),
      ),
    ).not.toThrow();
  });
});

describe("Gamers Club import — server guarantees (source)", () => {
  const fns = read("src/lib/gcImport.functions.ts");
  const migration = read("supabase/migrations/20261202100000_match_importer_gc.sql");

  it("identity is the OpenID-verified SteamID compared with the GC session's SteamID (never the declared link)", () => {
    expect(fns).toMatch(
      /gcIdentityDecision\(await verifiedSteam\(context\), parsed\.data\.gcSteamId64\)/,
    );
    expect(fns).not.toMatch(/gamersclub_profile_url/);
  });

  it("flag OFF = admin only; upload origin label only moves from 'manual'", () => {
    expect(fns).toMatch(/GC_IMPORT_ENABLED/);
    expect(fns).toMatch(/is_admin_master/);
    expect(fns).toMatch(
      /\.update\(\{ source: "gamers_club" \}\)[\s\S]{0,200}\.eq\("source", "manual"\)/,
    );
  });

  it("no demo is downloaded server-side; no e-mail is accepted", () => {
    expect(fns).not.toMatch(/demos\.gamersclub|fetch\(/);
    expect(fns).not.toMatch(/email/i);
  });

  it("the migration is additive and server-only", () => {
    const executable = migration
      .split("\n")
      .filter((l) => !l.trim().startsWith("--"))
      .join("\n")
      .replace(/ON DELETE CASCADE/g, "");
    expect(executable).not.toMatch(
      /\b(DROP|TRUNCATE|DELETE|ALTER TABLE public\.(uploads|demo_jobs|matches))\b/i,
    );
    expect(executable).not.toMatch(/CREATE POLICY/);
    expect(executable).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(executable).toMatch(/REVOKE ALL ON public\.gc_match_imports FROM anon, authenticated/);
    expect(executable).toMatch(/UNIQUE \(user_id, gc_match_id\)/);
  });
});
