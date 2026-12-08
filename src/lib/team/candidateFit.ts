/**
 * CS2 PRO TIMES — cs2.team-candidate-fit.v1 (pure, deterministic, no I/O). Plan §6.6.
 *
 * How well an LFT player's declared preferences fit a team's recruitment listing: a MATCH of
 * declared preferences, not a skill rating. It never changes or re-weights the individual
 * CS2 PRO Score (pro-score-v1), which is only checked against the team's declared range.
 *
 * Weights (points): role 35 (main role 35, secondary 20), level 20 (inside the range 20,
 * within one band = 10 points of the range 10), availability 20 (share of overlapping
 * days/periods), language 15 (any language in common), maps 10 (overlap ÷ team pool).
 * A criterion without data on either side scores nothing and is shown as "not informed";
 * the result is the points earned over the points of the informed criteria (0–100).
 */
export const CANDIDATE_FIT_VERSION = "cs2.team-candidate-fit.v1";

export const FIT_POINTS = {
  role: 35,
  level: 20,
  availability: 20,
  language: 15,
  maps: 10,
} as const;
export type FitComponent = keyof typeof FIT_POINTS;
/** One band of the 0–100 CS2 PRO Score (pro-score-v1 has no tiers). */
export const FIT_LEVEL_BAND = 10;

export interface FitListing {
  roles: string[];
  languages: string[];
  maps: string[];
  days: number[];
  periods: string[];
  scoreMin: number | null;
  scoreMax: number | null;
}
export interface FitCandidate {
  primaryRole: string | null;
  secondaryRoles: string[];
  languages: string[];
  maps: string[];
  days: number[];
  periods: string[];
  proScore: number | null;
}
export type FitMark = "yes" | "partial" | "no" | "unknown";
/** A factual reason, rendered by the UI from `code` + `values` (never an inference). */
export interface FitReason {
  code:
    | "role_main"
    | "role_secondary"
    | "role_none"
    | "level_in"
    | "level_near"
    | "level_out"
    | "availability"
    | "language_common"
    | "language_none"
    | "maps_common";
  values: string[];
}
export interface FitPart {
  component: FitComponent;
  mark: FitMark;
  /** Points earned; null when not informed. */
  points: number | null;
  max: number;
  reason: FitReason | null;
}
export interface CandidateFit {
  version: typeof CANDIDATE_FIT_VERSION;
  /** 0–100 over the informed criteria; null when fewer than 2 criteria are informed. */
  fit: number | null;
  parts: FitPart[];
  informed: number;
}

const mark = (p: number, max: number): FitMark => (p >= max ? "yes" : p > 0 ? "partial" : "no");
const part = (
  component: FitComponent,
  points: number | null,
  reason: FitReason | null,
): FitPart => {
  const max = FIT_POINTS[component];
  return {
    component,
    max,
    points: points === null ? null : Math.round(points * 10) / 10,
    mark: points === null ? "unknown" : mark(points, max),
    reason,
  };
};

export function candidateFit(listing: FitListing, c: FitCandidate): CandidateFit {
  const parts: FitPart[] = [];

  // role
  if (!listing.roles.length || (!c.primaryRole && !c.secondaryRoles.length)) {
    parts.push(part("role", null, null));
  } else if (c.primaryRole && listing.roles.includes(c.primaryRole)) {
    parts.push(part("role", 35, { code: "role_main", values: [c.primaryRole] }));
  } else {
    const sec = c.secondaryRoles.filter((r) => listing.roles.includes(r));
    parts.push(
      sec.length
        ? part("role", 20, { code: "role_secondary", values: sec })
        : part("role", 0, { code: "role_none", values: [] }),
    );
  }

  // level (CS2 PRO Score only checked against the declared range)
  if (c.proScore === null || (listing.scoreMin === null && listing.scoreMax === null)) {
    parts.push(part("level", null, null));
  } else {
    const lo = listing.scoreMin ?? 0;
    const hi = listing.scoreMax ?? 100;
    const range = [String(lo), String(hi)];
    if (c.proScore >= lo && c.proScore <= hi)
      parts.push(part("level", 20, { code: "level_in", values: range }));
    else if (c.proScore >= lo - FIT_LEVEL_BAND && c.proScore <= hi + FIT_LEVEL_BAND)
      parts.push(part("level", 10, { code: "level_near", values: range }));
    else parts.push(part("level", 0, { code: "level_out", values: range }));
  }

  // availability: share of the team's slots (days and periods) the player also has
  const dayShare =
    listing.days.length && c.days.length
      ? listing.days.filter((d) => c.days.includes(d)).length / listing.days.length
      : null;
  const perShare =
    listing.periods.length && c.periods.length
      ? listing.periods.filter((p) => c.periods.includes(p)).length / listing.periods.length
      : null;
  if (dayShare === null && perShare === null) parts.push(part("availability", null, null));
  else {
    const share =
      dayShare === null
        ? (perShare as number)
        : perShare === null
          ? dayShare
          : (dayShare + perShare) / 2;
    parts.push(
      part("availability", 20 * share, {
        code: "availability",
        values: [String(Math.round(share * 100))],
      }),
    );
  }

  // language: any language in common
  if (!listing.languages.length || !c.languages.length) parts.push(part("language", null, null));
  else {
    const common = c.languages.filter((l) => listing.languages.includes(l));
    parts.push(
      common.length
        ? part("language", 15, { code: "language_common", values: common })
        : part("language", 0, { code: "language_none", values: [] }),
    );
  }

  // maps: overlap ÷ team pool
  if (!listing.maps.length || !c.maps.length) parts.push(part("maps", null, null));
  else {
    const common = listing.maps.filter((m) => c.maps.includes(m));
    parts.push(
      part("maps", (10 * common.length) / listing.maps.length, {
        code: "maps_common",
        values: common,
      }),
    );
  }

  const informed = parts.filter((p) => p.points !== null);
  const max = informed.reduce((s, p) => s + p.max, 0);
  const got = informed.reduce((s, p) => s + (p.points as number), 0);
  return {
    version: CANDIDATE_FIT_VERSION,
    fit: informed.length < 2 || max === 0 ? null : Math.round((got / max) * 100),
    parts,
    informed: informed.length,
  };
}
