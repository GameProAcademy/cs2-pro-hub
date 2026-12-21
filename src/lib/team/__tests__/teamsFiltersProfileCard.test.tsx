/**
 * /teams compact filters (dialog, draft, chips, count, clear) and the compact "Meu time" card.
 * Rendered with react-dom/server like the rest of the suite (the repo ships no DOM environment);
 * the click flows are covered by the pure state functions plus the handler wiring below.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import {
  activeCount,
  activeKeys,
  clearKey,
  DEFAULT_FILTERS,
  FILTER_GROUPS,
  matchesSearch,
  sameFilters,
  setKey,
  toggleKey,
} from "@/lib/team/finderFilterState";
import {
  finderFiltersSchema,
  matchesFilters,
  type FinderFilters,
  type FinderTeam,
  type LftProfile,
} from "@/lib/team/teamFinder.functions";

vi.mock("@tanstack/react-router", async (orig) => {
  const a = await orig<typeof import("@tanstack/react-router")>();
  return {
    ...a,
    Link: ({
      children,
      to,
      ...rest
    }: { children: ReactNode; to: string } & Record<string, unknown>) => (
      <a href={to} {...rest}>
        {children}
      </a>
    ),
  };
});
const getMyTeam = vi.fn();
vi.mock("@/lib/team/teamCore.functions", () => ({ getMyTeam: () => getMyTeam() }));
vi.mock("@/lib/team/teamManage.functions", () => ({ setMyTeamPreferences: vi.fn() }));
vi.mock("@/components/team/LftEditor", () => ({ LftEditor: () => <div data-lft-editor /> }));

const { FinderFilterBar, FilterForm } = await import("@/components/team/FinderFilterPanel");
const { ProfileTeamCard, MY_TEAM_KEY } = await import("@/components/team/ProfileTeamCard");

const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const tr = (l: Locale, k: string) => (dictionaries[l] as Record<string, string>)[k];
const read = (p: string) => readFileSync(p, "utf8");

afterEach(() => getMyTeam.mockReset());

/** Server-renders `node`; `team` seeds the "my team" query (undefined = still loading). */
function html(
  node: ReactNode,
  { locale = "pt-BR", team }: { locale?: Locale | undefined; team?: unknown } = {},
) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, retryOnMount: false, staleTime: Infinity } },
  });
  if (team instanceof Error)
    qc.getQueryCache()
      .build(qc, { queryKey: [...MY_TEAM_KEY] })
      .setState({ status: "error", error: team, fetchStatus: "idle" });
  else if (team !== undefined) qc.setQueryData([...MY_TEAM_KEY], team);
  return renderToString(
    <QueryClientProvider client={qc}>
      <I18nProvider initialLocale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  ).replaceAll("<!-- -->", "");
}
const noop = () => undefined;
const bar = (applied: FinderFilters, locale?: Locale) =>
  html(
    <FinderFilterBar
      applied={applied}
      onApply={noop}
      draft={applied}
      setDraft={noop}
      open={false}
      setOpen={noop}
      search=""
      setSearch={noop}
    />,
    { locale },
  );
const form = (draft: FinderFilters, locale?: Locale) =>
  html(<FilterForm draft={draft} setDraft={noop} />, { locale });
const pressed = (h: string, chip: string) =>
  new RegExp(
    `aria-pressed="true"[^>]*data-filter-chip="${chip}"|data-filter-chip="${chip}"[^>]*aria-pressed="true"`,
  ).test(h);
const panelSrc = () => read("src/components/team/FinderFilterPanel.tsx");

