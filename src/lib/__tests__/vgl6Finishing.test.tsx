/** VGL 6.0 finishing — pistols, CT vs TR face-off, React #418 fixes, new keys in 5 languages. */
import { readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SidesFaceoff } from "@/components/xray/SidesFaceoff";
import { I18nProvider } from "@/i18n";
import { dictionaries, type Locale } from "@/i18n/config";
import {
  LOCALE_COOKIE,
  localeFromAcceptLanguage,
  localeFromCookieHeader,
} from "@/i18n/localeCookie";
import {
  PISTOL_RANKING_LIMIT,
  buildArsenal,
  topPistols,
  type ArsenalKillRow,
  type WeaponStats,
} from "@/lib/arsenal/arsenal";
import type { XRayDiagnosis, XRayObservation } from "@/lib/diagnostics/xray";
import { publicWeaponIdentity } from "@/lib/publicProfile/publicProfile";
import type { SideSummary } from "@/lib/roundContext";

const read = (p: string) => readFileSync(p, "utf8");
const LOCALES: Locale[] = ["pt-BR", "pt-PT", "en", "es", "fr"];

// ── pistols ───────────────────────────────────────────────────────────────────────────────────

function kill(matchId: string, weapon: string, i: number): ArsenalKillRow {
  return {
    matchId,
    round: i + 1,
    tick: i,
    actor: "me",
    victim: "x",
    weapon,
    headshot: false,
    distance: 5,
    hitgroup: null,
    wallbang: false,
    noscope: false,
    thruSmoke: null,
    inAir: false,
    actorSide: "T",
    victimSide: "CT",
    otherName: null,
    me: "me",
  };
}

describe("pistola principal = most kills, everywhere", () => {
  // Glock: most shots, 1 kill. Deagle: fewer shots, 3 kills.
  const kills = [kill("m", "glock", 0), ...[1, 2, 3].map((i) => kill("m", "deagle", i))];
  const usage = [
    {
      kind: "shot" as const,
      matchId: "m",
      round: 1,
      side: "T",
      weapon: "glock",
      shotWeapon: null,
      hitgroup: null,
      events: 90,
      damage: null,
    },
    {
      kind: "shot" as const,
      matchId: "m",
      round: 2,
      side: "T",
      weapon: "deagle",
      shotWeapon: null,
      hitgroup: null,
      events: 10,
      damage: null,
    },
  ];
  const r = buildArsenal(
    [{ matchId: "m", map: "de_mirage", playedAt: "2026-11-01T00:00:00Z", roundsPlayed: 20 }],
    kills,
    usage,
  );

  it("the aggregator exposes pistolMain = most kills, separate from most used / most efficient", () => {
    expect(r.highlights.pistolMain?.weapon).toBe("deagle");
    expect(r.highlights.pistolMostUsed?.weapon).toBe("glock");
    expect(r.highlights.pistolMostEfficient).toBeNull(); // below the arsenal-v1 sample
  });

  it("the public profile uses the same criterion (never the most used as a fallback)", () => {
    expect(publicWeaponIdentity(r)?.pistolMain?.weapon).toBe("deagle");
    const src = read("src/lib/publicProfile/publicProfile.ts");
    expect(src).toContain("const pistol = h.pistolMain;");
    expect(src).not.toContain("h.pistolMostKills ?? h.pistolMostUsed");
  });

  it("the Dashboard tile is titled 'Pistola principal' and uses pistolMain", () => {
    const src = read("src/components/arsenal/ArsenalDashboard.tsx");
    expect(src).toContain("const pistol = h.pistolMain;");
    expect(src).toContain('title={t("vgl6.pub.pistolMain")}');
    expect(src).not.toContain("h.pistolMostEfficient ?? h.pistolMostUsed");
  });

  it("the Arsenal page highlights keep the three indicators separate", () => {
    const src = read("src/components/arsenal/Arsenal.tsx");
    for (const k of ['key: "main"', 'key: "used"', 'key: "efficient"', 'key: "killedMe"'])
      expect(src).toContain(k);
    expect(src).toContain('t("vgl6f.pistols.insufficient")');
  });

  it("the pistol ranking shows at most 5 pistols, by kills; the full ranking is unchanged", () => {
    const mk = (weapon: string, kills: number, shots = 0) =>
      ({ weapon, category: "pistol", kills, shots }) as WeaponStats;
    const ws = [
      mk("glock", 9),
      mk("usp_silencer", 7),
      mk("deagle", 12),
      mk("p250", 1),
      mk("tec9", 3),
      mk("fiveseven", 3, 5),
      mk("cz75a", 0, 40),
      { ...mk("ak47", 50), category: "rifle" } as WeaponStats,
    ];
    const top = topPistols(ws);
    expect(PISTOL_RANKING_LIMIT).toBe(5);
    expect(top.map((w) => w.weapon)).toEqual([
      "deagle",
      "glock",
      "usp_silencer",
      "fiveseven",
      "tec9",
    ]);
    expect(topPistols(ws.slice(0, 2)).map((w) => w.weapon)).toEqual(["glock", "usp_silencer"]);
    expect(read("src/components/arsenal/ArsenalPage.tsx")).toContain(
      "rows={topPistols(r.weapons)}",
    );
    expect(read("src/components/arsenal/ArsenalPage.tsx")).toContain("rows={r.weapons}");
  });
});

