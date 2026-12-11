/** NAV 1.0 — catalog, Times groups, search and shell wiring. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  NAV_CATEGORIES,
  TEAM_GROUPS,
  buildSearchCatalog,
  categoryAreas,
  groupTeamItems,
  normalizeSearch,
  searchNav,
  synonymsKey,
  teamGroupOf,
  visibleSearchEntries,
  type NavSearchEntry,
} from "@/config/navCatalog";
import { navAreas, navItems, type NavItem } from "@/config/navigation";
import { dictionaries, type Locale, type TranslationKey } from "@/i18n/config";
import { teamSections, type TeamNavInput } from "@/lib/team/teamNav";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const item = (to: string) => navItems.find((i) => i.to === to)!;
const perms = (over: Partial<NonNullable<TeamNavInput["team"]>["perms"]> = {}) => ({
  staff: false,
  invite: false,
  manageApplications: false,
  publishListing: false,
  editBoard: false,
  ...over,
});
const member = (p = perms()): TeamNavInput => ({
  team: { status: "active", myRole: "player", perms: p },
  request: null,
});

describe("hybrid structure (§4.1)", () => {
  it("player experience, competitive; account and support as their own blocks; no ANÁLISE", () => {
    expect(NAV_CATEGORIES.map((c) => c.id)).toEqual([
      "player",
      "competitive",
      "personal",
      "support",
    ]);
    expect(categoryAreas(NAV_CATEGORIES[0]!).map((a) => a.id)).toEqual([
      "home",
      "matches",
      "game",
      "training",
      "coach",
    ]);
    expect(categoryAreas(NAV_CATEGORIES[1]!).map((a) => a.id)).toEqual(["team"]);
    // Every area is in exactly one category: nothing lost.
    expect(NAV_CATEGORIES.flatMap((c) => c.areas).sort()).toEqual(navAreas.map((a) => a.id).sort());
    expect(read("src/components/layout/AppShell.tsx")).not.toContain("nav.section.analysis");
  });
});

describe("Times in five groups (§4.2)", () => {
  it("the five groups hold exactly the 11 member features, in order", () => {
    expect(TEAM_GROUPS.map((g) => `${g.index} ${g.id}`)).toEqual([
      "01 overview",
      "02 competition",
      "03 preparation",
      "04 roster",
      "05 operation",
    ]);
    const all = TEAM_GROUPS.flatMap((g) => g.paths);
    expect(all).toHaveLength(11);
    const full = teamSections(member(perms({ invite: true, publishListing: true })));
    expect([...all].sort()).toEqual([...full].sort());
  });

  it("groups follow the server permissions: no recruit/scout → no roster group", () => {
    const items = teamSections(member()).map(item);
    const { groups, loose } = groupTeamItems(items);
    expect(groups.map((g) => g.id)).toEqual([
      "overview",
      "competition",
      "preparation",
      "operation",
    ]);
    expect(loose).toEqual([]);
    const withScout = groupTeamItems(teamSections(member(perms({ invite: true }))).map(item));
    expect(withScout.groups.find((g) => g.id === "roster")!.items.map((i) => i.to)).toEqual([
      "/team/scout",
    ]);
  });

  it("a player without a team keeps the contextual flat list (find teams, invites, create)", () => {
    const items = teamSections({ team: null, request: null }).map(item);
    const { groups, loose } = groupTeamItems(items);
    expect(groups).toEqual([]);
    expect(loose.map((i: NavItem) => i.to)).toEqual([
      "/team",
      "/teams",
      "/team/invites",
      "/team/activate",
    ]);
  });

  it("the active group comes from the route, child routes included", () => {
    expect(teamGroupOf("/team")).toBe("overview");
    expect(teamGroupOf("/team/lab/abc")).toBe("preparation");
    expect(teamGroupOf("/team/settings")).toBe("operation");
    expect(teamGroupOf("/dashboard")).toBeNull();
  });
});

describe("global search (§4.4)", () => {
  const catalog = buildSearchCatalog();
  const routeTree = read("src/routeTree.gen.ts");
  const t = (l: Locale) => (k: string) =>
    (dictionaries[l] as Record<string, string>)[k] ??
    (dictionaries["pt-BR"] as Record<string, string>)[k] ??
    k;
  const run = (l: Locale, entries: NavSearchEntry[], q: string) =>
    searchNav(entries, q, (e) => ({
      label: t(l)(e.labelKey),
      synonyms: t(l)(synonymsKey(e)),
      context: e.contextKey ? t(l)(e.contextKey) : "",
    })).map((h) => h.entry.to);

  it("every catalog entry is a real route (no invented pages)", () => {
    for (const e of catalog) expect(routeTree, e.to).toContain(`path: '${e.to}'`);
  });

  it("Times pages only when the server authorized them; admin only for admins", () => {
    const member = visibleSearchEntries(catalog, {
      teamPaths: ["/team", "/team/matches"],
      admin: false,
    }).map((e) => e.to);
    expect(member).toContain("/team/matches");
    expect(member).not.toContain("/team/settings");
    expect(member).not.toContain("/admin");
    expect(
      visibleSearchEntries(catalog, { teamPaths: [], admin: true }).map((e) => e.to),
    ).toContain("/admin");
  });

  it("matches labels, accents and synonyms in every language", () => {
    const entries = visibleSearchEntries(catalog, { teamPaths: [], admin: false });
    expect(run("pt-BR", entries, "raio")[0]).toBe("/analysis");
    expect(run("pt-BR", entries, "evolucao")[0]).toBe("/evolution");
    expect(run("pt-BR", entries, "awp")[0]).toBe("/arsenal");
    expect(run("en", entries, "weapons")[0]).toBe("/arsenal");
    expect(run("es", entries, "entrenamiento")[0]).toBe("/training");
    expect(run("fr", entries, "cartes")[0]).toBe("/maps");
    expect(run("pt-PT", entries, "steam")[0]).toBe("/connected-accounts");
    expect(run("pt-BR", entries, "")).toEqual([]);
    expect(run("pt-BR", entries, "zzzz")).toEqual([]);
    expect(normalizeSearch("  Évolução/Tática ")).toBe("evolucao tatica");
  });

  it("every entry has synonyms and every NAV 1.0 key exists in the five languages", () => {
    const ref = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("nav1."));
    expect(ref.length).toBeGreaterThan(40);
    for (const e of catalog) expect(ref, e.to).toContain(synonymsKey(e));
    for (const l of LOCALES) {
      const d = dictionaries[l] as Record<string, string>;
      for (const k of ref) expect(d[k], `${l} ${k}`).toBeTruthy();
    }
    for (const e of catalog)
      expect(dictionaries.en[e.labelKey as TranslationKey], e.to).toBeTruthy();
  });
});

describe("shell wiring", () => {
  const shell = read("src/components/layout/AppShell.tsx");
  const search = read("src/components/layout/NavSearch.tsx");
  const logo = read("src/components/layout/MobileBrandLogo.tsx");
  it("desktop: search always open, no duplicated black analyze button; green CTA kept", () => {
    expect(shell).toContain("<DesktopNavSearch />");
    expect(search).toContain('placeholder={t("nav1.search.placeholder")}');
    const header = shell.slice(shell.indexOf("<header"), shell.indexOf("</header>"));
    // Advanced Defense UX §1.3: no upload shortcut in the header at any width (mobile reaches
    // /upload through the menu, the Dashboard and the pending-action banner).
    expect(header).not.toContain('to="/upload"');
    expect(shell).toContain('data-tutorial-id="nav-upload"');
    expect(shell).toContain('variant="default"');
  });
  it("Ctrl+K / Cmd+K, arrows, Enter, Escape; combobox semantics", () => {
    expect(search).toContain('(e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"');
    for (const k of ['"ArrowDown"', '"ArrowUp"', '"Enter"', '"Escape"'])
      expect(search).toContain(k);
    expect(search).toContain('role="combobox"');
    expect(search).toContain('role="listbox"');
    expect(search).toContain("aria-activedescendant");
    expect(search).toContain("autoFocus");
  });
  it("mobile: logo instead of the title, link to the Dashboard, animates per route only", () => {
    expect(shell).toContain("<MobileBrandLogo />");
    expect(shell).toContain('className="hidden min-w-0 flex-1 lg:block"');
    expect(logo).toContain('to="/dashboard"');
    expect(logo).toContain("key={pathname}");
    const css = read("src/styles.css");
    // Advanced Defense UX §1.5: slower entrance (1.1 s) after a short delay, desktop + mobile.
    expect(css).toContain(
      "animation: nav1-logo-enter 1100ms cubic-bezier(0.22, 0.9, 0.24, 1) 180ms both",
    );
    expect(logo).toContain("useLogoRouteKey()");
    const brand = read("src/components/layout/Brand.tsx");
    expect(brand).toMatch(/return useRouterState\(\{ select: \(s\) => s\.location\.pathname \}\)/);
    expect(brand).toMatch(
      /key=\{routeKey\}[\s\S]{0,200}className="nav1-logo-enter size-7 object-contain"/,
    );
    expect(shell).toMatch(/compact=\{compact\}\s*animated\s*\/>/);
    expect(css).toMatch(
      /prefers-reduced-motion: reduce\)\s*\{\s*\.nav1-logo-enter\s*\{\s*animation: none;/,
    );
  });
  it("compact account: avatar, canonical nick (PX 2.0, no internal id / e-mail); options Ver perfil, Conectar contas, Sair", () => {
    const block = shell.slice(
      shell.indexOf("function AccountBlock"),
      shell.indexOf("function SidebarContent"),
    );
    expect(block).toContain("canonicalNick(player, account)");
    expect(block).toContain('t("nav1.account.noNick")');
    expect(block).toContain("title={name}");
    expect(block).not.toContain('t("nav1.account.id")');
    expect(block).not.toMatch(/account\?\.email|publicId|steam_?id/i);
    expect(block).toContain("aria-expanded={open}");
    expect(block.indexOf("vgl52.nav.viewProfile")).toBeLessThan(
      block.indexOf("<ConnectedAccountsButton"),
    );
    expect(block.indexOf("<ConnectedAccountsButton")).toBeLessThan(
      block.indexOf('t("nav.logout")'),
    );
    expect(block).not.toMatch(/prefer[eê]ncias|preferences/i);
  });
  it("sidebar expanded / compact with tooltips; five bottom destinations kept", () => {
    expect(shell).toContain('compact ? "w-16" : "w-64"');
    expect(shell).toContain('<TooltipContent side="right">');
    expect(shell).toContain("grid grid-cols-5");
    expect(shell).toContain('.filter((area) => area.id !== "coach")');
  });
});
