/**
 * FACEIT MATCH INTELLIGENCE — explicit demo ↔ match association (pure, tested).
 *
 * When the player sends a demo FROM a FACEIT Match Room ("send the demo of this match"), the
 * upload carries a target (`match_demo_requests`, keyed by the demo SHA-256). The automatic Match
 * Identity Resolver keeps its own, stricter rule for unattended convergence (graph-proven full
 * roster); this evaluator decides whether the player's EXPLICIT target may be honoured.
 *
 * It never trusts the click alone. Every check below must pass; anything contradictory or
 * unverifiable leaves the demo as its own match and the request is marked with the reason.
 *  1. same map (both known);
 *  2. same start, within the resolver's tolerance (FACEIT start vs demo start);
 *  3. the uploader's VERIFIED SteamID64 played in the demo;
 *  4. no contradicting final score (direct or swapped);
 *  5. roster: when FACEIT reported the players' game accounts, at least ROSTER_MIN_SHARED of them
 *     are in the demo; when it did not, the other four checks must all be positively proven
 *     (both maps, both starts and both scores known) — otherwise the result is UNVERIFIABLE.
 * Map name, time, nickname or score alone are never enough.
 */
import { MATCH_TIME_TOLERANCE_MS } from "@/lib/canonical/canonical.resolver";

export const ROSTER_MIN_SHARED = 8;

export type AssociationDecision =
  | "ATTACH"
  | "REJECT_MAP"
  | "REJECT_TIME"
  | "REJECT_PLAYER_ABSENT"
  | "REJECT_SCORE"
  | "REJECT_ROSTER"
  | "UNVERIFIABLE";

export interface AssociationSide {
  map: string | null;
  startedAt: string | null;
  scoreTeamA: number | null;
  scoreTeamB: number | null;
  /** SteamID64s known for the participants (demo: all; FACEIT: roster game accounts, if any). */
  steamIds: readonly string[];
}

export interface AssociationInput {
  target: AssociationSide;
  demo: AssociationSide;
  verifiedSteamId64: string | null;
}

export interface AssociationResult {
  decision: AssociationDecision;
  signals: string[];
  sharedRoster: number | null;
  timeDeltaMs: number | null;
}

const ms = (iso: string | null) => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

function scoresKnown(s: AssociationSide) {
  return s.scoreTeamA !== null && s.scoreTeamB !== null;
}

function scoresAgree(a: AssociationSide, b: AssociationSide): boolean {
  return (
    (a.scoreTeamA === b.scoreTeamA && a.scoreTeamB === b.scoreTeamB) ||
    (a.scoreTeamA === b.scoreTeamB && a.scoreTeamB === b.scoreTeamA)
  );
}

const normMap = (m: string | null) => (m ? m.trim().toLowerCase().replace(/^de_/, "") : null);

export function evaluateExplicitAssociation(input: AssociationInput): AssociationResult {
  const { target, demo } = input;
  const signals: string[] = [];
  const tA = ms(target.startedAt);
  const tB = ms(demo.startedAt);
  const delta = tA !== null && tB !== null ? Math.abs(tA - tB) : null;
  const demoIds = new Set(demo.steamIds);
  const shared = target.steamIds.length
    ? target.steamIds.filter((id) => demoIds.has(id)).length
    : null;
  const out = (decision: AssociationDecision): AssociationResult => ({
    decision,
    signals: [...new Set(signals)].sort(),
    sharedRoster: shared,
    timeDeltaMs: delta,
  });

  const mapA = normMap(target.map);
  const mapB = normMap(demo.map);
  if (mapA && mapB && mapA !== mapB) {
    signals.push("map_differs");
    return out("REJECT_MAP");
  }
  if (mapA && mapB) signals.push("map_equal");

  if (delta !== null && delta > MATCH_TIME_TOLERANCE_MS) {
    signals.push("time_far");
    return out("REJECT_TIME");
  }
  if (delta !== null) signals.push("time_close");

  if (!input.verifiedSteamId64 || !demoIds.has(input.verifiedSteamId64)) {
    signals.push(input.verifiedSteamId64 ? "uploader_not_in_demo" : "uploader_steam_unverified");
    return out("REJECT_PLAYER_ABSENT");
  }
  signals.push("uploader_in_demo");

  if (scoresKnown(target) && scoresKnown(demo)) {
    if (!scoresAgree(target, demo)) {
      signals.push("score_contradiction");
      return out("REJECT_SCORE");
    }
    signals.push("score_equal");
  }

  if (shared !== null) {
    if (input.verifiedSteamId64 && !target.steamIds.includes(input.verifiedSteamId64)) {
      signals.push("uploader_not_in_faceit_roster");
      return out("REJECT_ROSTER");
    }
    if (shared < ROSTER_MIN_SHARED) {
      signals.push("roster_overlap_low");
      return out("REJECT_ROSTER");
    }
    signals.push("roster_overlap");
    if (!mapA || !mapB || delta === null) {
      signals.push("map_or_time_unknown");
      return out("UNVERIFIABLE");
    }
    return out("ATTACH");
  }

  // No FACEIT roster accounts: every other fact must be positively proven.
  if (!mapA || !mapB || delta === null || !scoresKnown(target) || !scoresKnown(demo)) {
    signals.push("insufficient_evidence");
    return out("UNVERIFIABLE");
  }
  signals.push("no_roster_accounts");
  return out("ATTACH");
}
