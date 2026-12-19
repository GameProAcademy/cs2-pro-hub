/**
 * VGL team public profile + dashboard (2026-12-10): "Ver perfil público", public-by-default,
 * standardized public header, share bar, automatic CS2 map art, "Próximos eventos", i18n.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import { mapAssets } from "@/lib/cs2/assets";
import { upcoming, CALENDAR_KINDS, type CalendarEvent } from "@/lib/team/teamCalendar";
import {
  stableHash,
  TEAM_FALLBACK_MAPS,
  teamBannerSource,
  teamFallbackMap,
} from "@/lib/team/teamBanner";
import type { MyTeamView } from "@/lib/team/teamCore.functions";
import type { PublicTeam } from "@/lib/team/teamPublic.functions";

vi.mock("@tanstack/react-router", async (orig) => {
  const a = await orig<typeof import("@tanstack/react-router")>();
  return {
    ...a,
    Link: ({
      children,
      className,
      to,
      search,
      ...rest
    }: {
      children: React.ReactNode;
      className?: string;
      to?: string;
      search?: Record<string, unknown>;
    } & Record<string, unknown>) => (
      <a
        href={`${to ?? "#"}${search ? `?${new URLSearchParams(search as Record<string, string>)}` : ""}`}
        className={className}
        {...rest}
      >
        {children}
      </a>
    ),
    useNavigate: () => () => undefined,
  };
});
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
  },
}));

const { TeamHero, UpcomingEvents, publicProfileHref, DASHBOARD_EVENTS_LIMIT } =
  await import("@/components/team/TeamDashboard");
const { PublicTeamView } = await import("@/components/team/PublicTeamView");
const { PublicTeamShell, teamCtaTarget } = await import("@/components/team/PublicTeamShell");
const { shareUrl, copyText } = await import("@/components/publicProfile/ShareBar");

const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const read = (p: string) => readFileSync(p, "utf8");
const tr = (l: Locale, k: string) => (dictionaries[l] as Record<string, string>)[k];

function wrap(node: React.ReactNode, qc = new QueryClient(), locale: Locale = "pt-BR") {
  return renderToString(
    <QueryClientProvider client={qc}>
      <I18nProvider initialLocale={locale}>{node}</I18nProvider>
    </QueryClientProvider>,
  );
}

function myTeam(over: Partial<MyTeamView> = {}): MyTeamView {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "zabumba-test-squad",
    name: "Zabumba Test Squad",
    logoUrl: null,
    bannerUrl: null,
    tag: "ZTS",
    status: "active",
    coachMode: "none",
    suspendedReason: null,
    myRole: "owner",
    canInvite: true,
    members: [],
    profile: {
      description: "",
      history: "",
      goals: "",
      region: "south_america",
      country: "BR",
      languages: ["pt"],
      teamType: null,
      contact: {},
    },
    isPublic: true,
    publishBlocked: false,
    me: {
      memberId: "m1",
      showPublicly: true,
      fanoutOptOut: false,
      uploadAsTeam: true,
      canUploadDemo: true,
    },
    ...over,
  } as MyTeamView;
}

function publicTeam(over: Partial<PublicTeam> = {}): PublicTeam {
  return {
    slug: "zabumba-test-squad",
    name: "Zabumba Test Squad",
    tag: "ZTS",
    description: "",
    history: "",
    goals: "",
    region: "south_america",
    country: "BR",
    languages: ["pt"],
    teamType: "competitive",
    coachMode: "none",
    logoUrl: null,
    bannerUrl: null,
    contact: {},
    recruiting: true,
    members: [
      {
        nickname: "zabumba10",
        publicId: null,
        adminRole: "owner",
        rosterType: "starter",
        isCoach: false,
        sportRoles: [],
      },
    ],
    stats: { state: "UNAVAILABLE" },
    ...over,
  };
}

afterEach(() => vi.unstubAllGlobals());

// ─────────────────────────────── visibility ───────────────────────────────
describe("public profile visibility", () => {
  it("the dashboard button follows the server state (on / off / blocked / not active)", () => {
    expect(publicProfileHref(myTeam())).toBe("/t/zabumba-test-squad");
    expect(publicProfileHref(myTeam({ isPublic: false }))).toBeNull();
    expect(publicProfileHref(myTeam({ publishBlocked: true }))).toBeNull();
    expect(publicProfileHref(myTeam({ status: "suspended" as MyTeamView["status"] }))).toBeNull();
  });

  it("'Ver perfil público' is rendered only when the profile is public", () => {
    const on = wrap(<TeamHero team={myTeam()} />);
    expect(on).toContain("data-team-view-public");
    expect(on).toContain('href="/t/zabumba-test-squad"');
    expect(on).toContain("Ver perfil público");
    const off = wrap(<TeamHero team={myTeam({ isPublic: false })} />);
    expect(off).not.toContain("data-team-view-public");
    expect(off).toContain('data-team-public-state="private"');
  });

  it("new teams are public by default; existing explicit choices are not rewritten", () => {
    const mig = read("supabase/migrations/20261210090000_team_public_profile_vgl.sql");
    expect(mig).toContain("ALTER TABLE public.teams ALTER COLUMN is_public SET DEFAULT true;");
    // no data rewrite of is_public anywhere in the migration
    expect(mig).not.toMatch(/UPDATE\s+public\.teams\s+SET\s+is_public/i);
    // create_team relies on the column default (it never lists is_public)
    const create = read("supabase/migrations/20261208100000_team_t1_foundation.sql");
    const insert = create.slice(create.indexOf("INSERT INTO public.teams ("));
    expect(insert.slice(0, insert.indexOf("RETURNING"))).not.toContain("is_public");
  });

  it("a hidden profile is unreachable: the only public reader checks status, flag and block", () => {
    const reader = read("src/lib/team/teamPublic.functions.ts");
    expect(reader).toContain(
      'if (!t || t.status !== "active" || !t.is_public || t.publish_blocked) return null;',
    );
    expect(read("src/lib/team/teamFinder.functions.ts")).toContain('.eq("is_public", true)');
    // the public page renders the not-found state for anything else
    const qc = new QueryClient();
    qc.setQueryData(["public-team", "hidden-team"], { state: "NOT_FOUND" });
    expect(wrap(<PublicTeamView slug="hidden-team" />, qc)).toContain(
      'data-public-team="not-found"',
    );
  });
});

// ─────────────────────────────── public header ───────────────────────────────
describe("public team header (player-profile pattern)", () => {
  function render(team = publicTeam(), locale: Locale = "pt-BR") {
    const qc = new QueryClient();
    qc.setQueryData(["public-team", team.slug], { state: "OK", team });
    return wrap(
      <PublicTeamShell>
        <PublicTeamView slug={team.slug} />
      </PublicTeamShell>,
      qc,
      locale,
    );
  }

  it("shows the team's public identity: name, tag, region, country, language, type, recruiting", () => {
    const html = render();
    expect(html).toContain("data-public-team-identity");
    expect(html).toContain("Zabumba Test Squad");
    expect(html).toContain("data-public-team-tag");
    expect(html).toContain('data-public-region="south_america"');
    // UX 1.1: the country is the flag on the team photo, not a chip
    expect(html).not.toContain("data-public-country");
    expect(html).toContain('data-public-language="pt"');
    expect(html).toContain('data-public-team-type="competitive"');
    expect(html).toContain('data-public-recruiting="true"');
    // UX 1.1: a visitor (no session) sees "Quero fazer parte deste time" next to the badge
    expect(html).toContain('data-team-join-cta="join"');
    expect(html).toContain("Quero fazer parte deste time");
    expect(html).toContain('data-public-team-logo="default"');
  });

  it("UX 1.1: a team that is not recruiting offers 'Entrar em contato com o time' instead", () => {
    const html = render(publicTeam({ recruiting: false }));
    expect(html).toContain('data-team-join-cta="contact"');
    expect(html).toContain("Entrar em contato com o time");
    expect(html).not.toContain('data-team-join-cta="join"');
  });

  it("custom banner wins; without it the same automatic map as the dashboard", () => {
    const custom = render(publicTeam({ bannerUrl: "https://cdn.example.com/b.webp" }));
    expect(custom).toContain('data-team-banner="custom"');
    expect(custom).toContain("https://cdn.example.com/b.webp");
    const auto = render();
    const map = teamFallbackMap("zabumba-test-squad");
    expect(auto).toContain('data-team-banner="map"');
    expect(auto).toContain(`data-team-banner-map="${map}"`);
    const dash = wrap(<TeamHero team={myTeam()} />);
    expect(dash).toContain(`data-team-banner-map="${map}"`);
  });

  it("top bar: brand, language selector and 'Criar o meu Time no CS2 INSIGHTS'", () => {
    const html = render();
    expect(html).toContain("data-public-topbar");
    expect(html).toContain("Criar o meu Time no CS2 INSIGHTS");
    expect(html).toContain('data-team-create-cta="register"');
    expect(render(publicTeam(), "en")).toContain("Create my Team on CS2 INSIGHTS");
    // the player page keeps its own button
    expect(read("src/components/publicProfile/PublicProfileView.tsx")).toContain(
      '<Link to="/register">{t("vgl5.pub.cta")}</Link>',
    );
  });

  it("CTA goes to sign-up for visitors and to the guarded activation flow when signed in", () => {
    expect(teamCtaTarget(false)).toBe("/register");
    expect(teamCtaTarget(true)).toBe("/team/activate");
    // activation keeps its gate: members of a team are sent back to /team
    expect(read("src/components/team/PlayerOnlyGate.tsx")).toContain('notice: "already-member"');
  });

  it("layout guards against overlap on narrow screens", () => {
    const view = read("src/components/team/PublicTeamView.tsx");
    expect(view).toContain("break-words font-display");
    expect(view).toContain("flex-col gap-6 lg:flex-row");
    expect(view).toContain("min-w-0");
    expect(read("src/components/team/PublicTeamShell.tsx")).toContain(
      "flex flex-wrap items-center justify-between",
    );
  });
});

// ─────────────────────────────── share ───────────────────────────────
describe("share the public team profile", () => {
  const url = "https://gamepro.network/t/zabumba-test-squad";
  const text = "Conheça o time Zabumba Test Squad no CS2 INSIGHTS";

  it("same five networks as the player profile, with the team address", () => {
    expect(shareUrl("whatsapp", url, text)).toBe(
      `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`,
    );
    expect(shareUrl("telegram", url, text)).toContain(
      `t.me/share/url?url=${encodeURIComponent(url)}`,
    );
    expect(shareUrl("x", url, text)).toContain(
      `twitter.com/intent/tweet?url=${encodeURIComponent(url)}`,
    );
    expect(shareUrl("facebook", url, text)).toContain(`sharer.php?u=${encodeURIComponent(url)}`);
    expect(shareUrl("reddit", url, text)).toContain(`submit?url=${encodeURIComponent(url)}`);
  });

  it("the page uses the shared ShareBar with /t/<slug> (copy + native + 5 networks)", () => {
    const qc = new QueryClient();
    qc.setQueryData(["public-team", "zabumba-test-squad"], { state: "OK", team: publicTeam() });
    const html = wrap(<PublicTeamView slug="zabumba-test-squad" />, qc);
    expect(html).toContain("data-public-share");
    for (const n of ["whatsapp", "telegram", "x", "facebook", "reddit", "copy"])
      expect(html).toContain(`data-share="${n}"`);
    const view = read("src/components/team/PublicTeamView.tsx");
    expect(view).toContain("path={`/t/${team.slug}`}");
    const bar = read("src/components/publicProfile/ShareBar.tsx");
    expect(bar).toContain('typeof navigator.share === "function"');
    expect(bar).toContain('data-share="native"');
  });

  it("copy uses the Clipboard API, and falls back when it is missing", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(await copyText(url)).toBe(true);
    expect(writeText).toHaveBeenCalledWith(url);

    const ta = { value: "", setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn(), style: {} };
    const execCommand = vi.fn(() => true);
    vi.stubGlobal("navigator", {});
    vi.stubGlobal("document", {
      createElement: () => ta,
      body: { appendChild: vi.fn() },
      execCommand,
    });
    expect(await copyText(url)).toBe(true);
    expect(ta.value).toBe(url);
    expect(execCommand).toHaveBeenCalledWith("copy");
  });

  it("share text names the team in all 5 locales and carries no private data", () => {
    for (const l of LOCALES) expect(tr(l, "m3.tp.shareText")).toContain("{name}");
    // only the whitelisted PublicTeam view reaches the page: no SteamID / user ids exist there
    const reader = read("src/lib/team/teamPublic.functions.ts");
    const view = reader.slice(
      reader.indexOf("export interface PublicTeam {"),
      reader.indexOf("export type PublicTeamResult"),
    );
    expect(view).not.toMatch(/steam|userId|email/i);
  });
});

// ─────────────────────────────── automatic map art ───────────────────────────────
describe("automatic CS2 map art when there is no banner", () => {
  it("picks an existing project asset, stable for the same team", () => {
    for (const m of TEAM_FALLBACK_MAPS) expect(mapAssets(m)).not.toBeNull();
    const a = teamFallbackMap("zabumba-test-squad");
    expect(a).not.toBeNull();
    for (let i = 0; i < 20; i += 1) expect(teamFallbackMap("zabumba-test-squad")).toBe(a);
    expect(stableHash("x")).toBe(stableHash("x"));
  });

  it("spreads different teams over several maps", () => {
    const seen = new Set(
      Array.from({ length: 80 }, (_, i) => teamFallbackMap(`team-${i}`)).filter(Boolean),
    );
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  it("custom banner has priority; removing it restores the same automatic map", () => {
    expect(teamBannerSource("https://x.example.com/b.png", "s")).toEqual({
      kind: "custom",
      url: "https://x.example.com/b.png",
    });
    const auto = teamBannerSource(null, "zabumba-test-squad");
    expect(auto.kind).toBe("map");
    // a broken custom image falls back to the map, never to another team's picture
    expect(
      teamBannerSource("https://x.example.com/b.png", "zabumba-test-squad", { customFailed: true }),
    ).toEqual(auto);
  });

  it("a transient map load error never hides the art; only the owner's banner falls back", () => {
    const art = read("src/components/team/TeamBannerArt.tsx");
    expect(art).toContain(
      'onError={shown.kind === "custom" ? () => setCustomFailed(true) : undefined}',
    );
    expect(art).not.toContain("setMapFailed");
    // the gradient is always painted under the image
    expect(art.indexOf("from-side-t/30 via-background to-side-ct/30")).toBeLessThan(
      art.indexOf("<img"),
    );
  });

  it("falls back to the gradient when no asset is available", () => {
    expect(teamFallbackMap("zabumba-test-squad", () => false)).toBeNull();
    expect(teamFallbackMap("", () => true)).toBeNull();
    // only available maps are eligible
    expect(teamFallbackMap("zabumba-test-squad", (m) => m === "de_nuke")).toBe("de_nuke");
  });

  it("no upload, no stored record: the choice is computed; banner removal is owner-only", () => {
    const lib = read("src/lib/team/teamBanner.ts");
    expect(lib).not.toMatch(/\.upload\(|\.insert\(|\.from\(/);
    const mig = read("supabase/migrations/20261210090000_team_public_profile_vgl.sql");
    expect(mig).toContain("_t := public.team_require_owner(_team_id);");
    expect(mig).toContain(
      "REVOKE ALL ON FUNCTION public.clear_team_media(uuid, text) FROM PUBLIC, anon;",
    );
    const fn = read("src/lib/team/teamPublic.functions.ts");
    expect(fn).toContain('db.rpc("clear_team_media"');
    expect(fn).toContain("old.startsWith(`${data.teamId}/${data.kind}-`)");
    expect(read("src/components/team/TeamSettings.tsx")).toContain("data-team-banner-remove");
  });
});

// ─────────────────────────────── upcoming events ───────────────────────────────
describe("'Próximos eventos' on the dashboard", () => {
  const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
  const at = (h: number) => new Date(NOW + h * 3_600_000).toISOString();
  const ev = (id: string, kind: CalendarEvent["kind"], h: number, dur = 2): CalendarEvent => ({
    id,
    kind,
    title: `${kind} ${id}`,
    startsAt: at(h),
    endsAt: at(h + dur),
  });

  it("includes every kind the calendar supports, soonest first", () => {
    const list = [
      ev("5", "other", 50),
      ev("2", "match", 5),
      ev("4", "tryout", 30),
      ev("1", "practice", 1),
      ev("3", "review", 20),
    ];
    const out = upcoming(list, NOW, { limit: 300 });
    expect(out.map((e) => e.kind)).toEqual(["practice", "match", "review", "tryout", "other"]);
    expect(new Set(out.map((e) => e.kind))).toEqual(new Set(CALENDAR_KINDS));
  });

  it("past events drop out, a live one stays, a removed one does not exist", () => {
    const list = [ev("old", "match", -30), ev("live", "practice", -1, 3), ev("next", "review", 3)];
    expect(upcoming(list, NOW, { limit: 300 }).map((e) => e.id)).toEqual(["live", "next"]);
    // deletion removes the row (saveTeamEvent/deleteTeamEvent), so nothing to filter
    expect(upcoming([], NOW)).toEqual([]);
  });

  function renderCard(events: CalendarEvent[], staff = true, locale: Locale = "pt-BR") {
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
    const qc = new QueryClient();
    qc.setQueryData(["team", "events", "t1", "upcoming"], { events, staff });
    const html = wrap(<UpcomingEvents teamId="t1" staff={staff} />, qc, locale);
    vi.useRealTimers();
    return html;
  }

  it("renders real calendar items of all kinds with title, kind, date and countdown", () => {
    const html = renderCard([ev("a", "practice", 2), ev("b", "match", 26), ev("c", "other", 60)]);
    expect(html).toContain("Próximos eventos");
    expect(html).toContain('data-next-event="practice"');
    expect(html).toContain('data-next-event="match"');
    expect(html).toContain('data-next-event="other"');
    expect(html).toContain("Treino");
    expect(html).toContain("Partida oficial");
    expect(html.indexOf('data-next-event="practice"')).toBeLessThan(
      html.indexOf('data-next-event="match"'),
    );
  });

  it("caps the list and points to the calendar for the rest", () => {
    const many = Array.from({ length: DASHBOARD_EVENTS_LIMIT + 3 }, (_, i) =>
      ev(String(i), "practice", i + 1),
    );
    const html = renderCard(many);
    expect(html.match(/data-next-event=/g)?.length).toBe(DASHBOARD_EVENTS_LIMIT);
    expect(html).toContain('data-team-more-events="3"');
  });

  it("empty state keeps 'Abrir calendário' and offers 'Agendar evento' to staff", () => {
    const html = renderCard([]);
    expect(html).toContain("data-team-no-events");
    expect(html).toContain("Nenhum evento agendado.");
    expect(html).toContain('href="/team/calendar"');
    expect(html).toContain('href="/team/calendar?new=1"');
    expect(renderCard([], false)).not.toContain("data-team-schedule-event");
  });

  it("'Agendar evento' opens the calendar's own form (no parallel form)", () => {
    expect(read("src/routes/_authenticated/team.calendar.tsx")).toContain(
      "openCreate={search.new === 1}",
    );
    expect(read("src/components/team/TeamCalendar.tsx")).toContain(
      "const [creating, setCreating] = useState(openCreate);",
    );
    expect(read("src/components/team/TeamDashboard.tsx")).not.toContain("saveTeamEvent");
  });

  it("time zone: card and calendar format event instants in the viewer's zone (no override)", () => {
    const dash = read("src/components/team/TeamDashboard.tsx");
    const cal = read("src/components/team/TeamCalendar.tsx");
    // the calendar's event hours: viewer's Intl, no timeZone (its UTC uses only label day keys)
    expect(cal).toContain(
      'new Intl.DateTimeFormat(intlTag, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso))',
    );
    const block = dash.slice(dash.indexOf("const when = new Intl.DateTimeFormat"));
    expect(block.slice(0, block.indexOf("});"))).not.toContain("timeZone");
    // same instant → same wall-clock hour in both formats
    const iso = "2026-12-20T23:30:00.000Z";
    const hm = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(
      new Date(iso),
    );
    const full = new Intl.DateTimeFormat("pt-BR", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
    expect(full).toContain(hm);
  });

  it("refreshes with the calendar and stays inside the team (same query + RLS)", () => {
    const dash = read("src/components/team/TeamDashboard.tsx");
    expect(dash).toContain('queryKey: ["team", "events", teamId, "upcoming"]');
    expect(read("src/components/team/TeamCalendar.tsx")).toContain(
      'qc.invalidateQueries({ queryKey: ["team", "events", teamId] })',
    );
    expect(read("src/lib/team/teamOpponents.functions.ts")).toContain(
      '.eq("team_id", data.teamId)',
    );
    expect(
      read("supabase/migrations/20261209030000_team_t14_t15_opponents_calendar.sql"),
    ).toContain(
      "CREATE POLICY team_events_read ON public.team_events FOR SELECT TO authenticated\n  USING (public.is_team_member(team_id)",
    );
  });

  it("works in every locale", () => {
    for (const l of LOCALES) {
      const html = renderCard([ev("a", "review", 2)], true, l);
      expect(html).toContain(tr(l, "m3.dash.nextEvents")!);
      expect(html).toContain(tr(l, "team.cal.kind.review")!);
    }
  });
});

// ─────────────────────────────── i18n ───────────────────────────────
describe("i18n — 5 locales", () => {
  const KEYS = [
    "m3.tp.viewPublic",
    "m3.tp.cta",
    "m3.tp.eyebrow",
    "m3.tp.shareText",
    "m3.tp.removeBanner",
    "m3.tp.bannerAuto",
    "m3.dash.nextEvents",
    "m3.dash.nextEventsEmpty",
    "m3.dash.scheduleEvent",
    "m3.dash.moreEvents",
    "m3.dash.openCalendar",
    "vgl52.share.title",
    "vgl52.share.copy",
    "vgl52.share.copied",
    "vgl52.share.more",
  ];
  it("every key exists and is translated", () => {
    for (const l of LOCALES) for (const k of KEYS) expect(tr(l, k), `${l} ${k}`).toBeTruthy();
    expect(tr("pt-BR", "m3.tp.cta")).toBe("Criar o meu Time no CS2 INSIGHTS");
    expect(tr("pt-BR", "m3.dash.nextEvents")).toBe("Próximos eventos");
    expect(tr("en", "m3.tp.viewPublic")).toBe("View public profile");
    expect(new Set(LOCALES.map((l) => tr(l, "m3.tp.cta"))).size).toBeGreaterThanOrEqual(4);
  });
  it("no hard-coded Portuguese in the new UI", () => {
    for (const f of [
      "src/components/team/TeamDashboard.tsx",
      "src/components/team/PublicTeamView.tsx",
      "src/components/team/PublicTeamShell.tsx",
      "src/components/team/TeamBannerArt.tsx",
    ]) {
      const src = read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(src).not.toMatch(/>\s*(Próximos|Ver perfil|Criar o meu|Agendar|Nenhum evento)/);
    }
  });
});