// ── CT vs TR face-off ─────────────────────────────────────────────────────────────────────────

const obs = (metric: string, value: number | null, status = "MEASURED"): XRayObservation =>
  ({ metric, status, value, matches: 12, numerator: null, denominator: null }) as XRayObservation;
const side = (s: "CT" | "T", over: Partial<SideSummary> = {}): SideSummary => ({
  side: s,
  rounds: 140,
  roundsWon: 70,
  roundsLost: 68,
  roundsOutcomeUnknown: 2,
  kills: 101,
  deaths: 97,
  damage: 11000,
  damagePartialRounds: 3,
  rateStatus: "DERIVED",
  roundWinRate: 50.7,
  killsPerRound: 0.72,
  damagePerRound: 78.6,
  ...over,
});
function xray(over: Partial<XRayDiagnosis> = {}): XRayDiagnosis {
  return {
    sample: { matches: 12, rounds: 280, decided: 12, dnaMatches: 12 },
    sides: {
      ct: { rounds: 140, rating: obs("ctRating", 1.08) },
      t: { rounds: 140, rating: obs("tRating", 0.94) },
    },
    roundContext: {
      version: "round-context-v2",
      status: "OBSERVED",
      matches: 12,
      rounds: 280,
      roundsSideUnknown: 0,
      ct: side("CT"),
      t: side("T", {
        roundsWon: 61,
        roundsLost: 79,
        roundsOutcomeUnknown: 0,
        kills: 88,
        deaths: 110,
        roundWinRate: 43.6,
        killsPerRound: 0.63,
        damagePerRound: 70.2,
        damagePartialRounds: 0,
      }),
      teamCheck: { consistent: 0, inconsistent: 0, unavailable: 0 },
      minRoundsForRates: 20,
    },
    ...over,
  } as XRayDiagnosis;
}
const render = (x: XRayDiagnosis, locale: Locale = "pt-BR") =>
  renderToString(
    <I18nProvider initialLocale={locale}>
      <SidesFaceoff x={x} renderRating={(o) => <span data-rating={o.metric}>{o.value}</span>} />
    </I18nProvider>,
  );

