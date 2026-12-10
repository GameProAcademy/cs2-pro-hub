import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { PROBE_MAX_PAGES, validateProbeInput } from "@/lib/steamHistoryProbe.functions";

const SRC = readFileSync("src/lib/steamHistoryProbe.functions.ts", "utf8");
const PAGE = readFileSync("src/routes/_authenticated/admin/steam-history-probe.tsx", "utf8");
const CODE = "CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK";

describe("Phase 1 probe — input", () => {
  it("accepts a well-formed pair and clamps the page budget", () => {
    expect(
      validateProbeInput({ authCode: "AB12-CD34E-FG56", knownCode: CODE, maxPages: 99 }),
    ).toEqual({
      ok: true,
      value: { authCode: "AB12-CD34E-FG56", knownCode: CODE, maxPages: PROBE_MAX_PAGES },
    });
  });
  it.each([
    [{}],
    [{ authCode: "x", knownCode: CODE }],
    [{ authCode: "AB12-CD34E-FG56", knownCode: "CSGO-nope" }],
    [{ authCode: "AB12-CD34E-FG56'; drop", knownCode: CODE }],
    [null],
  ])("rejects %j", (input) => {
    expect(validateProbeInput(input)).toEqual({ ok: false });
  });
});

describe("Phase 1 probe — guarantees (source)", () => {
  it("is master-admin only and uses the caller's own OpenID-verified SteamID (never one from the browser)", () => {
    expect(SRC).toMatch(/\.middleware\(\[requireActiveAccount\]\)/);
    expect(SRC).toMatch(/rpc\("is_admin_master"/);
    expect(SRC.indexOf('rpc("is_admin_master"')).toBeLessThan(SRC.indexOf("walkHistory({"));
    expect(SRC).toMatch(/readVerifiedSteamId64\(context\.supabase, id\)/);
    expect(SRC).not.toMatch(/data\.steamId|steamId64:\s*data/);
  });
  it("persists nothing and never logs or returns the authentication code", () => {
    expect(SRC).not.toMatch(/\.insert\(|\.upsert\(|\.update\(|\.delete\(|storage\./);
    expect(SRC).not.toMatch(/console\./);
    expect(SRC).toMatch(/onDiscovered: async \(\) => \{\}/);
    const ret = SRC.slice(SRC.indexOf("return {\n      ok: true"));
    expect(ret).not.toMatch(/authCode/);
  });
  it("the developer key comes only from the server env", () => {
    expect(SRC).toMatch(/process\.env\["STEAM_WEB_API_KEY"\]/);
  });
  it("the admin page keeps the code in memory only (password field, cleared after the request)", () => {
    expect(PAGE).toMatch(/type="password"/);
    expect(PAGE).toMatch(/onSettled: \(\) => setAuthCode\(""\)/);
    expect(PAGE).not.toMatch(/localStorage|sessionStorage|searchParams|navigate\(/);
  });
});
