/**
 * VGL 5.0 — public player profile (pure). Builds the ONLY shape a public profile may expose:
 * a whitelist of identity fields the player filled in plus the player's own computed numbers
 * (pro-score-v1, Player DNA, map-rank-v1, canonical aggregates, a short match summary).
 *
 * Never part of it: e-mail, auth data, internal ids (user / player / match / job ids), demo
 * files or URLs, Coach conversations, admin fields. A missing value is null, never 0.
 */
import type { ArsenalReport, WeaponStats } from "@/lib/arsenal/arsenal";
import { rankMaps, type MapRank } from "@/lib/maps/mapRanking";
import { pooledValue } from "@/lib/metrics/canonicalAggregate";
import type { RealPlayerDna } from "@/lib/playerDna";
import type { OverviewMatch } from "@/lib/playerOverview";
import type { ProScore } from "@/lib/proScore";
import { normalizeMapCode } from "@/lib/cs2/maps";

import type { PublicConnectedAccounts } from "./connectedAccounts";

export const PUBLIC_PROFILE_VERSION = "public-profile-v1";
/**
 * The public profile id is the player's GamePro ID (owner decision, 2026-12-20): 6 characters,
 * letters and digits, case-sensitive ("hyMYI9" and "HYMYI9" are different ids). Older Insights ids
 * (upper case, no I/O) are a subset of this format and keep resolving through aliases.
 */
export const PUBLIC_ID_RE = /^[A-Za-z0-9]{6}$/;
/** The previous XXXXX-XXXXX format, still accepted so old links redirect to the new id. */
export const LEGACY_PUBLIC_ID_RE = /^[2-9A-HJ-NP-Z]{5}-[2-9A-HJ-NP-Z]{5}$/;
export const PUBLIC_RECENT_MATCHES = 5;
/** Below this many matches a metric is shown but never declared better or worse. */
export const COMPARE_MIN_MATCHES = 3;

/**
 * " hyMYI9 " → "hyMYI9" (case kept: GamePro IDs are case-sensitive; the server also tries the upper
 * case for older ids); "abcde-fghjk" / "ABCDEFGHJK" → "ABCDE-FGHJK" (legacy format, resolved on
 * the server to the new id); anything else → null.
 */
export function normalizePublicId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const compact = raw.trim().replace(/[\s-]/g, "");
  if (compact.length === 6) return PUBLIC_ID_RE.test(compact) ? compact : null;
  if (compact.length !== 10) return null;
  const upper = compact.toUpperCase();
  const legacy = `${upper.slice(0, 5)}-${upper.slice(5)}`;
  return LEGACY_PUBLIC_ID_RE.test(legacy) ? legacy : null;
}

export function isLegacyPublicId(id: string): boolean {
  return LEGACY_PUBLIC_ID_RE.test(id);
}

export interface PublicIdentityInput {
  publicId: string;
  nickname: string | null;
  country: string | null;
  platform: string | null;
  role: string | null;
  team: string | null;
  avatarUrl: string | null;
  /** UX 1.1: connected accounts as booleans only (connectedAccounts.ts). */
  connected?: PublicConnectedAccounts;
}

export interface PublicProfile {
  version: typeof PUBLIC_PROFILE_VERSION;
  identity: PublicIdentityInput;
  score: {
    state: ProScore["state"];
    value: number | null;
    confidence: ProScore["confidence"];
    matches: number;
    coverage: number;
  };
  dna: {
    state: RealPlayerDna["state"];
    matches: number;
    dimensions: Array<{ dimension: string; value: number | null }>;
  };
  maps: {
    best: Pick<MapRank, "map" | "matches" | "estimate" | "confidence"> | null;
    ranked: Array<Pick<MapRank, "map" | "tier" | "matches">>;
  };
  stats: {
    matches: number;
    rounds: number;
    kd: number | null;
    adr: number | null;
    kast: number | null;
    hsPercent: number | null;
    rating: number | null;
    winRate: number | null;
    decided: number;
  };
  /**
   * VGL 6.0 — "Player weapon identity": aggregates of the player's own demo matches only
   * (arsenal-v1). Whitelisted: weapon names and counts — no opponents, matches or events.
   * null when the Arsenal could not be read (the rest of the profile still shows).
   */
  weapons: PublicWeaponIdentity | null;
  recent: Array<{
    map: string | null;
    playedAt: string;
    result: "win" | "loss" | "draw" | null;
    /** cs2.match-result.v1: the result was reconstructed from the rounds (not official). */
    resultDerived: boolean;
    kills: number | null;
    deaths: number | null;
    adr: number | null;
    rating: number | null;
  }>;
}

