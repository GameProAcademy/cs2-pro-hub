/**
 * VGL 6.0 finishing — the Arsenal (arsenal-v1) as the AI Coach reads it.
 *
 * Pure and compact: the SAME aggregator the /arsenal page uses (`buildArsenal`), summarised into
 * a small structured block (a few KB) with, for every indicator, its value, method, sample,
 * coverage and status. It never carries event rows, match ids, participant keys or opponent
 * names (the report's `opponents` list is deliberately left out: other players' data).
 *
 * States: MEASURED (the indicator has its data), PARTIAL (measured on part of the kills — the
 * coverage says how many), INSUFFICIENT_SAMPLE (below the arsenal-v1 minimum), NOT_MEASURED
 * (no data — never zero).
 */
import { weaponDisplayName } from "@/components/common/GameVisuals";
import {
  ARSENAL_VERSION,
  EFFICIENCY_MIN_DAMAGE_EVENTS,
  EFFICIENCY_MIN_ROUNDS,
  TREND_MIN_ROUNDS,
  buildArsenal,
  type ArsenalKillRow,
  type ArsenalMatchMeta,
  type ArsenalReport,
  type ArsenalUsageRow,
  type Side,
  type WeaponStats,
} from "@/lib/arsenal/arsenal";

export const COACH_ARSENAL_VERSION = "coach-arsenal-v1";
/** Weapons sent in full (by kills, then shots); the rest are only counted. */
export const COACH_ARSENAL_MAX_WEAPONS = 8;
export const COACH_ARSENAL_MAX_DEATH_WEAPONS = 5;
export const COACH_ARSENAL_MAX_MAPS = 6;
/** Below this many demo matches the Arsenal is an observation, never a tendency. */
export const COACH_ARSENAL_MIN_MATCHES = 3;

export type CoachArsenalStatus = "MEASURED" | "PARTIAL" | "INSUFFICIENT_SAMPLE" | "NOT_MEASURED";

export interface CoachWeapon {
  weapon: string;
  label: string;
  category: string;
  kills: number;
  headshots: number;
  /** headshots ÷ kills with a headshot flag, in % (descriptive style, never accuracy). */
  hsPercent: number | null;
  /** weapon_fire events: shots fired, NOT hits. */
  shots: number;
  damage: number;
  damageEvents: number;
  rounds: number;
  matches: number;
  /** damage ÷ rounds with the weapon (arsenal-v1 efficiency); null without rounds. */
  damagePerRound: number | null;
  killsPerRound: number | null;
  /** RANKED = meets 20 damage events and 5 rounds; below that the weapon is never "better". */
  efficiency: "RANKED" | "INSUFFICIENT_SAMPLE";
  /** Older vs recent half of the matches (damage per round); null below 5 rounds per half. */
  trend: { older: number; recent: number; delta: number } | null;
}

export interface CoachSideArsenal {
  side: Side;
  status: CoachArsenalStatus;
  kills: number;
  deaths: number;
  rounds: number | null;
  /** Top 3 weapons on this side by kills, with their efficiency state on this side. */
  topWeapons: CoachWeapon[];
  mostEfficient: { weapon: string; label: string; damagePerRound: number; rounds: number } | null;
}

export interface CoachArsenal {
  version: typeof COACH_ARSENAL_VERSION;
  method: typeof ARSENAL_VERSION;
  status: CoachArsenalStatus;
  source: "demo round events (canonical player_death, player_hurt, weapon_fire)";
  sample: {
    /** Demo matches with events (FACEIT matches without a demo are NOT counted here). */
    matches: number;
    rounds: number | null;
    /** Matches imported without a demo (e.g. FACEIT): their weapons are NOT_MEASURED. */
    matchesWithoutDemo: number;
    /** true when only the most recent analysed matches were read (cap). */
    capped: boolean;
  };
  efficiencyRule: {
    metric: "damage per round with the weapon";
    minDamageEvents: number;
    minRounds: number;
    trendMinRoundsPerHalf: number;
  };
  identity: {
    /** Arma mais utilizada: most shots fired (shots are not hits). */
    mostUsed: { weapon: string; label: string; shots: number } | null;
    mostKills: { weapon: string; label: string; kills: number } | null;
    mostEfficient: { weapon: string; label: string; damagePerRound: number; rounds: number } | null;
    /** PISTOLA PRINCIPAL = the pistol with the most kills (same criterion as every screen). */
    pistolMain: { weapon: string; label: string; kills: number } | null;
    pistolMostUsed: { weapon: string; label: string; shots: number } | null;
    pistolMostEfficient: {
      weapon: string;
      label: string;
      damagePerRound: number;
      rounds: number;
    } | null;
    favoriteCategory: { category: string; kills: number } | null;
  };
  totals: {
    kills: number;
    deaths: number;
    shots: number;
    damage: number;
    damageEvents: number;
    teamKills: number;
    suicides: number;
    worldDeaths: number;
    killsWithoutWeapon: number;
  };
  weapons: CoachWeapon[];
  weaponsOmitted: number;
  /** Enemy weapons that killed the player most (weapon names only — never who held them). */
  killedBy: Array<{
    weapon: string;
    label: string;
    deaths: number;
    headshots: number;
    bySide: { CT: number; T: number; unknown: number };
  }>;
  bySide: { CT: CoachSideArsenal; T: CoachSideArsenal };
  byMap: Array<{ map: string; kills: number; deaths: number }>;
  style: {
    distance: { avgMeters: number | null; medianMeters: number | null; maxMeters: number | null };
    distanceBands: Array<{ band: string; kills: number; deaths: number }>;
    hitgroups: {
      status: CoachArsenalStatus;
      /** Kills that carry a hitgroup (older demos do not) out of all kills. */
      coveredKills: number;
      totalKills: number;
      groups: Array<{ group: string; kills: number }>;
    };
    special: Record<
      "wallbang" | "noscope" | "thruSmoke" | "inAir",
      { status: CoachArsenalStatus; kills: number; coveredKills: number; totalKills: number }
    >;
    multiKills: { k2: number; k3: number; k4: number; k5: number };
    roundsWithKill: number;
    roundsWithoutKill: number | null;
  };
  /** What the numbers are NOT (the prompt repeats these rules). */
  limits: string[];
}

