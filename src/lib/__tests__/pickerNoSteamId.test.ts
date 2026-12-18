import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** UX-1.10c: the "who are you in this demo" picker never puts a SteamID in the DOM or on screen. */
describe("demo player picker hides participant keys (SteamIDs)", () => {
  const src = readFileSync("src/components/pipeline/DemoPlayerIdentity.tsx", "utf8");
  // 2026-12-18: the radios moved to the shared two-team list used by /upload and onboarding.
  const list = readFileSync("src/components/identity/IdentityTeamColumns.tsx", "utf8");
  it("radio value is the index; label falls back to 'unnamed player N', never the key", () => {
    expect(src).toContain("<IdentityTeamColumns");
    for (const s of [src, list]) {
      expect(s).not.toMatch(/value=\{participant\.participantKey\}/);
      expect(s).not.toMatch(/nickname \?\? (participant|suggestion)\.participantKey/);
    }
    expect(list).toContain("value={String(index)}");
    expect(list).toContain('fill(t("pipeline.identify.unnamed"), { n: index + 1 })');
  });
  it("the fallback texts exist in the five languages", () => {
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"]) {
      const dict = readFileSync(`src/i18n/locales/demoFlow/${l}.ts`, "utf8");
      expect(dict, l).toContain('"pipeline.identify.unnamed"');
      expect(dict, l).toContain('"pipeline.identify.unnamedSuggested"');
    }
  });
});
