import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { COUNTRY_CODES } from "@/lib/profile/taxonomy";
import { TEAM_REGIONS } from "@/lib/team/teamCore";
import {
  assertCountryInRegion,
  countriesForRegion,
  languageOption,
  NO_REGION,
  regionCountries,
  regionOfCountry,
} from "@/lib/team/teamRegions";

describe("Missão 3 · F12 — country by region from the single catalog", () => {
  it("every catalog country has exactly one region (except uninhabited territories)", () => {
    const seen = new Map<string, number>();
    for (const r of TEAM_REGIONS)
      for (const c of regionCountries(r)) seen.set(c, (seen.get(c) ?? 0) + 1);
    for (const c of COUNTRY_CODES) {
      if (NO_REGION.includes(c)) expect(seen.has(c)).toBe(false);
      else expect(seen.get(c), c).toBe(1);
    }
    // nothing outside the catalog
    for (const c of seen.keys())
      expect((COUNTRY_CODES as readonly string[]).includes(c), c).toBe(true);
  });
  it("filters by region, localized and sorted, with flags", () => {
    const sa = countriesForRegion("south_america", "pt-BR");
    expect(sa.map((c) => c.code)).toContain("BR");
    expect(sa.map((c) => c.code)).not.toContain("PT");
    expect(sa.find((c) => c.code === "BR")).toMatchObject({ code: "BR", name: "Brasil" });
    const names = sa.map((c) => c.name);
    expect([...names].sort((a, b) => a.localeCompare(b, "pt-BR"))).toEqual(names);
    expect(countriesForRegion(null, "en").length).toBe(COUNTRY_CODES.length);
    expect(regionOfCountry("PT")).toBe("europe_west");
  });
  it("server refuses an unknown country or one outside the region", () => {
    expect(assertCountryInRegion({ country: "BR", region: "south_america" })).toBeTruthy();
    expect(assertCountryInRegion({ country: "BR", region: null })).toBeTruthy();
    expect(() => assertCountryInRegion({ country: "BR", region: "europe_west" })).toThrow();
    expect(() => assertCountryInRegion({ country: "XX", region: null })).toThrow();
  });
  it("language options: flag + name in the viewer's language", () => {
    expect(languageOption("pt-BR", "pt-BR")).toEqual({
      flagCountry: "BR",
      name: "Português (Brasil)",
    });
    expect(languageOption("fr", "en")).toEqual({ flagCountry: "FR", name: "French" });
    expect(languageOption("es", "fr").name).toBe("Espagnol");
  });
  it("settings and creation forms use the shared picker; server checks both", () => {
    for (const f of [
      "src/components/team/TeamSettings.tsx",
      "src/components/team/TeamActivation.tsx",
    ]) {
      const s = readFileSync(f, "utf8");
      expect(s).toContain("<CountrySelect");
      expect(s).not.toMatch(/maxLength=\{2\}/);
    }
    expect(readFileSync("src/lib/team/teamManage.functions.ts", "utf8")).toContain(
      "regionOfCountry(v.country) === v.region",
    );
    expect(
      (
        readFileSync("src/lib/team/teamCore.functions.ts", "utf8").match(
          /assertCountryInRegion\(/g,
        ) ?? []
      ).length,
    ).toBe(2);
  });
});