const r1 = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
const r2 = (v: number | null) => (v === null ? null : Math.round(v * 100) / 100);

export function coachWeaponLabel(w: string): string {
  if (w === "m4a1") return "M4A4";
  if (w === "hkp2000") return "P2000";
  if (w === "knife") return "Knife";
  if (w === "taser") return "Zeus x27";
  return weaponDisplayName(w);
}

function weapon(w: WeaponStats): CoachWeapon {
  return {
    weapon: w.weapon,
    label: coachWeaponLabel(w.weapon),
    category: w.category,
    kills: w.kills,
    headshots: w.headshots,
    hsPercent: w.hsRate === null ? null : r1(w.hsRate * 100),
    shots: w.shots,
    damage: Math.round(w.damage),
    damageEvents: w.damageEvents,
    rounds: w.rounds,
    matches: w.matches,
    damagePerRound: r1(w.damagePerRound),
    killsPerRound: r2(w.killsPerRound),
    efficiency: w.efficiency,
    trend: w.trend
      ? { older: r1(w.trend.older)!, recent: r1(w.trend.recent)!, delta: r1(w.trend.delta)! }
      : null,
  };
}

const byKills = (a: WeaponStats, b: WeaponStats) =>
  b.kills - a.kills || b.shots - a.shots || a.weapon.localeCompare(b.weapon);

const eff = (w: WeaponStats | null) =>
  w && w.damagePerRound !== null
    ? {
        weapon: w.weapon,
        label: coachWeaponLabel(w.weapon),
        damagePerRound: r1(w.damagePerRound)!,
        rounds: w.rounds,
      }
    : null;

function coverage(covered: number, total: number): CoachArsenalStatus {
  if (total === 0 || covered === 0) return "NOT_MEASURED";
  return covered < total ? "PARTIAL" : "MEASURED";
}

function sideBlock(report: ArsenalReport, side: Side): CoachSideArsenal {
  const ranked = report.weapons.filter((w) => w.efficiency === "RANKED");
  const best = [...ranked].sort(
    (a, b) => (b.damagePerRound ?? 0) - (a.damagePerRound ?? 0) || byKills(a, b),
  )[0];
  return {
    side,
    status:
      report.matches === 0
        ? "NOT_MEASURED"
        : report.matches < COACH_ARSENAL_MIN_MATCHES
          ? "INSUFFICIENT_SAMPLE"
          : "MEASURED",
    kills: report.totals.kills,
    deaths: report.totals.deaths,
    rounds: report.rounds,
    topWeapons: [...report.weapons].sort(byKills).slice(0, 3).map(weapon),
    mostEfficient: eff(best ?? null),
  };
}

/**
 * Builds the Coach block from the arsenal payload rows (decoded), or null when there is nothing
 * to say (the Coach then keeps working without it and says the Arsenal is not available).
 */