// ───────────────────────────── pure state ─────────────────────────────
describe("filter state", () => {
  it("defaults are the server schema's defaults and count as zero", () => {
    expect(sameFilters(DEFAULT_FILTERS, finderFiltersSchema.parse({}))).toBe(true);
    expect(activeCount(DEFAULT_FILTERS)).toBe(0);
    // every schema key belongs to exactly one dialog group
    const keys = Object.values(FILTER_GROUPS).flat();
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(Object.keys(DEFAULT_FILTERS).sort());
  });

  it("counts only real choices and combines criteria", () => {
    let f = setKey(DEFAULT_FILTERS, "region", "south_america");
    f = setKey(f, "country", "BR");
    f = setKey(f, "role", "awp");
    f = setKey(f, "recruitingOnly", true);
    f = setKey(f, "withCoach", "any"); // default → not counted
    expect(activeCount(f)).toBe(4);
    expect(activeKeys(f)).toEqual(["region", "country", "role", "recruitingOnly"]);
  });

  it("single-choice chips toggle back to the default; region change drops the country", () => {
    const a = toggleKey(DEFAULT_FILTERS, "map", "mirage");
    expect(a.map).toBe("mirage");
    expect(toggleKey(a, "map", "mirage").map).toBeNull();
    const b = setKey(setKey(DEFAULT_FILTERS, "region", "south_america"), "country", "BR");
    expect(setKey(b, "region", "europe_west").country).toBeNull();
    expect(clearKey(b, "region").country).toBeNull();
    expect(clearKey(b, "country").region).toBe("south_america");
  });

  it("server semantics unchanged: combined filters still go through matchesFilters", () => {
    const team: FinderTeam = {
      slug: "x",
      name: "Alpha Squad",
      tag: "ALP",
      logoUrl: null,
      region: "south_america",
      country: "BR",
      languages: ["pt-BR"],
      teamType: "competitive",
      description: "",
      starters: 3,
      substitutes: 0,
      hasCoach: false,
      recruiting: true,
      listing: {
        roles: ["awp"],
        starterSlots: 2,
        substituteSlots: 0,
        coachSlot: false,
        days: [2],
        periods: ["night"],
        maps: ["mirage"],
        languages: [],
        scoreMin: 40,
        scoreMax: 80,
      } as unknown as FinderTeam["listing"],
      applied: false,
    };
    let f = setKey(DEFAULT_FILTERS, "role", "awp");
    f = setKey(f, "map", "mirage");
    f = setKey(f, "day", 2);
    expect(matchesFilters(team, f)).toBe(true);
    expect(matchesFilters(team, setKey(f, "score", 90))).toBe(false);
    expect(matchesFilters(team, setKey(f, "withCoach", "yes"))).toBe(false);
  });

  it("search is client-side over name/tag, accent- and case-insensitive", () => {
    expect(matchesSearch({ name: "Força Jovem", tag: "FJ" }, "forca")).toBe(true);
    expect(matchesSearch({ name: "Alpha", tag: "ALP" }, "alp")).toBe(true);
    expect(matchesSearch({ name: "Alpha", tag: null }, "zzz")).toBe(false);
    expect(matchesSearch({ name: "Alpha", tag: null }, "  ")).toBe(true);
    expect(read("src/components/team/TeamFinder.tsx")).toContain(
      "const shown = (teams.data ?? []).filter((x) => matchesSearch(x, search));",
    );
  });
});

