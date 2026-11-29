/**
 * VGL 6.0 — Arsenal: weapon statistics of ONE player, from canonical events only.
 *
 * Pure and deterministic. Inputs are the rows of `arsenal_kill_rows` / `arsenal_usage_rows`
 * (migration 20261129140000), already scoped to the player's own (match, participant) pairs.
 *
 * Perspective rules (docs/vgl6/VGL6_METRICS_CATALOG.md):
 *   * a KILL counts for the player when the player is the killer, the victim is someone else and
 *     the two were not provably on the same side (team kill, kept apart);
 *   * a DEATH is "by an enemy weapon" when the killer is another player not provably on the same
 *     side; suicide (killer = player), world (no killer) and team kills are kept apart;
 *   * the weapon of a kill / death is the event's own weapon — the weapon that killed the player
 *     is never used to infer the weapon the player used;
 *   * damage and damage events are the player's hits on other players (team damage left out),
 *     the hit's weapon resolved as in `resolveHitWeapon`;
 *   * shots are `weapon_fire` rows of the player ("shots registered" — never time held).
 *
 * Absence is never zero: a weapon the player never used is simply not listed; a figure with no
 * evidence is `null` (NOT_MEASURED); a rank needs the minimum sample (INSUFFICIENT_SAMPLE).
 */
import { UTILITY_WEAPONS, WORLD_WEAPONS, isKnife, weaponClass } from "@/lib/combat/weapons";

export const ARSENAL_VERSION = "arsenal-v1" as const;

/** Efficiency needs both: ≥ 20 damage events and ≥ 5 rounds with the weapon (see catalog). */
export const EFFICIENCY_MIN_DAMAGE_EVENTS = 20;
export const EFFICIENCY_MIN_ROUNDS = 5;
/** A period trend needs ≥ 5 rounds with the weapon in BOTH halves. */
/** The /arsenal pistol ranking shows at most this many pistols (top by kills); data stays whole. */
export const PISTOL_RANKING_LIMIT = 5;

/** The pistols shown in the ranking: the top `limit` by kills (shots, then name, break ties). */
export function topPistols(weapons: WeaponStats[], limit = PISTOL_RANKING_LIMIT): WeaponStats[] {
  return weapons
    .filter((w) => w.category === "pistol")
    .sort((a, b) => b.kills - a.kills || b.shots - a.shots || a.weapon.localeCompare(b.weapon))
    .slice(0, limit);
}

export const TREND_MIN_ROUNDS = 5;

export type ArsenalCategory =
  "rifle" | "sniper" | "smg" | "shotgun" | "machinegun" | "pistol" | "special";

export const ARSENAL_CATEGORIES: readonly ArsenalCategory[] = [
  "rifle",
  "sniper",
  "smg",
  "shotgun",
  "machinegun",
  "pistol",
  "special",
];

const SHOTGUNS = new Set(["nova", "xm1014", "sawedoff", "mag7"]);
const MACHINEGUNS = new Set(["m249", "negev"]);

export type Side = "CT" | "T";

/** One row of `arsenal_kill_rows`. */
export interface ArsenalKillRow {
  matchId: string;
  round: number | null;
  tick: number | null;
  actor: string | null;
  victim: string | null;
  weapon: string | null;
  headshot: boolean | null;
  distance: number | null;
  hitgroup: string | null;
  wallbang: boolean | null;
  noscope: boolean | null;
  thruSmoke: boolean | null;
  inAir: boolean | null;
  actorSide: string | null;
  victimSide: string | null;
  otherName: string | null;
  me: string;
}

/** One row of `arsenal_usage_rows`. */
export interface ArsenalUsageRow {
  kind: "shot" | "damage" | "team_damage";
  matchId: string;
  round: number | null;
  side: string | null;
  weapon: string | null;
  shotWeapon: string | null;
  hitgroup: string | null;
  events: number;
  damage: number | null;
}

export interface ArsenalMatchMeta {
  matchId: string;
  map: string | null;
  playedAt: string;
  roundsPlayed: number | null;
}

export interface ArsenalFilters {
  map?: string | null | undefined;
  side?: Side | null | undefined;
  matchId?: string | null | undefined;
  /** Only matches played at or after this ISO date. */
  since?: string | null | undefined;
  category?: ArsenalCategory | null | undefined;
}

