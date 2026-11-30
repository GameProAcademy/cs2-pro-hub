/** Adjustments 2026-11-29: Coach with match results, no visible seal, official Gamers Club logo. */
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { GamersClubMark } from "@/components/brand/BrandIcons";
import { dictionaries, type Locale } from "@/i18n/config";

const read = (p: string) => readFileSync(p, "utf8");

describe("Gamers Club official logo", () => {
  const original = read("public/brand/gamersclub-logo.svg");
  const d = /\sd="([^"]+)"/.exec(original)![1]!;

  it("is reproduced unaltered (same path, white fill, evenodd, 600×600)", () => {
    const html = renderToString(<GamersClubMark className="size-7" />);
    expect(html).toContain(`d="${d}"`);
    expect(html).toContain('fill="#FFFFFF"');
    expect(html).toContain('fill-rule="evenodd"');
    expect(html).toContain('viewBox="0 0 600 600"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("is used only to identify the integration (account card, data sources), with no invented colour", () => {
    const uses = [
      "src/components/pipeline/DataSourcesBoard.tsx",
      "src/components/integrations/GamersClubAccountCard.tsx",
    ];
    for (const f of uses) expect(read(f)).toContain("<GamersClubMark");
    expect(read("src/components/pipeline/DataSourcesBoard.tsx")).not.toContain("#f2c94c");
    for (const f of [
      "src/components/xray/SidesFaceoff.tsx",
      "src/components/xray/AgentSilhouette.tsx",
    ])
      expect(read(f)).not.toMatch(/GamersClub|gamersclub/);
  });

  it("the trademark / non-affiliation note exists in the 5 languages", () => {
    for (const l of ["pt-BR", "pt-PT", "en", "es", "fr"] as Locale[]) {
      const v = (dictionaries[l] as Record<string, string>)["brandx.trademarks"];
      expect(v, l).toBeTruthy();
      expect(v).toMatch(/Gamers Club/);
    }
    expect(read("src/components/pipeline/DataSourcesBoard.tsx")).toContain(
      't("brandx.trademarks")',
    );
  });
});

describe("no visible 'Reconstruído' seal", () => {
  it("the origin tag renders only a hidden marker for reconstructed results", () => {
    const src = read("src/components/matchResult/MatchResultUi.tsx");
    expect(src).toContain(
      'return <span hidden data-result-origin="ROUND_DERIVED" className={className} />;',
    );
    expect(src).not.toMatch(/data-result-origin="ROUND_DERIVED">\s*\{t\("mr\.origin\.derived"\)\}/);
  });
});