export interface PublicWeaponIdentity {
  version: "arsenal-v1";
  matches: number;
  mostUsed: { weapon: string; shots: number } | null;
  mostKills: { weapon: string; kills: number; headshots: number; hsRate: number | null } | null;
  mostEfficient: PublicEfficientWeapon | null;
  pistolMostEfficient: PublicEfficientWeapon | null;
  pistolMain: { weapon: string; kills: number; shots: number } | null;
  favoriteCategory: { category: string; kills: number } | null;
}

export interface PublicEfficientWeapon {
  weapon: string;
  damagePerRound: number;
  killsPerRound: number | null;
  rounds: number;
  damageEvents: number;
}

/** Whitelist of the Arsenal report for the public page (and for the public duel). */
export function publicWeaponIdentity(r: ArsenalReport | null): PublicWeaponIdentity | null {
  if (!r || r.matches === 0) return null;
  const h = r.highlights;
  const eff = (w: WeaponStats | null): PublicEfficientWeapon | null =>
    w && w.damagePerRound !== null
      ? {
          weapon: w.weapon,
          damagePerRound: w.damagePerRound,
          killsPerRound: w.killsPerRound,
          rounds: w.rounds,
          damageEvents: w.damageEvents,
        }
      : null;
  // Pistola principal = most kills (arsenal-v1 `pistolMain`); never the most used as a fallback.
  const pistol = h.pistolMain;
  return {
    version: "arsenal-v1",
    matches: r.matches,
    mostUsed: h.mostUsed ? { weapon: h.mostUsed.weapon, shots: h.mostUsed.shots } : null,
    mostKills: h.mostKills
      ? {
          weapon: h.mostKills.weapon,
          kills: h.mostKills.kills,
          headshots: h.mostKills.headshots,
          hsRate: h.mostKills.hsRate,
        }
      : null,
    mostEfficient: eff(h.mostEfficient),
    pistolMostEfficient: eff(h.pistolMostEfficient),
    pistolMain: pistol ? { weapon: pistol.weapon, kills: pistol.kills, shots: pistol.shots } : null,
    favoriteCategory: h.favoriteCategory,
  };
}

const clean = (v: string | null | undefined, max = 40): string | null => {
  if (typeof v !== "string") return null;
  const s = v
    .split("")
    .map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? " " : ch))
    .join("")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
  return s.length ? s : null;
};