export interface WeaponStats {
  weapon: string;
  category: ArsenalCategory;
  kills: number;
  headshots: number;
  /** Kills with a recorded headshot flag (denominator of HS%). */
  killsWithHsFlag: number;
  hsRate: number | null;
  damage: number;
  damageEvents: number;
  /** damage ÷ damage events; null without hits. */
  damagePerHit: number | null;
  shots: number;
  matches: number;
  rounds: number;
  /** Deaths of the player to an enemy holding this weapon. */
  deathsBy: number;
  /** Share of the player's identified kills. */
  killShare: number | null;
  /** damage ÷ rounds with the weapon (the efficiency indicator). */
  damagePerRound: number | null;
  /** kills ÷ rounds with the weapon. */
  killsPerRound: number | null;
  efficiency: "RANKED" | "INSUFFICIENT_SAMPLE";
  longestKill: number | null;
  avgKillDistance: number | null;
  bestMatch: { matchId: string; map: string | null; playedAt: string; kills: number } | null;
  topMap: { map: string; kills: number } | null;
  mostKillsInRound: number;
  /** Damage-per-round change, recent half − older half of the matches; null without sample. */
  trend: { older: number; recent: number; delta: number } | null;
}

export interface DeathWeaponStats {
  weapon: string;
  category: ArsenalCategory | null;
  deaths: number;
  headshots: number;
  topMap: { map: string; deaths: number } | null;
  bySide: { CT: number; T: number; unknown: number };
}

export interface OpponentStats {
  name: string;
  deaths: number;
  topWeapon: string | null;
}

export interface ArsenalFeat {
  key:
    | "mostKillsMatch"
    | "mostKillsRound"
    | "mostHeadshotsMatch"
    | "longestKill"
    | "mostDamageMatch"
    | "bestKillStreak"
    | "mostMultiKillsMatch";
  value: number;
  matchId: string | null;
  map: string | null;
  playedAt: string | null;
  weapon: string | null;
  round: number | null;
}

export interface ArsenalReport {
  version: typeof ARSENAL_VERSION;
  /** Matches with canonical events in scope (after filters). */
  matches: number;
  /** Matches in scope with no canonical event rows at all (e.g. native FACEIT) — NOT_MEASURED. */
  notMeasuredMatches: number;
  rounds: number | null;
  weapons: WeaponStats[];
  deathsBy: DeathWeaponStats[];
  opponents: OpponentStats[];
  totals: {
    kills: number;
    killsUnidentified: number;
    teamKills: number;
    deaths: number;
    deathsUnidentifiedWeapon: number;
    suicides: number;
    worldDeaths: number;
    teamKilled: number;
    shots: number;
    damage: number;
    damageEvents: number;
    /** Hits whose weapon stayed ambiguous (e.g. "m4a1" with both M4s used) — not attributed. */
    unresolvedHits: number;
    teamDamageEvents: number;
    utilityDamage: number;
  };
  highlights: {
    mostUsed: WeaponStats | null;
    mostKills: WeaponStats | null;
    mostEfficient: WeaponStats | null;
    pistolMostUsed: WeaponStats | null;
    pistolMostKills: WeaponStats | null;
    /**
     * PISTOLA PRINCIPAL — the single criterion used on every screen (Arsenal, Dashboard, public
     * profile, duel, AI Coach): the pistol with the most kills. Never the most used one; null when
     * no pistol has a kill.
     */
    pistolMain: WeaponStats | null;
    pistolMostEfficient: WeaponStats | null;
    killedMeMost: DeathWeaponStats | null;
    pistolKilledMeMost: DeathWeaponStats | null;
    favoriteCategory: { category: ArsenalCategory; kills: number } | null;
  };
  aim: {
    kills: number;
    headshots: number;
    hitgroups: Array<{ group: string; kills: number }>;
    /** Kills that carry a hitgroup (the field is partial in older demos). */
    hitgroupCoverage: number;
    damageByHitgroup: Array<{ group: string; damage: number; events: number }>;
    distance: { avg: number | null; median: number | null; max: number | null };
    distanceBands: Array<{ band: string; kills: number; deaths: number }>;
    wallbang: { value: number; covered: number };
    noscope: { value: number; covered: number };
    thruSmoke: { value: number; covered: number };
    inAir: { value: number; covered: number };
  };
  combat: {
    multiKills: { k2: number; k3: number; k4: number; k5: number };
    roundsWithKill: number;
    roundsWithoutKill: number | null;
    killsBySide: { CT: number; T: number; unknown: number };
    killsByMap: Array<{ map: string; kills: number; deaths: number }>;
  };
  feats: ArsenalFeat[];
  maps: string[];
}

// ── weapon names ──────────────────────────────────────────────────────────────────────────────

/** Canonical name as `player_death` / `weapon_fire` write it (lower case, no `weapon_`). */
export function canonicalWeapon(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const w = raw
    .trim()
    .toLowerCase()
    .replace(/^weapon_/, "");
  if (!w) return null;
  if (w.startsWith("knife") || w === "bayonet") return "knife";
  if (w === "p2000") return "hkp2000";
  return w;
}

/**
 * `player_hurt` names some weapons by their base item (proven: M4A1-S → "m4a1", USP-S →
 * "hkp2000"; treated alike, defensively: CZ75 → "p250", R8 → "deagle", MP5-SD → "mp7").
 * Those names cannot tell the two weapons apart on their own.
 */