// ───────────────────────────── dialog behaviour ─────────────────────────────
describe("/teams filter bar and dialog", () => {
  it("compact bar: search, Filtros, no count and no chips by default; dialog closed", () => {
    const h = bar(DEFAULT_FILTERS);
    expect(h).toContain("data-finder-search");
    expect(h).toContain("data-finder-open-filters");
    expect(h).toContain("Filtros");
    expect(h).not.toContain("data-finder-active-count");
    expect(h).not.toContain("data-finder-clear");
    expect(h).not.toContain("data-finder-dialog");
  });

  it("applied filters show the count, 'Limpar filtros' and one removable chip each", () => {
    const f = setKey(setKey(DEFAULT_FILTERS, "role", "awp"), "map", "mirage");
    const h = bar(f);
    expect(h).toContain('data-finder-active-count="2"');
    expect(h).toContain("data-finder-clear");
    expect([...h.matchAll(/data-finder-chip="([a-z]+)"/gi)].map((m) => m[1])).toEqual([
      "role",
      "map",
    ]);
  });

  it("the dialog form shows four groups and reflects the draft", () => {
    const draft = setKey(setKey(DEFAULT_FILTERS, "role", "awp"), "day", 5);
    const h = form(draft);
    expect([...h.matchAll(/data-filter-group="([a-z]+)"/g)].map((m) => m[1])).toEqual([
      "profile",
      "roster",
      "availability",
      "competitive",
    ]);
    expect(pressed(h, "role:awp")).toBe(true);
    expect(pressed(h, "day:5")).toBe(true);
    expect(pressed(h, "map:mirage")).toBe(false);
  });

  it("wiring: chips edit the draft only; Aplicar applies and closes; closing keeps the draft", () => {
    const src = panelSrc();
    // every chip/select in the form writes to setDraft, never to onApply
    const formSrc = src.slice(
      src.indexOf("export function FilterForm"),
      src.indexOf("export function FinderFilterBar"),
    );
    expect(formSrc).not.toContain("onApply");
    expect(formSrc.match(/setDraft\(/g)!.length).toBeGreaterThanOrEqual(12);
    // Aplicar: onApply(draft) then close
    expect(src).toMatch(/onApply\(draft\);\s*setOpen\(false\);/);
    // closing (Esc / X / overlay) only toggles `open`; it never resets the draft
    expect(src).toContain("<Dialog open={open} onOpenChange={setOpen}>");
    // dialog 'Limpar' resets the draft only
    expect(src).toContain("onClick={() => setDraft(DEFAULT_FILTERS)}");
    // bar 'Limpar filtros' clears applied + draft; a chip clears just its key
    expect(src).toMatch(/onApply\(DEFAULT_FILTERS\);\s*setDraft\(DEFAULT_FILTERS\);/);
    expect(src).toMatch(
      /const next = clearKey\(applied, k\);\s*onApply\(next\);\s*setDraft\(next\);/,
    );
    // the draft lives in TeamFinder, so it survives the dialog unmounting
    const finder = read("src/components/team/TeamFinder.tsx");
    expect(finder).toContain("const [draft, setDraft] = useState");
  });

  it("mobile: the dialog fits the viewport and scrolls inside; actions stay reachable", () => {
    const src = panelSrc();
    expect(src).toContain("max-h-[92dvh] w-[calc(100vw-1rem)]");
    expect(src).toContain("min-h-0 flex-1 overflow-y-auto");
    expect(src).toContain("flex flex-col gap-2 sm:flex-row sm:items-center");
  });

  it("works in all 5 locales", () => {
    for (const l of LOCALES) {
      expect(bar(DEFAULT_FILTERS, l)).toContain(tr(l, "m3.tf.filters")!);
      expect(form(DEFAULT_FILTERS, l)).toContain(tr(l, "m3.tf.group.competitive")!);
      for (const k of ["m3.tf.apply", "m3.tf.clear", "m3.tf.clearAll", "m3.tf.dialogHint"])
        expect(tr(l, k), `${l} ${k}`).toBeTruthy();
    }
  });
});

// ───────────────────────────── "Meu time" card ─────────────────────────────
describe("/profile — Meu time card", () => {
  const attr = (h: string, sel: string) => new RegExp(`<a[^>]*${sel}[^>]*>`).exec(h)?.[0] ?? "";
  it("without a team: compact card, two actions, no LFT editor inside", () => {
    const h = html(<ProfileTeamCard />, { team: null });
    expect(h).toContain('data-profile-team-card="none"');
    expect(h).toContain("Você ainda não tem um time.");
    expect(h).toContain(
      "Encontre uma equipe para jogar junto ou crie seu próprio time e convide outros jogadores.",
    );
    expect(attr(h, "data-profile-find-team")).toContain('href="/teams"');
    expect(attr(h, "data-profile-create-team")).toContain('href="/team/activate"');
    expect(h).not.toContain("data-lft-editor");
    expect(h.match(/<a /g)!.length).toBe(2);
  });

  it("the LFT card left /profile and lives on the player hub (/team), not in a /teams tab", () => {
    expect(read("src/routes/_authenticated/profile.tsx")).not.toMatch(/Lft|data-profile-lft/);
    const finder = read("src/components/team/TeamFinder.tsx");
    expect(finder).not.toMatch(/tabBtn\("lft"|LftPanel|LftEditor|<aside/);
    expect(finder).toMatch(
      /tabBtn\("teams"[\s\S]*tabBtn\("applications", "team\.finder\.tabApplications"\)/,
    );
    const hub = read("src/components/team/PlayerHub.tsx");
    expect(hub).toMatch(/data-player-cards[\s\S]*<\/ul>\s*<LftCard \/>/);
    expect(hub).not.toContain("LftQuickControls");
    const card = read("src/components/team/LftCard.tsx");
    expect(card).toMatch(/id="lft"[\s\S]*data-lft-panel[\s\S]*<LftEditor \/>/);
    expect(read("src/components/team/LftEditor.tsx")).toMatch(
      /lg:grid-cols-2" data-lft-columns[\s\S]*data-lft-col="left"[\s\S]*data-lft-col="right"/,
    );
  });

  it("with a team: name, tag, public flag, open team and settings", () => {
    const h = html(<ProfileTeamCard />, {
      team: {
        name: "Zabumba Test Squad",
        tag: "ZTS",
        myRole: "owner",
        status: "active",
        me: { showPublicly: true },
      },
    });
    expect(h).toContain('data-profile-team-card="team"');
    expect(h).toContain("Zabumba Test Squad");
    expect(h).toContain("[ZTS]");
    expect(h).toContain("data-profile-team-public");
    expect([...h.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1])).toEqual([
      "/team",
      "/team/settings",
    ]);
  });

  it("loading and error states", () => {
    expect(html(<ProfileTeamCard />)).toContain('data-profile-team-card="loading"');
    expect(html(<ProfileTeamCard />, { team: new Error("boom") })).toContain(
      'data-profile-team-card="error"',
    );
  });

  it("association comes from getMyTeam (team_members), never from free text", () => {
    const src = read("src/components/team/ProfileTeamCard.tsx");
    expect(src).toContain("queryFn: () => getMyTeam()");
    expect(src).not.toMatch(/profile\.team|teamName/);
  });

  it("texts exist in all 5 locales", () => {
    for (const l of LOCALES)
      for (const k of [
        "m3.tp.noTeamTitle",
        "m3.tp.noTeamBody",
        "m3.tp.findTeam",
        "m3.tp.createTeam",
      ])
        expect(tr(l, k), `${l} ${k}`).toBeTruthy();
  });
});

describe("LFT quick controls and public profile → Procurando time (21/12/2026)", () => {
  it("/teams: public switch + 'Editar perfil LFT' on the search row, linking to /team#lft", () => {
    const quick = read("src/components/team/LftQuickControls.tsx");
    expect(quick).toContain("data-lft-quick-public");
    expect(quick).toContain('<Link to="/team" hash="lft"');
    expect(quick).toContain("h-11");
    expect(read("src/components/team/TeamFinder.tsx")).toContain("extra={<LftQuickControls />}");
    expect(read("src/components/team/FinderFilterPanel.tsx")).toMatch(
      /data-finder-search[\s\S]*\{extra\}/,
    );
  });

  it("'Candidaturas e Convites': applications and invites side by side; /team/invites redirects", () => {
    const finder = read("src/components/team/TeamFinder.tsx");
    expect(finder).toMatch(
      /data-finder-applications-invites[\s\S]*data-finder-col="applications"[\s\S]*<MyApplicationsList \/>[\s\S]*data-finder-col="invites"[\s\S]*<MyTeamInvites \/>/,
    );
    const hub = read("src/components/team/PlayerHub.tsx");
    expect(hub).toMatch(
      /to="\/teams"\s+search=\{\{ tab: "applications" \}\}\s+title="team\.player\.invites\.title"/,
    );
    expect(read("src/routes/_authenticated/team.invites.tsx")).toMatch(
      /redirect\(\{ to: "\/teams", search: \{ tab: "applications" \}/,
    );
    expect(read("src/config/navigation.ts")).not.toContain("/team/invites");
    expect(read("src/routes/_authenticated/teams.index.tsx")).toContain("initialTab={tab}");
  });

  it("turning the public profile on selects 'looking', whatever was selected", async () => {
    const { lookingAfterPublic, EMPTY_LFT } = await import("@/components/team/lftAutoLooking");
    expect(lookingAfterPublic(null)).toEqual({ ...EMPTY_LFT, status: "looking" });
    for (const status of ["unavailable", "open_to_offers", "tryout"] as const) {
      const cur = { ...EMPTY_LFT, status, title: "IGL", maps: ["mirage"] as LftProfile["maps"] };
      expect(lookingAfterPublic(cur)).toEqual({ ...cur, status: "looking" });
    }
    expect(read("src/components/profile/PublicProfileToggle.tsx")).toMatch(
      /if \(next\.isPublic\) void setLftLookingAfterPublicOn\(qc\)/,
    );
  });
});
