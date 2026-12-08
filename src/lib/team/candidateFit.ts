/**
 * CS2 PRO TIMES — cs2.team-candidate-fit.v1 (pure, deterministic, no I/O).
 *
 * How well an LFT player's stated preferences fit a team's recruitment listing. It is a
 * MATCH between two sets of declared preferences, not a skill rating: it never changes or
 * re-weights the individual CS2 PRO Score (pro-score-v1), which is only checked against the
 * team's declared range. Components without data on either side are reported as "unknown" and
 * left out of the weighted average (never treated as 0 or as a match).
 */
export const CANDIDATE_FIT_VERSION = "cs2.team-candidate-fit.v1";

export const FIT_WEIGHTS = {
  role: 0.35,
  schedule: 0.25,
  language: 0.15,
  region: 0.1,
  maps: 0.1,
  score: 0.05,
} as const;
export type FitComponent = keyof typeof FIT_WEIGHTS;

export interface FitListing {
  roles: string[];
  languages: string[];
  maps: string[];
  days: number[];
  periods: string[];
  scoreMin: number | null;
  scoreMax: number | null;
  region: string | null;
}
export interface FitCandidate {
  primaryRole: string | null;
  secondaryRoles: string[];
  languages: string[];
  maps: string[];
  days: number[];
  periods: string[];
  region: string | null;
  proScore: number | null;
}
export interface FitPart {
  component: FitComponent;
  /** 0–1, or null when one side gave no data. */
  value: number | null;
}
export interface CandidateFit {
  version: typeof CANDIDATE_FIT_VERSION;
  /** 0–100 over the known components; null when fewer than 2 components are known. */
  fit: number | null;
  parts: FitPart[];
  known: number;
}

const overlap = (a: readonly unknown[], b: readonly unknown[]): number => {
  if (!a.length || !b.length) return -1;
  const sb = new Set(b);
  const hits = a.filter((x) => sb.has(x)).length;
  return hits / Math.min(a.length, b.length);
};

export function candidateFit(listing: FitListing, c: FitCandidate): CandidateFit {
  const role = (() => {
    if (!listing.roles.length || (!c.primaryRole && !c.secondaryRoles.length)) return null;
    if (c.primaryRole && listing.roles.includes(c.primaryRole)) return 1;
    return c.secondaryRoles.some((r) => listing.roles.includes(r)) ? 0.6 : 0;
  })();
  const schedule = (() => {
    const d = overlap(listing.days, c.days);
    const p = overlap(listing.periods, c.periods);
    if (d < 0 && p < 0) return null;
    if (d < 0) return p;
    if (p < 0) return d;
    return (d + p) / 2;
  })();
  const lang = overlap(listing.languages, c.languages);
  const mp = overlap(listing.maps, c.maps);
  const region = listing.region && c.region ? (listing.region === c.region ? 1 : 0) : null;
  const score = (() => {
    if (c.proScore === null || (listing.scoreMin === null && listing.scoreMax === null))
      return null;
    const lo = listing.scoreMin ?? 0;
    const hi = listing.scoreMax ?? 100;
    if (c.proScore >= lo && c.proScore <= hi) return 1;
    const dist = c.proScore < lo ? lo - c.proScore : c.proScore - hi;
    return Math.max(0, 1 - dist / 20);
  })();
  const parts: FitPart[] = [
    { component: "role", value: role },
    { component: "schedule", value: schedule },
    { component: "language", value: lang < 0 ? null : lang },
    { component: "region", value: region },
    { component: "maps", value: mp < 0 ? null : mp },
    { component: "score", value: score },
  ];
  const known = parts.filter((p) => p.value !== null);
  const wsum = known.reduce((s, p) => s + FIT_WEIGHTS[p.component], 0);
  const fit =
    known.length < 2 || wsum === 0
      ? null
      : Math.round(
          (known.reduce((s, p) => s + FIT_WEIGHTS[p.component] * (p.value as number), 0) / wsum) *
            100,
        );
  return { version: CANDIDATE_FIT_VERSION, fit, parts, known: known.length };
}