export const AMBIGUOUS_HIT_NAMES: Readonly<Record<string, readonly string[]>> = {
  m4a1: ["m4a1", "m4a1_silencer"],
  hkp2000: ["hkp2000", "usp_silencer"],
  p250: ["p250", "cz75a"],
  deagle: ["deagle", "revolver"],
  mp7: ["mp7", "mp5sd"],
};

/**
 * Weapon of one hit: 1) the player's shot on the same tick, when it is that weapon or one of its
 * variants; 2) an unambiguous hit name as is; 3) the single variant the player used in that match
 * (shots or kills); otherwise null — the hit is counted as unresolved, never guessed.
 */
export function resolveHitWeapon(
  rawHit: string | null,
  shotWeapon: string | null,
  usedInMatch: ReadonlySet<string>,
): string | null {
  const hit = canonicalWeapon(rawHit);
  const shot = canonicalWeapon(shotWeapon);
  if (!hit) return null;
  const variants = AMBIGUOUS_HIT_NAMES[hit];
  if (shot && (shot === hit || variants?.includes(shot))) return shot;
  if (!variants) return hit;
  const used = variants.filter((v) => usedInMatch.has(v));
  return used.length === 1 ? used[0]! : null;
}

/** Arsenal category of a firearm / special weapon; null for utility and world damage. */
export function arsenalCategory(weapon: string | null): ArsenalCategory | null {
  const w = canonicalWeapon(weapon);
  if (!w || UTILITY_WEAPONS.has(w) || WORLD_WEAPONS.has(w) || w === "c4") return null;
  if (isKnife(w) || w === "knife" || w === "taser") return "special";
  if (SHOTGUNS.has(w)) return "shotgun";
  if (MACHINEGUNS.has(w)) return "machinegun";
  const cls = weaponClass(w);
  if (cls === "rifle" || cls === "sniper" || cls === "smg" || cls === "pistol") return cls;
  return "special";
}

// ── helpers ───────────────────────────────────────────────────────────────────────────────────

const round6 = (v: number) => Math.round(v * 1_000_000) / 1_000_000;
const ratio = (num: number, den: number) => (den > 0 ? round6(num / den) : null);
const sideOf = (v: string | null): Side | null => (v === "CT" || v === "T" ? v : null);
const sameSide = (a: string | null, b: string | null) =>
  sideOf(a) !== null && sideOf(a) === sideOf(b);
const HITGROUPS: Record<string, string> = {
  head: "head",
  neck: "neck",
  chest: "chest",
  stomach: "stomach",
  left_arm: "arms",
  right_arm: "arms",
  arms: "arms",
  left_leg: "legs",
  right_leg: "legs",
  legs: "legs",
};
const BANDS = [
  { key: "close", min: 0, max: 5 },
  { key: "medium", min: 5, max: 15 },
  { key: "long", min: 15, max: 30 },
  { key: "very_long", min: 30, max: Infinity },
] as const;
const bandOf = (d: number) => BANDS.find((b) => d >= b.min && d < b.max)!.key;

/** Deterministic order: value desc, then weapon name asc. */
function pick<T extends { weapon: string }>(
  rows: T[],
  value: (r: T) => number | null,
  keep: (r: T) => boolean = () => true,
): T | null {
  let best: T | null = null;
  let bestV = -Infinity;
  for (const r of rows) {
    if (!keep(r)) continue;
    const v = value(r);
    if (v === null || !(v > 0)) continue;
    if (v > bestV || (v === bestV && best !== null && r.weapon < best.weapon)) {
      best = r;
      bestV = v;
    }
  }
  return best;
}

/** Efficiency order: damage per round, then kills per round, then kills, then name. */
export function compareEfficiency(a: WeaponStats, b: WeaponStats): number {
  return (
    (b.damagePerRound ?? -1) - (a.damagePerRound ?? -1) ||
    (b.killsPerRound ?? -1) - (a.killsPerRound ?? -1) ||
    b.kills - a.kills ||
    a.weapon.localeCompare(b.weapon)
  );
}

// ── aggregator ────────────────────────────────────────────────────────────────────────────────

