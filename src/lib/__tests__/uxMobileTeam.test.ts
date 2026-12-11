/**
 * UX mobile 1.0 — Team pages on phones: matches rule card, scout filters modal, scout player card.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { SCOUT_START, activeScoutFilters } from "@/components/team/ScoutFilters";

const read = (p: string) => readFileSync(p, "utf8");

describe("/team/matches rule card", () => {
  const src = read("src/components/team/TeamMatches.tsx");
  it("stacks on phones (text full width, button below at full width), row from sm", () => {
    expect(src).toContain(
      'className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:flex-row sm:items-center"',
    );
    expect(src).toContain('className="text-sm text-muted-foreground sm:min-w-0 sm:flex-1"');
    expect(src).toContain('"w-full shrink-0 border-primary text-primary sm:w-auto"');
  });
});

describe("/team/scout filters", () => {
  const ui = read("src/components/team/ScoutFilters.tsx");
  const scout = read("src/components/team/TeamScout.tsx");

  it("same defaults as before (nothing filtered, sorted by fit)", () => {
    expect(SCOUT_START).toEqual({
      role: null,
      region: null,
      language: null,
      map: null,
      day: null,
      period: null,
      scoreMin: null,
      scoreMax: null,
      goal: null,
      slot: "any",
      favoritesOnly: false,
      sort: "fit",
    });
  });

  it("counts active filters (the sort is an order, not a filter)", () => {
    expect(activeScoutFilters(SCOUT_START)).toBe(0);
    expect(activeScoutFilters({ ...SCOUT_START, sort: "score" })).toBe(0);
    expect(activeScoutFilters({ ...SCOUT_START, role: "awp", day: 0, favoritesOnly: true })).toBe(
      3,
    );
  });

  it("every width: one button (+ clear) and a modal — bottom sheet on phones, centred from md", () => {
    expect(ui).toContain("data-scout-filters-bar");
    expect(ui).not.toContain("md:hidden");
    expect(ui).not.toContain("<select");
    expect(ui).toContain("md:left-1/2 md:top-1/2");
    expect(ui).toContain("data-[state=open]:slide-in-from-bottom");
    expect(scout).toContain("<ScoutFilterBar f={f} setF={setF} />");
    expect(scout).not.toContain("<select");
  });

  it("languages as flag + name, maps with their display names", () => {
    expect(ui).toContain("label={(l) => <LanguageName code={l} />}");
    expect(ui).toContain("label={(m) => mapDisplayName(m)}");
  });

  it("modal: title, close, every existing filter as visual controls, clear and apply", () => {
    for (const k of [
      "team.scout.filter.title",
      "team.scout.filter.close",
      "team.scout.filter.role",
      "team.scout.filter.region",
      "team.scout.filter.language",
      "team.scout.filter.map",
      "team.scout.filter.day",
      "team.scout.filter.period",
      "team.scout.filter.sort",
      "team.scout.favoritesOnly",
      "team.scout.filter.clear",
      "team.scout.filter.apply",
    ])
      expect(ui).toContain(`t("${k}")`);
    // chips for the choices, segmented sort, switch for the shortlist; lime when selected
    expect(ui).toContain('"border-primary bg-primary/15 text-primary"');
    expect(ui).toContain('role="radiogroup"');
    expect(ui).toContain('role="switch"');
    // only options that already exist
    for (const src of ["FINDER_ROLES", "TEAM_REGIONS", "TEAM_LANGUAGES", "CS2_MAPS", "PERIODS"])
      expect(ui).toContain(`options={${src}}`);
  });

  it("draft until applied; reopening shows what is applied; clear restores and applies defaults", () => {
    expect(ui).toContain("if (v) setDraft(f);");
    expect(ui).toMatch(/setF\(draft\);\s*setOpen\(false\);/);
    expect(ui).toMatch(/setDraft\(SCOUT_START\);\s*setF\(SCOUT_START\);/);
  });

  it("five languages", async () => {
    const mods = await Promise.all([
      import("@/i18n/locales/team/pt-BR"),
      import("@/i18n/locales/team/en"),
      import("@/i18n/locales/team/es"),
      import("@/i18n/locales/team/fr"),
      import("@/i18n/locales/team/pt-PT"),
    ]);
    for (const m of mods) {
      const d = Object.values(m)[0] as Record<string, string>;
      expect(d["team.scout.filter.open"]).toBeTruthy();
      expect(d["team.scout.filter.apply"]).toBeTruthy();
      expect(d["team.scout.filter.clear"]).toBeTruthy();
    }
  });
});

describe("/team/scout player card", () => {
  const scout = read("src/components/team/TeamScout.tsx");
  it("header is a grid: phones name+star then score|fit; sm: name|metrics|star", () => {
    expect(scout).toContain(
      "[grid-template-areas:'name_star''metrics_metrics'] sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:[grid-template-areas:'name_metrics_star']",
    );
    expect(scout).toContain(
      'className="break-words text-base font-semibold text-foreground hover:text-primary"',
    );
    expect(scout).toContain("grid grid-cols-2 items-start gap-2 [grid-area:metrics] sm:flex");
    // the fit details take the whole metrics row when opened on phones
    expect(scout).toContain("min-w-0 open:col-span-2 sm:min-w-40");
  });

  it("touch-size actions; invite full width on phones", () => {
    expect(scout).toContain(
      'className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" data-scout-actions',
    );
    expect(scout).toContain(
      "col-span-2 min-h-10 border-primary bg-primary text-primary-foreground sm:col-span-1",
    );
  });
});

describe("language buttons always show flag + name (never the bare code)", () => {
  it.each([
    "src/components/team/TeamRecruit.tsx",
    "src/components/team/LftEditor.tsx",
    "src/components/team/TeamActivation.tsx",
  ])("%s", (f) => {
    const src = read(f);
    expect(src).toMatch(/<LanguageName code=\{(x|l)\} \/>/);
    expect(src).not.toMatch(/>\s*\{(x|l)\}\s*<\/button>/);
  });

  it("the shared component uses the same source as team settings and the Team Finder", () => {
    const c = read("src/components/common/LanguageName.tsx");
    expect(c).toContain("languageOption(code, intlTag)");
    expect(c).toContain("<CountryFlag code={o.flagCountry} />");
  });
});
