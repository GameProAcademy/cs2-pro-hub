// @vitest-environment happy-dom
/**
 * /teams compact filters (dialog, draft, chips, count, clear) and the compact "Meu time" card.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { act, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

const { FinderFilterBar } = await import("@/components/team/FinderFilterPanel");
const { ProfileTeamCard, ProfileLftCard } = await import("@/components/team/ProfileTeamCard");

const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const tr = (l: Locale, k: string) => (dictionaries[l] as Record<string, string>)[k];
const read = (p: string) => readFileSync(p, "utf8");

let root: Root | null = null;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  getMyTeam.mockReset();
});

async function mount(node: ReactNode, locale: Locale = "pt-BR") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root = createRoot(host);
    root.render(
      <QueryClientProvider client={qc}>
        <I18nProvider initialLocale={locale}>{node}</I18nProvider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const $$ = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)];
async function click(sel: string) {
  const el = $(sel);
  if (!el) throw new Error(`missing ${sel}`);
  await act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 10));
  });
}

/** Same wiring as TeamFinder: applied filters + a draft that survives closing the dialog. */
let lastApplied: FinderFilters = DEFAULT_FILTERS;
function Harness({ initial = DEFAULT_FILTERS }: { initial?: FinderFilters }) {
  const [f, setF] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  lastApplied = f;
  return (
    <FinderFilterBar
      applied={f}
      onApply={setF}
      draft={draft}
      setDraft={setDraft}
      open={open}
      setOpen={setOpen}
      search={search}
      setSearch={setSearch}
    />
  );
}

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
describe("/teams filter dialog", () => {
  it("compact bar: search, Filtros, no count and no chips by default", async () => {
    await mount(<Harness />);
    expect($("[data-finder-search]")).not.toBeNull();
    expect($("[data-finder-open-filters]")?.textContent).toContain("Filtros");
    expect($("[data-finder-active-count]")).toBeNull();
    expect($("[data-finder-clear]")).toBeNull();
    expect($("[data-finder-dialog]")).toBeNull();
  });

  it("opens grouped filters; applies only on 'Aplicar filtros'", async () => {
    await mount(<Harness />);
    await click("[data-finder-open-filters]");
    expect($$("[data-filter-group]").map((e) => e.dataset["filterGroup"])).toEqual([
      "profile",
      "roster",
      "availability",
      "competitive",
    ]);
    await click('[data-filter-chip="role:awp"]');
    await click('[data-filter-chip="map:mirage"]');
    expect($('[data-filter-chip="role:awp"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(activeCount(lastApplied)).toBe(0); // still a draft
    await click("[data-finder-apply]");
    expect(lastApplied.role).toBe("awp");
    expect(lastApplied.map).toBe("mirage");
    expect($("[data-finder-dialog]")).toBeNull();
    expect($("[data-finder-active-count]")?.textContent).toBe("2");
    expect($$("[data-finder-chip]").map((e) => e.dataset["finderChip"])).toEqual(["role", "map"]);
  });

  it("keeps the draft when the dialog is closed without applying and reopened", async () => {
    await mount(<Harness />);
    await click("[data-finder-open-filters]");
    await click('[data-filter-chip="day:5"]');
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    });
    expect($("[data-finder-dialog]")).toBeNull();
    expect(lastApplied.day).toBeNull();
    await click("[data-finder-open-filters]");
    expect($('[data-filter-chip="day:5"]')?.getAttribute("aria-pressed")).toBe("true");
  });

  it("'Limpar' in the dialog resets the draft only; the bar's button clears everything", async () => {
    const start = setKey(setKey(DEFAULT_FILTERS, "role", "igl"), "recruitingOnly", true);
    await mount(<Harness initial={start} />);
    expect($("[data-finder-active-count]")?.textContent).toBe("2");
    await click("[data-finder-open-filters]");
    await click("[data-finder-dialog-clear]");
    expect($('[data-filter-chip="role:igl"]')?.getAttribute("aria-pressed")).toBe("false");
    expect(lastApplied.role).toBe("igl"); // not applied yet
    await click("[data-finder-apply]");
    expect(activeCount(lastApplied)).toBe(0);

    await act(async () => root!.unmount());
    host = document.createElement("div");
    document.body.appendChild(host);
    await mount(<Harness initial={start} />);
    await click("[data-finder-clear]");
    expect(activeCount(lastApplied)).toBe(0);
    expect($("[data-finder-active-chips]")).toBeNull();
  });

  it("a summary chip removes just its own filter", async () => {
    const start = setKey(setKey(DEFAULT_FILTERS, "period", "night"), "teamType", "competitive");
    await mount(<Harness initial={start} />);
    await click('[data-finder-chip="period"]');
    expect(lastApplied.period).toBeNull();
    expect(lastApplied.teamType).toBe("competitive");
  });

  it("mobile: the dialog fits the viewport and scrolls inside; actions stay reachable", () => {
    const src = read("src/components/team/FinderFilterPanel.tsx");
    expect(src).toContain("max-h-[92dvh] w-[calc(100vw-1rem)]");
    expect(src).toContain("min-h-0 flex-1 overflow-y-auto");
    expect(src).toContain("flex flex-col gap-2 sm:flex-row sm:items-center");
  });

  it("works in all 5 locales", async () => {
    for (const l of LOCALES) {
      await mount(<Harness />, l);
      expect($("[data-finder-open-filters]")?.textContent).toContain(tr(l, "m3.tf.filters")!);
      await click("[data-finder-open-filters]");
      expect($("[data-finder-apply]")?.textContent).toContain(tr(l, "m3.tf.apply")!);
      expect(document.body.textContent).toContain(tr(l, "m3.tf.group.competitive")!);
      await act(async () => root!.unmount());
      document.body.innerHTML = "";
      host = document.createElement("div");
      document.body.appendChild(host);
    }
  });
});