export function buildArsenal(
  metas: readonly ArsenalMatchMeta[],
  kills: readonly ArsenalKillRow[],
  usage: readonly ArsenalUsageRow[],
  filters: ArsenalFilters = {},
): ArsenalReport {
  const metaById = new Map(metas.map((m) => [m.matchId, m]));
  const inScope = (m: ArsenalMatchMeta) =>
    (!filters.map || m.map === filters.map) &&
    (!filters.matchId || m.matchId === filters.matchId) &&
    (!filters.since || m.playedAt >= filters.since);
  const scoped = metas.filter(inScope);
  const scopedIds = new Set(scoped.map((m) => m.matchId));
  const withEvents = new Set<string>();
  for (const k of kills) if (scopedIds.has(k.matchId)) withEvents.add(k.matchId);
  for (const u of usage) if (scopedIds.has(u.matchId)) withEvents.add(u.matchId);
  const sideOk = (s: string | null) => !filters.side || sideOf(s) === filters.side;

  // Chronological halves for the trend (ties by id → deterministic).
  const ordered = [...scoped]
    .filter((m) => withEvents.has(m.matchId))
    .sort((a, b) => a.playedAt.localeCompare(b.playedAt) || a.matchId.localeCompare(b.matchId));
  const half = Math.floor(ordered.length / 2);
  const recentIds = new Set(ordered.slice(ordered.length - half).map((m) => m.matchId));
  const olderIds = new Set(ordered.slice(0, half).map((m) => m.matchId));

  // Weapons the player used per match (shots + own kills), for hit-name resolution.
  const usedByMatch = new Map<string, Set<string>>();
  const used = (m: string) => {
    let s = usedByMatch.get(m);
    if (!s) usedByMatch.set(m, (s = new Set()));
    return s;
  };
  for (const u of usage) {
    if (u.kind !== "shot") continue;
    const w = canonicalWeapon(u.weapon);
    if (w) used(u.matchId).add(w);
  }
  for (const k of kills) {
    if (k.actor !== k.me) continue;
    const w = canonicalWeapon(k.weapon);
    if (w) used(k.matchId).add(w);
  }

  type Acc = {
    kills: number;
    headshots: number;
    hsFlag: number;
    damage: number;
    damageEvents: number;
    shots: number;
    matches: Set<string>;
    rounds: Set<string>;
    deathsBy: number;
    distances: number[];
    killsByMatch: Map<string, number>;
    killsByRound: Map<string, number>;
    killsByMap: Map<string, number>;
    half: {
      older: { dmg: number; rounds: Set<string> };
      recent: { dmg: number; rounds: Set<string> };
    };
  };
  const acc = new Map<string, Acc>();
  const A = (w: string): Acc => {
    let a = acc.get(w);
    if (!a)
      acc.set(
        w,
        (a = {
          kills: 0,
          headshots: 0,
          hsFlag: 0,
          damage: 0,
          damageEvents: 0,
          shots: 0,
          matches: new Set(),
          rounds: new Set(),
          deathsBy: 0,
          distances: [],
          killsByMatch: new Map(),
          killsByRound: new Map(),
          killsByMap: new Map(),
          half: {
            older: { dmg: 0, rounds: new Set() },
            recent: { dmg: 0, rounds: new Set() },
          },
        }),
      );
    return a;
  };
  const roundKey = (m: string, r: number | null) => `${m}#${r ?? "?"}`;
  const touch = (a: Acc, m: string, r: number | null) => {
    a.matches.add(m);
    if (r !== null) {
      a.rounds.add(roundKey(m, r));
      if (recentIds.has(m)) a.half.recent.rounds.add(roundKey(m, r));
      else if (olderIds.has(m)) a.half.older.rounds.add(roundKey(m, r));
    }
  };

  const totals = {
    kills: 0,
    killsUnidentified: 0,
    teamKills: 0,
    deaths: 0,
    deathsUnidentifiedWeapon: 0,
    suicides: 0,
    worldDeaths: 0,
    teamKilled: 0,
    shots: 0,
    damage: 0,
    damageEvents: 0,
    unresolvedHits: 0,
    teamDamageEvents: 0,
    utilityDamage: 0,
  };

  // Usage: shots and hits.
  for (const u of usage) {
    if (!scopedIds.has(u.matchId)) continue;
    if (u.kind === "team_damage") {
      if (!filters.side) totals.teamDamageEvents += u.events;
      continue;
    }
    if (!sideOk(u.side)) continue;
    if (u.kind === "shot") {
      const w = canonicalWeapon(u.weapon);
      const cat = arsenalCategory(w);
      if (!w || !cat) continue; // grenade throws are not shots of a weapon
      if (filters.category && cat !== filters.category) continue;
      const a = A(w);
      a.shots += u.events;
      totals.shots += u.events;
      touch(a, u.matchId, u.round);
      continue;
    }
    // damage
    const raw = canonicalWeapon(u.weapon);
    const dmg = typeof u.damage === "number" && Number.isFinite(u.damage) ? u.damage : 0;
    if (raw && (UTILITY_WEAPONS.has(raw) || WORLD_WEAPONS.has(raw))) {
      if (UTILITY_WEAPONS.has(raw)) totals.utilityDamage += dmg;
      continue;
    }
    const w = resolveHitWeapon(u.weapon, u.shotWeapon, used(u.matchId));
    const cat = arsenalCategory(w);
    if (!w || !cat) {
      totals.unresolvedHits += u.events;
      continue;
    }
    if (filters.category && cat !== filters.category) continue;
    const a = A(w);
    a.damage += dmg;
    a.damageEvents += u.events;
    totals.damage += dmg;
    totals.damageEvents += u.events;
    touch(a, u.matchId, u.round);
    if (recentIds.has(u.matchId)) a.half.recent.dmg += dmg;
    else if (olderIds.has(u.matchId)) a.half.older.dmg += dmg;
  }

  // Kills and deaths.
  const deathAcc = new Map<
    string,
    {
      deaths: number;
      headshots: number;
      maps: Map<string, number>;
      bySide: DeathWeaponStats["bySide"];
    }
  >();
  const opp = new Map<string, { deaths: number; weapons: Map<string, number> }>();
  const hitgroupKills = new Map<string, number>();
  let hitgroupCovered = 0;
  const distances: number[] = [];
  const bands = new Map<string, { kills: number; deaths: number }>(
    BANDS.map((b) => [b.key, { kills: 0, deaths: 0 }]),
  );
  const flags = {
    wallbang: { value: 0, covered: 0 },
    noscope: { value: 0, covered: 0 },
    thruSmoke: { value: 0, covered: 0 },
    inAir: { value: 0, covered: 0 },
  };
  const killsByRoundAll = new Map<string, number>();
  const killsBySide = { CT: 0, T: 0, unknown: 0 };
  const mapKD = new Map<string, { kills: number; deaths: number }>();
  const perMatch = new Map<string, { kills: number; hs: number; multi: number }>();
  let headshotsAll = 0;
  const feats: ArsenalFeat[] = [];
  let longest: ArsenalFeat | null = null;
  let streakBest: ArsenalFeat | null = null;
  const streak = new Map<string, number>();

  const sortedKills = [...kills]
    .filter((k) => scopedIds.has(k.matchId))
    .sort((a, b) => a.matchId.localeCompare(b.matchId) || (a.tick ?? 0) - (b.tick ?? 0));
  for (const k of sortedKills) {
    const meta = metaById.get(k.matchId)!;
    const map = meta.map ?? "";
    const iKilled = k.actor === k.me && k.victim !== k.me;
    const iDied = k.victim === k.me;
    if (iKilled) {
      if (!sideOk(k.actorSide)) continue;
      if (sameSide(k.actorSide, k.victimSide)) {
        totals.teamKills += 1;
        continue;
      }
      const w = canonicalWeapon(k.weapon);
      const cat = arsenalCategory(w);
      if (!w || !cat) {
        // utility / world / unknown name — a real kill, not a weapon kill
        totals.killsUnidentified += 1;
        continue;
      }
      if (filters.category && cat !== filters.category) continue;
      const a = A(w);
      a.kills += 1;
      totals.kills += 1;
      touch(a, k.matchId, k.round);
      if (typeof k.headshot === "boolean") {
        a.hsFlag += 1;
        if (k.headshot) {
          a.headshots += 1;
          headshotsAll += 1;
        }
      }
      if (typeof k.distance === "number" && Number.isFinite(k.distance) && k.distance >= 0) {
        a.distances.push(k.distance);
        distances.push(k.distance);
        bands.get(bandOf(k.distance))!.kills += 1;
        if (!longest || k.distance > longest.value)
          longest = {
            key: "longestKill",
            value: round6(k.distance),
            matchId: k.matchId,
            map: meta.map,
            playedAt: meta.playedAt,
            weapon: w,
            round: k.round,
          };
      }
      a.killsByMatch.set(k.matchId, (a.killsByMatch.get(k.matchId) ?? 0) + 1);
      const rk = roundKey(k.matchId, k.round);
      if (k.round !== null) {
        a.killsByRound.set(rk, (a.killsByRound.get(rk) ?? 0) + 1);
        killsByRoundAll.set(rk, (killsByRoundAll.get(rk) ?? 0) + 1);
      }
      if (map) a.killsByMap.set(map, (a.killsByMap.get(map) ?? 0) + 1);
      const g = k.hitgroup ? (HITGROUPS[k.hitgroup] ?? "other") : null;
      if (g) {
        hitgroupCovered += 1;
        hitgroupKills.set(g, (hitgroupKills.get(g) ?? 0) + 1);
      }
      for (const [key, val] of [
        ["wallbang", k.wallbang],
        ["noscope", k.noscope],
        ["thruSmoke", k.thruSmoke],
        ["inAir", k.inAir],
      ] as const) {
        if (typeof val === "boolean") {
          flags[key].covered += 1;
          if (val) flags[key].value += 1;
        }
      }
      const s = sideOf(k.actorSide);
      killsBySide[s ?? "unknown"] += 1;
      if (map) {
        const mk = mapKD.get(map) ?? { kills: 0, deaths: 0 };
        mk.kills += 1;
        mapKD.set(map, mk);
      }
      const pm = perMatch.get(k.matchId) ?? { kills: 0, hs: 0, multi: 0 };
      pm.kills += 1;
      if (k.headshot) pm.hs += 1;
      perMatch.set(k.matchId, pm);
      const run = (streak.get(k.matchId) ?? 0) + 1;
      streak.set(k.matchId, run);
      if (!streakBest || run > streakBest.value)
        streakBest = {
          key: "bestKillStreak",
          value: run,
          matchId: k.matchId,
          map: meta.map,
          playedAt: meta.playedAt,
          weapon: null,
          round: k.round,
        };
    } else if (iDied) {
      if (!sideOk(k.victimSide)) continue;
      streak.set(k.matchId, 0);
      if (!k.actor) {
        totals.worldDeaths += 1;
        continue;
      }
      if (k.actor === k.me) {
        totals.suicides += 1;
        continue;
      }
      if (sameSide(k.actorSide, k.victimSide)) {
        totals.teamKilled += 1;
        continue;
      }
      const w = canonicalWeapon(k.weapon);
      const cat = arsenalCategory(w);
      totals.deaths += 1;
      if (map) {
        const mk = mapKD.get(map) ?? { kills: 0, deaths: 0 };
        mk.deaths += 1;
        mapKD.set(map, mk);
      }
      if (typeof k.distance === "number" && Number.isFinite(k.distance) && k.distance >= 0)
        bands.get(bandOf(k.distance))!.deaths += 1;
      if (!w) {
        totals.deathsUnidentifiedWeapon += 1;
      } else {
        if (filters.category && cat !== filters.category) continue;
        const d = deathAcc.get(w) ?? {
          deaths: 0,
          headshots: 0,
          maps: new Map<string, number>(),
          bySide: { CT: 0, T: 0, unknown: 0 },
        };
        d.deaths += 1;
        if (k.headshot) d.headshots += 1;
        if (map) d.maps.set(map, (d.maps.get(map) ?? 0) + 1);
        d.bySide[sideOf(k.victimSide) ?? "unknown"] += 1;
        deathAcc.set(w, d);
        if (cat) A(w).deathsBy += 1;
      }
      const name = k.otherName?.trim();
      if (name) {
        const o = opp.get(name) ?? { deaths: 0, weapons: new Map<string, number>() };
        o.deaths += 1;
        if (w) o.weapons.set(w, (o.weapons.get(w) ?? 0) + 1);
        opp.set(name, o);
      }
    }
  }

  // Multi-kills per round.
  const multi = { k2: 0, k3: 0, k4: 0, k5: 0 };
  let mostRound: ArsenalFeat | null = null;
  for (const [rk, n] of killsByRoundAll) {
    if (n >= 5) multi.k5 += 1;
    else if (n === 4) multi.k4 += 1;
    else if (n === 3) multi.k3 += 1;
    else if (n === 2) multi.k2 += 1;
    const [m, r] = rk.split("#");
    if (n >= 2) {
      const pm = perMatch.get(m!);
      if (pm) pm.multi += 1;
    }
    if (
      !mostRound ||
      n > mostRound.value ||
      (n === mostRound.value && rk < `${mostRound.matchId}#${mostRound.round}`)
    ) {
      const meta = metaById.get(m!)!;
      mostRound = {
        key: "mostKillsRound",
        value: n,
        matchId: m!,
        map: meta.map,
        playedAt: meta.playedAt,
        weapon: null,
        round: r === "?" ? null : Number(r),
      };
    }
  }

  const matchFeat = (
    key: ArsenalFeat["key"],
    val: (pm: { kills: number; hs: number; multi: number }) => number,
  ): ArsenalFeat | null => {
    let best: ArsenalFeat | null = null;
    for (const [m, pm] of [...perMatch].sort(([a], [b]) => a.localeCompare(b))) {
      const v = val(pm);
      if (v > 0 && (!best || v > best.value)) {
        const meta = metaById.get(m)!;
        best = {
          key,
          value: v,
          matchId: m,
          map: meta.map,
          playedAt: meta.playedAt,
          weapon: null,
          round: null,
        };
      }
    }
    return best;
  };
  const dmgByMatch = new Map<string, number>();
  for (const u of usage) {
    if (u.kind !== "damage" || !scopedIds.has(u.matchId) || !sideOk(u.side)) continue;
    const raw = canonicalWeapon(u.weapon);
    if (raw && (UTILITY_WEAPONS.has(raw) || WORLD_WEAPONS.has(raw))) continue;
    const w = resolveHitWeapon(u.weapon, u.shotWeapon, used(u.matchId));
    const cat = arsenalCategory(w);
    if (!w || !cat || (filters.category && cat !== filters.category)) continue;
    dmgByMatch.set(u.matchId, (dmgByMatch.get(u.matchId) ?? 0) + (u.damage ?? 0));
  }
  let mostDmg: ArsenalFeat | null = null;
  for (const [m, d] of [...dmgByMatch].sort(([a], [b]) => a.localeCompare(b))) {
    if (d > 0 && (!mostDmg || d > mostDmg.value)) {
      const meta = metaById.get(m)!;
      mostDmg = {
        key: "mostDamageMatch",
        value: Math.round(d),
        matchId: m,
        map: meta.map,
        playedAt: meta.playedAt,
        weapon: null,
        round: null,
      };
    }
  }
  for (const f of [
    matchFeat("mostKillsMatch", (pm) => pm.kills),
    mostRound,
    matchFeat("mostHeadshotsMatch", (pm) => pm.hs),
    longest,
    mostDmg,
    streakBest,
    matchFeat("mostMultiKillsMatch", (pm) => pm.multi),
  ])
    if (f && f.value > 0) feats.push(f);

  // Weapon rows.
  const weapons: WeaponStats[] = [...acc.entries()]
    .map(([weapon, a]) => {
      const category = arsenalCategory(weapon)!;
      const rounds = a.rounds.size;
      const ranked =
        a.damageEvents >= EFFICIENCY_MIN_DAMAGE_EVENTS && rounds >= EFFICIENCY_MIN_ROUNDS;
      let bestMatch: WeaponStats["bestMatch"] = null;
      for (const [m, n] of [...a.killsByMatch].sort(([x], [y]) => x.localeCompare(y))) {
        if (!bestMatch || n > bestMatch.kills) {
          const meta = metaById.get(m)!;
          bestMatch = { matchId: m, map: meta.map, playedAt: meta.playedAt, kills: n };
        }
      }
      let topMap: WeaponStats["topMap"] = null;
      for (const [map, n] of [...a.killsByMap].sort(([x], [y]) => x.localeCompare(y)))
        if (!topMap || n > topMap.kills) topMap = { map, kills: n };
      const o = a.half.older;
      const r = a.half.recent;
      const trend =
        o.rounds.size >= TREND_MIN_ROUNDS && r.rounds.size >= TREND_MIN_ROUNDS
          ? {
              older: round6(o.dmg / o.rounds.size),
              recent: round6(r.dmg / r.rounds.size),
              delta: round6(r.dmg / r.rounds.size - o.dmg / o.rounds.size),
            }
          : null;
      const sum = a.distances.reduce((s, d) => s + d, 0);
      return {
        weapon,
        category,
        kills: a.kills,
        headshots: a.headshots,
        killsWithHsFlag: a.hsFlag,
        hsRate: ratio(a.headshots, a.hsFlag),
        damage: Math.round(a.damage),
        damageEvents: a.damageEvents,
        damagePerHit: ratio(a.damage, a.damageEvents),
        shots: a.shots,
        matches: a.matches.size,
        rounds,
        deathsBy: a.deathsBy,
        killShare: ratio(a.kills, totals.kills),
        damagePerRound: ratio(a.damage, rounds),
        killsPerRound: ratio(a.kills, rounds),
        efficiency: ranked ? ("RANKED" as const) : ("INSUFFICIENT_SAMPLE" as const),
        longestKill: a.distances.length ? round6(Math.max(...a.distances)) : null,
        avgKillDistance: a.distances.length ? round6(sum / a.distances.length) : null,
        bestMatch,
        topMap,
        mostKillsInRound: Math.max(0, ...a.killsByRound.values()),
        trend,
      };
    })
    // Only weapons the player actually used (a weapon that only killed the player is listed in
    // deathsBy, never in the player's own arsenal).
    .filter((w) => w.kills > 0 || w.shots > 0 || w.damageEvents > 0)
    .sort((a, b) => b.kills - a.kills || b.damage - a.damage || a.weapon.localeCompare(b.weapon));

  const deathsBy: DeathWeaponStats[] = [...deathAcc.entries()]
    .map(([weapon, d]) => {
      let topMap: DeathWeaponStats["topMap"] = null;
      for (const [map, n] of [...d.maps].sort(([x], [y]) => x.localeCompare(y)))
        if (!topMap || n > topMap.deaths) topMap = { map, deaths: n };
      return {
        weapon,
        category: arsenalCategory(weapon),
        deaths: d.deaths,
        headshots: d.headshots,
        topMap,
        bySide: d.bySide,
      };
    })
    .sort((a, b) => b.deaths - a.deaths || a.weapon.localeCompare(b.weapon));

  const opponents: OpponentStats[] = [...opp.entries()]
    .map(([name, o]) => {
      let topWeapon: string | null = null;
      let n = 0;
      for (const [w, c] of [...o.weapons].sort(([x], [y]) => x.localeCompare(y)))
        if (c > n) {
          n = c;
          topWeapon = w;
        }
      return { name, deaths: o.deaths, topWeapon };
    })
    .sort((a, b) => b.deaths - a.deaths || a.name.localeCompare(b.name))
    .slice(0, 10);

  const ranked = weapons.filter((w) => w.efficiency === "RANKED").sort(compareEfficiency);
  const pistols = weapons.filter((w) => w.category === "pistol");
  const catKills = new Map<ArsenalCategory, number>();
  for (const w of weapons) catKills.set(w.category, (catKills.get(w.category) ?? 0) + w.kills);
  let favoriteCategory: ArsenalReport["highlights"]["favoriteCategory"] = null;
  for (const c of ARSENAL_CATEGORIES) {
    const n = catKills.get(c) ?? 0;
    if (n > 0 && (!favoriteCategory || n > favoriteCategory.kills))
      favoriteCategory = { category: c, kills: n };
  }

  const sortedDist = [...distances].sort((a, b) => a - b);
  const median =
    sortedDist.length === 0
      ? null
      : sortedDist.length % 2
        ? sortedDist[(sortedDist.length - 1) / 2]!
        : (sortedDist[sortedDist.length / 2 - 1]! + sortedDist[sortedDist.length / 2]!) / 2;
  const roundsTotal = scoped
    .filter((m) => withEvents.has(m.matchId))
    .reduce<number | null>(
      (s, m) => (s === null || m.roundsPlayed === null ? null : s + m.roundsPlayed),
      0,
    );
  const roundsWithKill = killsByRoundAll.size;

  return {
    version: ARSENAL_VERSION,
    matches: withEvents.size,
    notMeasuredMatches: scoped.length - withEvents.size,
    rounds: filters.side ? null : roundsTotal,
    weapons,
    deathsBy,
    opponents,
    totals: {
      ...totals,
      damage: Math.round(totals.damage),
      utilityDamage: Math.round(totals.utilityDamage),
    },
    highlights: {
      mostUsed: pick(weapons, (w) => w.shots),
      mostKills: pick(weapons, (w) => w.kills),
      mostEfficient: ranked[0] ?? null,
      pistolMostUsed: pick(pistols, (w) => w.shots),
      pistolMostKills: pick(pistols, (w) => w.kills),
      pistolMain: pick(pistols, (w) => w.kills),
      pistolMostEfficient: ranked.find((w) => w.category === "pistol") ?? null,
      killedMeMost: pick(deathsBy, (d) => d.deaths),
      pistolKilledMeMost: pick(
        deathsBy,
        (d) => d.deaths,
        (d) => d.category === "pistol",
      ),
      favoriteCategory,
    },
    aim: {
      kills: totals.kills,
      headshots: headshotsAll,
      hitgroups: [...hitgroupKills.entries()]
        .map(([group, n]) => ({ group, kills: n }))
        .sort((a, b) => b.kills - a.kills || a.group.localeCompare(b.group)),
      hitgroupCoverage: hitgroupCovered,
      damageByHitgroup: damageByHitgroup(usage, scopedIds, sideOk, used, filters.category ?? null),
      distance: {
        avg: distances.length
          ? round6(distances.reduce((s, d) => s + d, 0) / distances.length)
          : null,
        median: median === null ? null : round6(median),
        max: sortedDist.length ? round6(sortedDist[sortedDist.length - 1]!) : null,
      },
      distanceBands: BANDS.map((b) => ({ band: b.key, ...bands.get(b.key)! })),
      ...flags,
    },
    combat: {
      multiKills: multi,
      roundsWithKill,
      roundsWithoutKill:
        roundsTotal === null || filters.side || filters.category
          ? null
          : Math.max(0, roundsTotal - roundsWithKill),
      killsBySide,
      killsByMap: [...mapKD.entries()]
        .map(([map, v]) => ({ map, ...v }))
        .sort((a, b) => b.kills - a.kills || a.map.localeCompare(b.map)),
    },
    feats,
    maps: [...new Set(metas.map((m) => m.map).filter((m): m is string => !!m))].sort(),
  };
}

function damageByHitgroup(
  usage: readonly ArsenalUsageRow[],
  scope: ReadonlySet<string>,
  sideOk: (s: string | null) => boolean,
  used: (m: string) => Set<string>,
  category: ArsenalCategory | null,
): Array<{ group: string; damage: number; events: number }> {
  const out = new Map<string, { damage: number; events: number }>();
  for (const u of usage) {
    if (u.kind !== "damage" || !scope.has(u.matchId) || !sideOk(u.side) || !u.hitgroup) continue;
    const w = resolveHitWeapon(u.weapon, u.shotWeapon, used(u.matchId));
    const cat = arsenalCategory(w);
    if (!w || !cat || (category && cat !== category)) continue;
    const g = HITGROUPS[u.hitgroup] ?? "other";
    const v = out.get(g) ?? { damage: 0, events: 0 };
    v.damage += u.damage ?? 0;
    v.events += u.events;
    out.set(g, v);
  }
  return [...out.entries()]
    .map(([group, v]) => ({ group, damage: Math.round(v.damage), events: v.events }))
    .sort((a, b) => b.damage - a.damage || a.group.localeCompare(b.group));
}
