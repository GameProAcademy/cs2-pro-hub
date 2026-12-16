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

  it("every width: one button + modal (bottom sheet on phones, centered from md); no selects", () => {
    expect(ui).toContain("data-scout-filter-button");
    expect(ui).toContain(
      '"fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-2xl border-t border-border bg-card shadow-xl focus:outline-none"',
    );
    expect(ui).toContain("md:left-1/2 md:top-1/2");
    expect(ui).not.toContain("<select");
    expect(scout).toContain("<ScoutFilterBar f={f} setF={setF} />");
    expect(scout).not.toContain("<select");
    // applied filters shown as removable chips
    expect(ui).toContain("data-scout-active-chip={k}");
  });

  it("languages as flag + name (the app rule), maps by their display name", () => {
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
  it("header grid follows the card width: photo·identity·star then the tiles; wide: one row", () => {
    expect(scout).toContain("[grid-template-areas:'photo_id_star''stats_stats_stats']");
    expect(scout).toContain("@3xl:[grid-template-areas:'photo_id_stats_star']");
    expect(scout).toContain(
      'className="grid grid-cols-2 gap-2 [grid-area:stats]" data-scout-metrics',
    );
    expect(scout).toContain("break-words font-display text-lg font-bold uppercase");
  });

  it("photo, role badge, flags, labelled sections, fit meter and breakdown", () => {
    expect(scout).toMatch(/<HudPhoto\s+src=\{p\.avatarUrl\}\s+name=\{nick\}/);
    expect(read("src/components/team/HudCard.tsx")).toContain("data-hud-badge");
    expect(scout).toContain("<CountryFlag code={p.country} />");
    expect(scout).toContain("<LanguageName code={l} />");
    expect(scout).toContain("meter={p.fit.fit}");
    expect(scout).toContain("<FitWhy p={p} />");
    for (const k of ["roles", "availability", "maps", "languages"])
      expect(scout).toContain(`t("team.scout.card.${k}")`);
  });

  it("touch-size actions; invite full width on phones; compare keeps its limit", () => {
    expect(scout).toContain("data-scout-actions");
    expect(scout).toContain(
      "col-span-2 min-h-10 border-primary bg-primary px-5 text-primary-foreground @lg:col-span-1",
    );
    expect(scout).toContain("disabled={!compared && compareFull}");
  });
});

describe("UX 1.1 — players' nick and photo always shown to the team", () => {
  const fns = read("src/lib/team/teamScout.functions.ts");
  const finder = read("src/lib/team/teamFinder.functions.ts");
  const ident = read("src/lib/team/playerIdentity.server.ts");
  it("one server helper: canonical nick, own avatar file only, signed 10 min", () => {
    expect(ident).toContain('import { canonicalNick } from "@/lib/playerNick";');
    expect(ident).toContain("if (a?.avatar_url && a.avatar_url === ownAvatarPath(id)) {");
    // W3: signed through the Storage/R2 switch (Supabase in Lovable, R2 on the Worker), 10 min.
    expect(ident).toContain('compatSignedUrl(admin, "avatars", a.avatar_url, 600)');
    // only nick and photo URL leave the helper
    expect(ident).toMatch(
      /export interface PlayerIdentity \{[^}]*nickname: string;[^}]*avatarUrl: string \| null;\s*\}/,
    );
  });
  it("scout, tryouts and applications use it", () => {
    expect(fns).toContain("avatarUrl: identity.get(uid)?.avatarUrl ?? null,");
    expect(fns).toContain(
      'nickname: identity.get(uid)?.nickname || ((p["nickname"] as string | null) ?? ""),',
    );
    expect(fns).toContain('avatarUrl: identity.get(r["user_id"] as string)?.avatarUrl ?? null,');
    expect(finder).toContain(
      'avatarUrl: identity.get(a["applicant_user_id"] as string)?.avatarUrl ?? null,',
    );
    // who is LISTED in the scout is unchanged: LFT on and a public profile
    expect(fns).toContain('.eq("public_profile", true)');
  });
});

describe("UX 1.1 — two cards per row; tryout and application cards", () => {
  const scout = read("src/components/team/TeamScout.tsx");
  const recruit = read("src/components/team/TeamRecruit.tsx");
  const hud = read("src/components/team/HudCard.tsx");
  it("player, tryout and application lists are two columns on desktop", () => {
    expect(scout).toContain('<ul className="grid gap-3 xl:grid-cols-2" data-scout-list>');
    expect(scout).toContain('<ul className="grid gap-3 xl:grid-cols-2" data-tryout-list>');
    expect(recruit).toContain('<ul className="grid gap-3 xl:grid-cols-2" data-application-list>');
  });
  it("cards are size containers, so their layout follows the card width", () => {
    expect(hud).toContain('"@container group/card relative min-w-0 overflow-hidden rounded-xl');
  });
  it("tryout card: photo with role badge, nick, date, result and status groups", () => {
    expect(scout).toContain("<HudPhoto src={r.avatarUrl} name={nick}");
    expect(scout).toContain("data-tryout-nick");
    expect(scout).toContain("<time dateTime={r.scheduledAt}>");
    expect(scout).toContain('t("team.tryout.card.result")');
    expect(scout).toContain('t("team.tryout.card.status")');
    expect(scout).toContain("aria-pressed={r.status === st}");
  });
  it("application card: photo and nick side by side", () => {
    expect(recruit).toContain("<HudPhoto src={a.applicant.avatarUrl} name={nick} size={56} />");
    expect(recruit).toContain("data-application-nick");
  });
});

describe("language selection buttons: flag + name everywhere", () => {
  it.each([
    "src/components/team/TeamRecruit.tsx",
    "src/components/team/TeamActivation.tsx",
    "src/components/team/LftEditor.tsx",
  ])("%s", (f) => {
    const src = read(f);
    expect(src).toContain("<LanguageName code=");
    expect(src).not.toMatch(/uppercase[^"]*"[\s\S]{0,200}\{(x|l)\}\s*<\/button>/);
  });
});