describe("CT vs TR face-off — every indicator of the former card, same sources", () => {
  const html = render(xray());
  const panel = (s: "CT" | "T") => html.slice(html.indexOf(`data-xray-side-context="${s}"`));

  it("shows rounds, rating, won, lost (+unknown), win rate, kills, deaths, KPR, ADR per side", () => {
    const ct = panel("CT");
    for (const k of ["rounds", "rating", "won", "lost", "winRate", "kills", "deaths", "kpr", "adr"])
      expect(ct).toContain(`data-faceoff-row="${k}"`);
    expect(ct).toContain("140 rounds");
    expect(ct).toContain('data-rating="ctRating"');
    expect(ct).toContain("50,7%");
    expect(ct).toContain("0,72");
    expect(ct).toContain("78,6");
    expect(ct).toContain("2 sem vencedor registrado");
    expect(ct).toContain('data-adr-partial="true"');
    const t = panel("T");
    expect(t).toContain('data-rating="tRating"');
    expect(t).toContain("43,6%");
    expect(t).toContain(">88<");
    expect(t).toContain(">110<");
  });

  it("keeps the matches base, the version note and the CT-left / TR-right order", () => {
    expect(html).toContain("Base: 12 partida(s) analisada(s)");
    expect(html).toContain("data-xray-round-context-note");
    expect(html).toContain("round-context-v2");
    expect(html.indexOf('data-xray-side-panel="ct"')).toBeLessThan(
      html.indexOf('data-xray-side-panel="t"'),
    );
    expect(html).toContain('data-agent="CT"');
    expect(html).toContain('data-agent="T"');
  });

  it("below the minimum rounds: no rates, the insufficient-sample message instead", () => {
    const x = xray();
    x.roundContext!.ct = side("CT", {
      rounds: 8,
      rateStatus: "INSUFFICIENT_SAMPLE",
      roundWinRate: null,
      killsPerRound: null,
      damagePerRound: null,
    });
    const h = render(x);
    const ct = h.slice(
      h.indexOf('data-xray-side-context="CT"'),
      h.indexOf('data-xray-side-panel="t"'),
    );
    expect(ct).not.toContain('data-faceoff-row="winRate"');
    expect(ct).not.toContain('data-faceoff-row="adr"');
    expect(ct).toContain('data-xray-side-insufficient="CT"');
    expect(ct).toContain("8 round(s) neste lado");
  });

  it("without round context only rounds and rating are shown; a missing rating stays a state", () => {
    const h = render(
      xray({
        roundContext: null,
        sides: {
          ct: { rounds: null, rating: obs("ctRating", null, "NOT_OBSERVED") },
          t: { rounds: 30, rating: obs("tRating", 1) },
        },
      } as Partial<XRayDiagnosis>),
    );
    expect(h).not.toContain('data-faceoff-row="won"');
    expect(h).not.toContain("data-xray-round-context-note");
    expect(h).toContain("—");
  });

  it("is the first card of the Raio-X and the former card is gone", () => {
    const src = read("src/components/real/RealXRay.tsx");
    expect(src).toContain("<SidesFaceoff x={x}");
    expect(src.indexOf("<SidesFaceoff")).toBeLessThan(src.indexOf("<BriefingRail"));
    expect(src).not.toContain('title={t("xray.sides.title")}');
    expect(src).not.toContain("function SideRoundContext");
  });

  it("plays once and respects reduced motion", () => {
    const src = read("src/components/xray/SidesFaceoff.tsx");
    expect(src).toContain("prefers-reduced-motion: reduce");
    expect(src).toContain("io.disconnect(); // plays once");
    expect(src).not.toMatch(/min-\[900px\]/);
  });

  it("operators: one local asset, CT left facing left and TR right facing right, never mirrored", () => {
    const src = read("src/components/xray/SidesFaceoff.tsx");
    expect(src).not.toMatch(/https?:\/\//);
    expect(src).toContain("AGENT_ART.operators");
    expect(src).not.toMatch(/-scale-x-100|scaleX\(-1\)/);
    // no centre title or "vs" chip over the art: the card title already says CT vs TR
    expect(
      src.slice(src.indexOf("function Stage"), src.indexOf("export function SidesFaceoff")),
    ).not.toMatch(/>\s*vs\s*</);
    const html = render(xray());
    expect(html).toContain('src="/cs2/agents/operators-v3.webp"');
    expect(html.match(/data-faceoff-operators/g)?.length).toBe(1);
  });

  for (const l of LOCALES)
    it(`renders in ${l} without missing keys`, () => {
      const h = render(xray(), l);
      expect(h).not.toMatch(/vgl6f\.[a-z]/);
      expect(h).toContain((dictionaries[l] as Record<string, string>)["vgl6f.faceoff.won"]!);
    });
});

// ── React #418 ────────────────────────────────────────────────────────────────────────────────

describe("React #418 root causes", () => {
  it("the public profile no longer nests the Brand link inside another link", () => {
    const src = read("src/components/publicProfile/PublicProfileView.tsx");
    expect(src).not.toMatch(/<Link[^>]*>\s*<Brand/);
    expect(src).toContain('<Brand to="/" />');
    for (const f of [
      "src/components/layout/AuthLayout.tsx",
      "src/components/admin/AdminShell.tsx",
      "src/components/layout/AppShell.tsx",
    ])
      expect(read(f)).not.toMatch(/<(Link|a)\b[^>]*>\s*<Brand/);
  });

  it("the locale cookie is parsed the same way on server and client", () => {
    expect(localeFromCookieHeader(`a=1; ${LOCALE_COOKIE}=en; b=2`)).toBe("en");
    expect(localeFromCookieHeader(`${LOCALE_COOKIE}=pt-PT`)).toBe("pt-PT");
    expect(localeFromCookieHeader(`${LOCALE_COOKIE}=xx`)).toBeNull();
    expect(localeFromCookieHeader(null)).toBeNull();
  });

  it("a first visit renders the browser language on both sides (Accept-Language = navigator.languages)", () => {
    expect(localeFromAcceptLanguage("fr-CA,fr;q=0.9,en;q=0.8")).toBe("fr");
    expect(localeFromAcceptLanguage("de-DE,de;q=0.9,en-US;q=0.8")).toBe("en");
    expect(localeFromAcceptLanguage("en;q=0.5,es;q=0.9")).toBe("es");
    expect(localeFromAcceptLanguage("pt-PT,pt;q=0.9")).toBe("pt-PT");
    expect(localeFromAcceptLanguage("de")).toBeNull();
    expect(localeFromAcceptLanguage(null)).toBeNull();
  });

  it("the provider starts from the cookie (no switch after hydration) and the shell lang follows it", () => {
    const i18n = read("src/i18n/index.tsx");
    expect(i18n).toContain("initialLocale ?? requestLocale() ?? DEFAULT_LOCALE");
    expect(i18n).toContain("if (fromCookie) return; // the server already rendered this locale");
    expect(i18n).toContain("writeLocaleCookie(next);");
    const root = read("src/routes/__root.tsx");
    expect(root).toContain("<html lang={lang}>");
    expect(root).not.toContain('<html lang="pt-BR">');
  });
});

// ── keys ──────────────────────────────────────────────────────────────────────────────────────

describe("new vgl6f.* keys in 5 languages", () => {
  it("every key exists and is not the pt-BR text in en / es / fr (except identical terms)", () => {
    const keys = Object.keys(dictionaries["pt-BR"]).filter((k) => k.startsWith("vgl6f."));
    expect(keys.length).toBeGreaterThanOrEqual(15);
    const same = new Set(["vgl6f.faceoff.deaths", "vgl6f.faceoff.tName", "vgl6f.unit.deaths"]);
    for (const l of LOCALES)
      for (const k of keys)
        expect((dictionaries[l] as Record<string, string>)[k], `${l}:${k}`).toBeTruthy();
    for (const l of ["en", "fr"] as Locale[])
      for (const k of keys)
        if (!same.has(k))
          expect((dictionaries[l] as Record<string, string>)[k], `${l}:${k}`).not.toBe(
            (dictionaries["pt-BR"] as Record<string, string>)[k],
          );
  });
});

describe("side round counts are not truncated (pre-existing bug found in production)", () => {
  it("loadSideRounds reads only the player's own round_players rows", () => {
    const src = read("src/lib/xray.functions.ts");
    expect(src).toMatch(
      /\.from\("round_players"\)\s*\.select\("match_id, participant_key, side"\)\s*\.in\("match_id", ids\)\s*\.in\("participant_key", ownKeys\)/,
    );
  });
  it("the face-off can never keep its values hidden (visibility fallback)", () => {
    const src = read("src/components/xray/SidesFaceoff.tsx");
    expect(src).toContain('document.addEventListener("visibilitychange", fallback)');
    expect(src).toContain('setPhase((p) => (p === "idle" ? "done" : p))');
  });
});
