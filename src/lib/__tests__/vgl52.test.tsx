/** VGL 5.2 — owner's visual adjustments (28/11/2026): wiring, behaviour and five languages. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type React from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import { dayPeriod } from "@/lib/greeting";
import { buildPlayerDnaV3, asRealPlayerDna } from "@/lib/playerDnaV3";
import type { OverviewMatch } from "@/lib/playerOverview";
import { buildProScore, type ProScore } from "@/lib/proScore";
import { GOAL_CODES } from "@/lib/profile/taxonomy";
import { buildPublicProfile, type PublicProfile } from "@/lib/publicProfile/publicProfile";

vi.mock("@tanstack/react-router", async (orig) => {
  const a = await orig<typeof import("@tanstack/react-router")>();
  return {
    ...a,
    Link: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <a href="#" className={className}>
        {children}
      </a>
    ),
    useNavigate: () => () => undefined,
  };
});

const { PublicProfilePage } = await import("@/components/publicProfile/PublicProfileView");
const { shareUrl } = await import("@/components/publicProfile/ShareBar");

const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];
const read = (p: string) => readFileSync(p, "utf8");

let n = 0;
const match = (over: Partial<OverviewMatch> = {}) => {
  n += 1;
  return {
    id: `job-${n}`,
    matchId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    fileName: "x.dem",
    map: "de_mirage",
    playedAt: new Date(Date.UTC(2026, 10, 1) + n * 86_400_000).toISOString(),
    result: "win",
    kills: 20,
    deaths: 15,
    assists: 4,
    adr: 86,
    kast: 73,
    hsPercent: 47,
    rating: 1.2,
    roundsPlayed: 24,
    ...over,
  } as unknown as OverviewMatch;
};

function profile(id: string, nick: string, adr: number, score: number): PublicProfile {
  return buildPublicProfile({
    identity: {
      publicId: id,
      nickname: nick,
      country: "BR",
      platform: null,
      role: null,
      team: null,
      avatarUrl: null,
    },
    matches: Array.from({ length: 6 }, () => match({ adr })),
    score: {
      ...buildProScore([]),
      state: "READY",
      score,
      confidence: "MODERATE",
      matches: 6,
      coverage: 0.9,
    } as ProScore,
    dna: asRealPlayerDna(buildPlayerDnaV3([])),
  });
}

function renderPage(vs?: string) {
  const qc = new QueryClient();
  qc.setQueryData(["public-profile", "AAAAA-AAAAA"], {
    state: "OK",
    profile: profile("AAAAA-AAAAA", "alpha", 110, 70),
  });
  qc.setQueryData(["public-profile", "BBBBB-BBBBB"], {
    state: "OK",
    profile: profile("BBBBB-BBBBB", "bravo", 60, 40),
  });
  return renderToString(
    <QueryClientProvider client={qc}>
      <I18nProvider initialLocale="pt-BR">
        <PublicProfilePage publicId="AAAAA-AAAAA" vs={vs} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("public profile: share + 1v1 duel (17)", () => {
  it("share bar on the page; duel only with a valid second profile", () => {
    const solo = renderPage();
    expect(solo).toContain("data-public-share");
    expect(solo).toContain("data-public-form");
    expect(solo.indexOf("data-public-form")).toBeLessThan(solo.indexOf("data-public-compare-form"));
    expect(solo).toContain('data-share="whatsapp"');
    expect(solo).toContain('aria-label="Compartilhar no WhatsApp"');
    expect(solo).not.toContain("data-public-duel");
    const duel = renderPage("BBBBB-BBBBB");
    expect(duel).toContain("data-public-duel");
    expect(duel).toContain('data-duel-fighter="A"');
    expect(duel).toContain('data-duel-fighter="B"');
    expect(duel).toContain('data-compare-row="adr" data-compare-verdict="A"');
    // VGL 5.3 (2): during a duel only the duel (+ back / compare) is shown.
    expect(duel).not.toContain("data-public-stats");
    expect(duel).toContain("data-public-duel-back");
    expect(duel).toContain('data-duel-best-map="A"');
    expect(duel.match(/data-duel-radar=/g)?.length).toBe(2);
  });

  it("share links carry only the page URL and a text", () => {
    const u = "https://gamepro.network/p/AAAAA-AAAAA";
    expect(shareUrl("whatsapp", u, "oi")).toBe(
      `https://wa.me/?text=${encodeURIComponent(`oi ${u}`)}`,
    );
    expect(shareUrl("telegram", u, "oi")).toContain(`url=${encodeURIComponent(u)}`);
  });
});

describe("wiring", () => {
  it("dashboard greeting replaces the Dashboard title; period from the viewer's clock", () => {
    const d = read("src/routes/_authenticated/dashboard.tsx");
    expect(d).toContain("<GreetingHeader />");
    // The player's in-game nickname first (player profile), then account names.
    // The player's in-game nickname first (player profile), then account names — one shared rule.
    expect(d).toContain("canonicalNick(player, account)");
    expect(read("src/lib/playerNick.ts")).toContain(
      "player?.nickname?.trim() || account?.nickname?.trim() || null",
    );
    expect(d).toContain("useEffect(() => setPeriod(dayPeriod(new Date().getHours())), [])");
    // PX 2.0: 00:00–04:59 is "night" (Boa madrugada).
    expect([dayPeriod(8), dayPeriod(14), dayPeriod(21), dayPeriod(3)]).toEqual([
      "morning",
      "afternoon",
      "evening",
      "night",
    ]);
  });

  it("Player DNA: basis after the signature; radar animated", () => {
    const d = read("src/components/real/RealDna.tsx");
    expect(d.indexOf("<DnaSignature")).toBeLessThan(d.indexOf("data-dna-basis"));
    expect(d).toContain("onSelect={setSelected} animate fill />");
    expect(read("src/styles.css")).toContain("@keyframes dna-ra-sweep");
  });

  it("Evolução without pro comparison; Mapas opens with the best map", () => {
    expect(read("src/components/real/RealEvolution.tsx")).not.toContain("<ProBenchmarkCard");
    const h = read("src/components/real/RealHeatmap.tsx");
    expect(h.indexOf("<BestMapIdentity")).toBeLessThan(h.indexOf("<MapGallery"));
  });

  it("profile: account cards moved to Contas Conectadas (owner decision 2026-12-02); FACEIT matches card gone", () => {
    const p = read("src/routes/_authenticated/profile.tsx");
    // The three cards live on /connected-accounts. VGLX: the "Central de Integrações" card is
    // gone; the identities card carries the "Gerenciar contas" button instead.
    expect(p).not.toContain("ConnectedAccountsShortcut");
    expect(read("src/components/profile/IdentitiesCard.tsx")).toContain('to="/connected-accounts"');
    expect(p).not.toContain("<GamersClubAccountCard");
    const hub = read("src/routes/_authenticated/connected-accounts.tsx");
    // VGLX: account and import in one card.
    expect(hub).toMatch(
      /<GamersClubAccountCard>[\s\S]*<GamersClubImportPanel[\s\S]*<\/GamersClubAccountCard>/,
    );
    expect(hub).toContain("<SteamPanel callback={steamCallback} />");
    expect(p).not.toContain("<FaceitMatchesCard");
    expect(p).toContain("extraActions={<PublicProfileShortcut />}");
    expect(read("src/components/profile/IdentitiesCard.tsx")).not.toContain(
      "profile.identities.readOnly",
    );
    // Profile Experience 2.0 (owner's mission, 2026-12-21): identities have their own area; team and
    // nicknames side by side on the overview (was maps + nicknames, VGL 5.3).
    expect(p).toContain("<IdentitiesCard embedded />");
    expect(p).toContain("data-profile-team-nicks");
  });

  it("Upload: one board with four source tiles; no GC link field there", () => {
    const u = read("src/routes/_authenticated/upload.tsx");
    expect(u).toContain("<DataSourcesBoard />");
    expect(u).not.toContain("<GamersClubPanel");
    expect(u).not.toContain("<PlayerIdentityPanel");
  });

  it("Gamers Club link is a declaration only: never an identity or GCID", () => {
    const f = read("src/lib/gamersclubLink.functions.ts");
    expect(f).not.toMatch(/player_identities|gamersclub_player_id/);
    expect(f).toContain("parseGamersClubProfileUrl");
  });

  it("coach drawer 40% wider; the app invite never covers the Coach button", () => {
    expect(read("src/components/coach/CoachFab.tsx")).toContain("sm:w-[36.5rem]");
    // The invite (shared GamePro App script) stays above the Coach button.
    expect(read("src/styles.css")).toMatch(
      /body:has\(\[data-coach-fab\]\) \[data-gp-app-invite\] \{\s*--gp-app-bottom: 5\.5rem;/,
    );
  });
});

describe("five languages", () => {
  it("every vgl52 key and each objective's default text exist in all locales", () => {
    const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("vgl52."));
    expect(keys.length).toBeGreaterThan(40);
    for (const code of GOAL_CODES) expect(keys).toContain(`vgl52.goals.default.${code}`);
    for (const l of LOCALES)
      for (const k of keys)
        expect((dictionaries[l] as Record<string, string>)[k], `${l} ${k}`).toBeTruthy();
  });
});

describe("PX 2.0 fechamento — the 00:00–04:59 greeting has its own words", () => {
  it("never reuses the evening greeting", async () => {
    const expected: Record<string, string> = {
      "pt-BR": "Boa madrugada.",
      "pt-PT": "Boa madrugada.",
      en: "Good early morning.",
      es: "Buena madrugada.",
      fr: "Bonne fin de nuit.",
    };
    for (const [loc, text] of Object.entries(expected)) {
      const src = readFileSync(`src/i18n/locales/vgl5/${loc}.ts`, "utf8");
      expect(src).toContain(`"vgl52.greeting.night": "${text}",`);
      const evening = /"vgl52\.greeting\.evening":\s*"([^"]+)"/.exec(src)?.[1];
      expect(evening).toBeTruthy();
      expect(evening).not.toBe(text);
    }
  });
});

describe("PX 2.0 fechamento — an open page follows the clock", () => {
  it("one timeout lands just after the next boundary (04:59:30 → 05:00)", async () => {
    const { msUntilNextPeriod, dayPeriod: period } = await import("@/lib/greeting");
    const at = new Date(2026, 11, 11, 4, 59, 30);
    const ms = msUntilNextPeriod(at);
    expect(ms).toBe(30_500);
    expect(period(new Date(at.getTime() + ms).getHours())).toBe("morning");
    expect(msUntilNextPeriod(new Date(2026, 11, 11, 23, 0, 0))).toBe(3_600_500);
  });
});