export function buildCoachArsenal(input: {
  metas: ArsenalMatchMeta[];
  kills: ArsenalKillRow[];
  usage: ArsenalUsageRow[];
  matchesWithoutDemo: number;
  capped: boolean;
}): CoachArsenal | null {
  const report = buildArsenal(input.metas, input.kills, input.usage);
  if (report.matches === 0 && input.matchesWithoutDemo === 0) return null;
  const h = report.highlights;
  const sorted = [...report.weapons].sort(byKills);
  const total = report.aim.kills;
  const special = (k: "wallbang" | "noscope" | "thruSmoke" | "inAir") => {
    const v = report.aim[k];
    return {
      status: coverage(v.covered, total),
      kills: v.value,
      coveredKills: v.covered,
      totalKills: total,
    };
  };
  const status: CoachArsenalStatus =
    report.matches === 0
      ? "NOT_MEASURED"
      : report.matches < COACH_ARSENAL_MIN_MATCHES
        ? "INSUFFICIENT_SAMPLE"
        : input.matchesWithoutDemo > 0
          ? "PARTIAL"
          : "MEASURED";
  return {
    version: COACH_ARSENAL_VERSION,
    method: ARSENAL_VERSION,
    status,
    source: "demo round events (canonical player_death, player_hurt, weapon_fire)",
    sample: {
      matches: report.matches,
      rounds: report.rounds,
      matchesWithoutDemo: input.matchesWithoutDemo,
      capped: input.capped,
    },
    efficiencyRule: {
      metric: "damage per round with the weapon",
      minDamageEvents: EFFICIENCY_MIN_DAMAGE_EVENTS,
      minRounds: EFFICIENCY_MIN_ROUNDS,
      trendMinRoundsPerHalf: TREND_MIN_ROUNDS,
    },
    identity: {
      mostUsed: h.mostUsed
        ? {
            weapon: h.mostUsed.weapon,
            label: coachWeaponLabel(h.mostUsed.weapon),
            shots: h.mostUsed.shots,
          }
        : null,
      mostKills: h.mostKills
        ? {
            weapon: h.mostKills.weapon,
            label: coachWeaponLabel(h.mostKills.weapon),
            kills: h.mostKills.kills,
          }
        : null,
      mostEfficient: eff(h.mostEfficient),
      pistolMain: h.pistolMain
        ? {
            weapon: h.pistolMain.weapon,
            label: coachWeaponLabel(h.pistolMain.weapon),
            kills: h.pistolMain.kills,
          }
        : null,
      pistolMostUsed: h.pistolMostUsed
        ? {
            weapon: h.pistolMostUsed.weapon,
            label: coachWeaponLabel(h.pistolMostUsed.weapon),
            shots: h.pistolMostUsed.shots,
          }
        : null,
      pistolMostEfficient: eff(h.pistolMostEfficient),
      favoriteCategory: h.favoriteCategory,
    },
    totals: {
      kills: report.totals.kills,
      deaths: report.totals.deaths,
      shots: report.totals.shots,
      damage: Math.round(report.totals.damage),
      damageEvents: report.totals.damageEvents,
      teamKills: report.totals.teamKills,
      suicides: report.totals.suicides,
      worldDeaths: report.totals.worldDeaths,
      killsWithoutWeapon: report.totals.killsUnidentified,
    },
    weapons: sorted.slice(0, COACH_ARSENAL_MAX_WEAPONS).map(weapon),
    weaponsOmitted: Math.max(0, sorted.length - COACH_ARSENAL_MAX_WEAPONS),
    killedBy: report.deathsBy.slice(0, COACH_ARSENAL_MAX_DEATH_WEAPONS).map((d) => ({
      weapon: d.weapon,
      label: coachWeaponLabel(d.weapon),
      deaths: d.deaths,
      headshots: d.headshots,
      bySide: d.bySide,
    })),
    bySide: {
      CT: sideBlock(buildArsenal(input.metas, input.kills, input.usage, { side: "CT" }), "CT"),
      T: sideBlock(buildArsenal(input.metas, input.kills, input.usage, { side: "T" }), "T"),
    },
    byMap: report.combat.killsByMap.slice(0, COACH_ARSENAL_MAX_MAPS),
    style: {
      distance: {
        avgMeters: r1(report.aim.distance.avg),
        medianMeters: r1(report.aim.distance.median),
        maxMeters: r1(report.aim.distance.max),
      },
      distanceBands: report.aim.distanceBands,
      hitgroups: {
        status: coverage(report.aim.hitgroupCoverage, total),
        coveredKills: report.aim.hitgroupCoverage,
        totalKills: total,
        groups: report.aim.hitgroups,
      },
      special: {
        wallbang: special("wallbang"),
        noscope: special("noscope"),
        thruSmoke: special("thruSmoke"),
        inAir: special("inAir"),
      },
      multiKills: report.combat.multiKills,
      roundsWithKill: report.combat.roundsWithKill,
      roundsWithoutKill: report.combat.roundsWithoutKill,
    },
    limits: [
      "shots are weapon_fire events, not hits: accuracy is NOT MEASURED",
      "HS% describes style, it is not accuracy or skill",
      "damage per round with a weapon is not absolute skill; only RANKED weapons may be compared",
      "matches without a demo (e.g. FACEIT) have no weapon data",
    ],
  };
}
