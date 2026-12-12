/**
 * UX 1.1 — Buscar Times team card in the HUD language and the CS2 player-area tiles.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (p: string) => readFileSync(p, "utf8");
const finder = read("src/components/team/TeamFinder.tsx");
const finderFns = read("src/lib/team/teamFinder.functions.ts");
const scoutFns = read("src/lib/team/teamScout.functions.ts");
const hub = read("src/components/team/PlayerHub.tsx");

describe("Buscar Times — team card like the scout player card", () => {
  it("HUD card with the team logo (always), badge, name and tag, banner art behind", () => {
    expect(finder).toContain(
      '<HudCard edge={open ? 0.9 : 0.3} attrs={{ "data-finder-team": team.slug }}>',
    );
    expect(finder).toMatch(/<HudPhoto\s+src=\{team\.logoUrl\}\s+name=\{team\.name\}\s+square/);
    expect(finder).toContain("data-finder-team-name");
    expect(finder).toMatch(
      /<TeamBannerArt\s+bannerUrl=\{team\.bannerUrl \?\? null\}\s+seed=\{team\.slug\}/,
    );
  });

  it("tiles, labelled sections, languages with flags, maps, actions", () => {
    expect(finder).toContain("data-finder-metrics");
    expect(finder).toContain('<StatTile label="CS2 PRO Score"');
    expect(finder).toContain("<LanguageName code={code} />");
    expect(finder).toContain("<CountryFlag code={team.country} />");
    expect(finder).toContain("mapDisplayName(m)");
    expect(finder).toContain("data-finder-apply");
    expect(finder).toContain('t("team.finder.viewTeam")');
  });

  it("two cards per row on wide screens; the list keeps its filters and search", () => {
    expect(finder).toContain('<ul className="grid gap-3 2xl:grid-cols-2" data-finder-list>');
    expect(finder).toContain(
      "const shown = (teams.data ?? []).filter((x) => matchesSearch(x, search));",
    );
  });

  it("server: banner signed like the logo (team-media, 10 min)", () => {
    expect(finderFns).toContain("logo_path, banner_path,");
    expect(finderFns).toContain(
      'const [logo, banner] = await Promise.all([media(t["logo_path"]), media(t["banner_path"])]);',
    );
    expect(finderFns).toContain("bannerUrl: banner,");
  });

  it("the player's own applications and tryouts show the team logo", () => {
    expect(finder).toContain(
      "<HudPhoto src={a.teamLogoUrl ?? null} name={a.teamName} size={44} square />",
    );
    expect(finder).toContain(
      "<HudPhoto src={r.teamLogoUrl ?? null} name={r.teamName} size={40} square />",
    );
    expect(finderFns).toContain('teamLogoUrl: logos.get(a["team_id"] as string) ?? null,');
    expect(scoutFns).toContain("team:teams(name, slug, logo_path)");
  });
});

describe("Times player area — CS2 mode-select tiles", () => {
  it("three tiles on bundled CS2 map art, with index, icon and call to action", () => {
    expect(hub).toContain('finder: { map: "de_mirage", icon: Search, index: "01" }');
    expect(hub).toContain('invites: { map: "de_inferno", icon: MailOpen, index: "02" }');
    expect(hub).toContain('create: { map: "de_dust2", icon: ShieldPlus, index: "03" }');
    expect(hub).toContain("src={MAP_ASSETS[art.map]!.art}");
    expect(hub).toContain("data-player-card={testId}");
    expect(hub).toContain('{t("team.player.open")}');
  });
  it("the art is decorative and respects reduced motion", () => {
    expect(hub).toMatch(/alt=""\s+aria-hidden/);
    expect(hub).toContain("motion-reduce:transition-none");
  });
});