export function buildPublicProfile(args: {
  identity: PublicIdentityInput;
  matches: ReadonlyArray<OverviewMatch>;
  score: ProScore;
  dna: RealPlayerDna;
  weapons?: PublicWeaponIdentity | null;
}): PublicProfile {
  const { matches, score, dna } = args;
  const ranking = rankMaps(matches);
  const decided = matches.filter((m) => m.result === "win" || m.result === "loss");
  const rounds = matches.reduce((a, m) => a + (m.roundsPlayed ?? 0), 0);
  return {
    version: PUBLIC_PROFILE_VERSION,
    identity: {
      publicId: args.identity.publicId,
      nickname: clean(args.identity.nickname, 32),
      country: clean(args.identity.country, 56),
      platform: clean(args.identity.platform, 32),
      role: clean(args.identity.role, 32),
      team: clean(args.identity.team, 48),
      avatarUrl: args.identity.avatarUrl,
      connected: {
        steam: args.identity.connected?.steam === true,
        gamersclub: args.identity.connected?.gamersclub === true,
        faceit: args.identity.connected?.faceit === true,
      },
    },
    score: {
      state: score.state,
      value: score.state === "READY" ? score.score : null,
      confidence: score.state === "READY" ? score.confidence : null,
      matches: score.matches,
      coverage: score.coverage,
    },
    dna: {
      state: dna.state,
      matches: dna.matches,
      dimensions: dna.dimensions.map((d) => ({
        dimension: d.dimension,
        value: dna.state === "READY" && d.value !== null ? Math.round(d.value * 100) : null,
      })),
    },
    maps: {
      best: ranking.best
        ? {
            map: ranking.best.map,
            matches: ranking.best.matches,
            estimate: ranking.best.estimate,
            confidence: ranking.best.confidence,
          }
        : null,
      ranked: ranking.maps
        .filter((m) => m.position !== null)
        .map((m) => ({ map: m.map, tier: m.tier, matches: m.matches })),
    },
    stats: {
      matches: matches.length,
      rounds,
      kd: pooledValue(matches, "kd").value,
      adr: pooledValue(matches, "adr").value,
      kast: pooledValue(matches, "kast").value,
      hsPercent: pooledValue(matches, "hsPercent").value,
      rating: pooledValue(matches, "rating").value,
      winRate: decided.length
        ? decided.filter((m) => m.result === "win").length / decided.length
        : null,
      decided: decided.length,
    },
    weapons: args.weapons ?? null,
    recent: [...matches]
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt))
      .slice(0, PUBLIC_RECENT_MATCHES)
      .map((m) => ({
        map: normalizeMapCode(m.map) ?? null,
        playedAt: m.playedAt,
        result: m.result,
        resultDerived: m.result !== null && m.resultStatus === "DERIVED",
        kills: m.kills,
        deaths: m.deaths,
        adr: m.adr,
        rating: m.rating,
      })),
  };
}

export type CompareVerdict = "A" | "B" | "EVEN" | "NOT_COMPARABLE";

export interface CompareRow {
  key: "score" | "rating" | "adr" | "kast" | "kd" | "hsPercent" | "winRate";
  a: number | null;
  b: number | null;
  verdict: CompareVerdict;
}

/** Relative gap below which two values are "even" (noise of small samples). */
const EVEN_GAP: Record<CompareRow["key"], number> = {
  score: 2,
  rating: 0.03,
  adr: 3,
  kast: 2,
  kd: 0.05,
  hsPercent: 2,
  winRate: 0.05,
};

/**
 * Side-by-side comparison of two public profiles on the same scales and the same definitions.
 * A value missing on either side, or a profile below COMPARE_MIN_MATCHES (or without a READY
 * Score for the Score row), is NOT_COMPARABLE: nobody is declared better on thin data.
 * HS% is shown for context but never ranked (it describes style, not output).
 */
export function comparePublicProfiles(a: PublicProfile, b: PublicProfile): CompareRow[] {
  const rows: Array<[CompareRow["key"], number | null, number | null, boolean]> = [
    ["score", a.score.value, b.score.value, true],
    ["rating", a.stats.rating, b.stats.rating, true],
    ["adr", a.stats.adr, b.stats.adr, true],
    ["kast", a.stats.kast, b.stats.kast, true],
    ["kd", a.stats.kd, b.stats.kd, true],
    ["winRate", a.stats.winRate, b.stats.winRate, true],
    ["hsPercent", a.stats.hsPercent, b.stats.hsPercent, false],
  ];
  const enough = (p: PublicProfile) => p.stats.matches >= COMPARE_MIN_MATCHES;
  return rows.map(([key, va, vb, ranked]) => {
    let verdict: CompareVerdict = "NOT_COMPARABLE";
    if (ranked && va !== null && vb !== null && enough(a) && enough(b)) {
      const gap = va - vb;
      verdict = Math.abs(gap) < EVEN_GAP[key] ? "EVEN" : gap > 0 ? "A" : "B";
    }
    return { key, a: va, b: vb, verdict };
  });
}