// ───────────────────────────── "Meu time" card ─────────────────────────────
describe("/profile — Meu time card", () => {
  it("without a team: compact card, two actions, no LFT editor inside", async () => {
    getMyTeam.mockResolvedValue(null);
    await mount(<ProfileTeamCard />);
    const card = $('[data-profile-team-card="none"]')!;
    expect(card.textContent).toContain("Você ainda não tem um time.");
    expect(card.textContent).toContain(
      "Encontre uma equipe para jogar junto ou crie seu próprio time e convide outros jogadores.",
    );
    expect(card.querySelector("[data-profile-find-team]")?.getAttribute("href")).toBe("/teams");
    expect(card.querySelector("[data-profile-create-team]")?.getAttribute("href")).toBe(
      "/team/activate",
    );
    expect(card.querySelector("[data-lft-editor]")).toBeNull();
    expect(card.querySelectorAll("a").length).toBe(2);
  });

  it("the LFT editor stays on the profile, in its own card, only without a team", async () => {
    getMyTeam.mockResolvedValue(null);
    await mount(<ProfileLftCard />);
    expect($("[data-profile-lft] [data-lft-editor]")).not.toBeNull();
    document.body.innerHTML = "";
    host = document.createElement("div");
    document.body.appendChild(host);
    getMyTeam.mockResolvedValue({ name: "X" });
    await mount(<ProfileLftCard />);
    expect($("[data-profile-lft]")).toBeNull();
    expect(read("src/routes/_authenticated/profile.tsx")).toContain("<ProfileLftCard />");
  });

  it("with a team: name, tag, role, status, visibility, open team and settings", async () => {
    getMyTeam.mockResolvedValue({
      name: "Zabumba Test Squad",
      tag: "ZTS",
      myRole: "owner",
      status: "active",
      me: { showPublicly: true },
    });
    await mount(<ProfileTeamCard />);
    const card = $('[data-profile-team-card="team"]')!;
    expect(card.textContent).toContain("Zabumba Test Squad");
    expect(card.textContent).toContain("[ZTS]");
    expect(card.querySelector("[data-profile-team-public]")).not.toBeNull();
    expect([...card.querySelectorAll("a")].map((a) => a.getAttribute("href"))).toEqual([
      "/team",
      "/team/settings",
    ]);
  });

  it("loading and error states", async () => {
    getMyTeam.mockReturnValue(new Promise(() => undefined));
    await mount(<ProfileTeamCard />);
    expect($('[data-profile-team-card="loading"]')).not.toBeNull();
    act(() => root!.unmount());
    document.body.innerHTML = "";
    host = document.createElement("div");
    document.body.appendChild(host);
    getMyTeam.mockRejectedValue(new Error("boom"));
    await mount(<ProfileTeamCard />);
    expect($('[data-profile-team-card="error"]')).not.toBeNull();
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
