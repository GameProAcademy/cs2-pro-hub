/**
 * Real player overview: pure shaping and state derivation (no I/O).
 *
 * Every number here comes from rows the signed-in player can read under RLS
 * (`demo_jobs`, `uploads`, `match_metrics`, `matches`). Nothing is estimated,
 * interpolated or filled with demonstration values: a metric that has no
 * source row is `null`, and a page with no source rows renders an honest
 * state (EMPTY, PROCESSING, IDENTITY_PENDING, BLOCKED, FAILED, ERROR).
 */

import { compositeRatingUnfloored } from "@/lib/pipeline/metrics";
import {
  integrityFromJob,
  matchResult,
  type MatchResult,
  type ResultIntegrity,
  type ResultRound,
} from "@/lib/matchResult/matchResult";
import { pooledValue } from "@/lib/metrics/canonicalAggregate";

export type OverviewState =
  "EMPTY" | "PROCESSING" | "IDENTITY_PENDING" | "BLOCKED" | "FAILED" | "READY";

export type JobStatus =
  | "pending"
  | "processing"
  | "processed"
  | "failed"
  | "cancel_requested"
  | "cancelled"
  | "blocked_raw_audit";

export type JobIdentity = "CONFIRMED" | "PENDING" | "UNATTACHED" | "CONFLICT" | "NOT_APPLICABLE";

export interface OverviewJobRow {
  id: string;
  upload_id: string;
  status: string;
  queued_at: string;
  finished_at: string | null;
  error_code: string | null;
  attachment_state: string | null;
  attachment_confirmation_status: string | null;
  /** Canonical match the job produced (processed jobs only). */
  match_id?: string | null;
  /** Admission contract v3 verdict and limitations, when the job was admitted by v3. */
  admission_verdict?: string | null;
  admission_limitations?: string[] | null;
  /** PM6 C: cs2.match-integrity.v1 decision of the job (null before the contract). */
  match_integrity?: unknown;
}

/**
 * How a match was admitted. CERTIFIED: every gate verified (v3 PASS). LIMITED: admitted
 * by admission contract v3 with declared limitations. null: no v3 decision for it.
 */
export type MatchAdmission = "CERTIFIED" | "LIMITED";

export interface OverviewJob {
  jobId: string;
  uploadId: string;
  fileName: string | null;
  status: JobStatus;
  queuedAt: string;
  finishedAt: string | null;
  errorCode: string | null;
  identity: JobIdentity;
}

/**
 * Q-21: a demo match's rating before the floor, from the counts the pipeline used (kills, deaths,
 * the historical raw `adr` × rounds = damage given). Only where the match has a rating; other
 * sources keep their stored rating.
 */
function ratingUnfloored(row: OverviewMetricRow, source: string | null): number | null {
  const rating = num(row.rating);
  const adr = num(row.adr);
  const rounds = row.rounds_played;
  if (source !== "demo" || rating === null || adr === null || !rounds || rounds <= 0) return null;
  if (row.kills === null || row.deaths === null) return null;
  return compositeRatingUnfloored(row.kills, row.deaths, adr * rounds, rounds);
}

export interface OverviewMetricRow {
  match_id: string;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  /** Historical (uncapped, all victims): input of pro-score-v1 / dna-weighted-v2 only. */
  adr: number | string | null;
  /** enemy-hp-v1 (demo matches): the damage behind the ADR shown to players. */
  damage_enemy_hp?: number | null;
  damage_enemy_hp_excluded_hits?: number | null;
  kast: number | string | null;
  hs_percent: number | string | null;
  rating: number | string | null;
  rounds_played: number | null;
  first_kills?: number | null;
  first_deaths?: number | null;
  trade_kills?: number | null;
  flash_assists?: number | null;
  utility_damage?: number | string | null;
  clutch_attempts?: number | null;
  clutch_wins?: number | null;
  ct_rating?: number | string | null;
  t_rating?: number | string | null;
}

export interface OverviewMatchRow {
  id: string;
  map: string | null;
  played_at: string | null;
  match_date: string | null;
  created_at: string;
  result: "win" | "loss" | "draw" | null;
  score_player: number | null;
  score_opponent: number | null;
  data_source: string | null;
}

/**
 * Where the match date comes from. `played`: the match's own date (`played_at` or
 * `match_date`). `processed`: neither exists (CS2 demos carry no wall-clock date), so the
 * date is when CS2 PRO stored the match, and the UI must say so.
 */
export type MatchDateSource = "played" | "processed";

/**
 * Why a result is or is not shown. KNOWN: an official result (source or demo) is set.
 * DERIVED: cs2.match-result.v1 reconstructed it from the canonical rounds of an officially ended
 * match (shown as reconstructed, never as official). INCOMPLETE: the end of the match is not
 * verified (no definitive result). CONFLICT: evidence disagrees (no result shown).
 * UNRESOLVED_BY_DEMO: admission v3 limitation L04 and no reconstruction possible.
 * UNKNOWN: null for any other reason.
 */
export type MatchResultStatus =
  "KNOWN" | "DERIVED" | "INCOMPLETE" | "CONFLICT" | "UNRESOLVED_BY_DEMO" | "UNKNOWN";

export const RESULT_UNRESOLVED_LIMITATION = "L04-MATCH-RESULT-UNRESOLVED";

export type FlashAssistMethodView =
  "GAME_FLAG" | "TIMED_ATTRIBUTION" | "MIXED" | "NOT_MEASURED" | "NOT_RECORDED";

export interface OverviewMatch {
  matchId: string;
  map: string | null;
  playedAt: string;
  dateSource: MatchDateSource;
  resultStatus: MatchResultStatus;
  result: "win" | "loss" | "draw" | null;
  scorePlayer: number | null;
  scoreOpponent: number | null;
  source: string | null;
  kills: number | null;
  deaths: number | null;
  assists: number | null;
  /**
   * ADR shown to players (UX-1.0 `enemy-hp-v1`): demo matches = damage_enemy_hp ÷ rounds; FACEIT /
   * Gamersclub = the source's own ADR (already enemy damage). null when not measured — the
   * historical uncapped `match_metrics.adr` is never shown in its place.
   */
  adr: number | null;
  /** enemy-hp-v1 enemy health removed (demo matches), the exact ADR numerator. */
  damageEnemyHp?: number | null;
  /** true when some of the player's hits were left out (unknown side / undeterminable). */
  adrPartial?: boolean;
  kast: number | null;
  hsPercent: number | null;
  rating: number | null;
  /** Q-21: rating before the floor (demo matches, same formula, own counts); null otherwise. */
  ratingUnfloored?: number | null;
  /** NULL when the demo did not prove event timing (opening duels / trades need it). */
  firstKills: number | null;
  firstDeaths: number | null;
  tradeKills: number | null;
  flashAssists: number | null;
  /**
   * Fase 4.0.1 — how the flash-assist count of this match was obtained
   * (match_flash_assist_provenance). NOT_RECORDED: processed before provenance existed.
   */
  flashAssistMethod?: FlashAssistMethodView;
  utilityDamage: number | null;
  clutchAttempts: number | null;
  clutchWins: number | null;
  /** Match rating restricted to the player's CT / T rounds (same formula). */
  ctRating: number | null;
  tRating: number | null;
  /** Rounds the player played in this match (denominator of every per-round rate). */
  roundsPlayed: number | null;
  admission: MatchAdmission | null;
  limitations: string[];
  /**
   * PM6 C: how the match ended and how many valid rounds were analysed (from the
   * cs2.match-integrity.v1 decision). null when the match predates the contract.
   */
  matchEnd?: { endedBy: "NORMAL" | "SURRENDER"; validRounds: number } | null;
  /**
   * cs2.match-result.v1 — the full decision (provenance, played rounds, reasons). Server-built
   * from the canonical rounds; carries no participant key. null when it was not computed.
   */
  matchResult?: MatchResult | null;
}

export interface OverviewAggregates {
  matches: number;
  /** Matches that carry each value; an average never includes a missing value. */
  kd: number | null;
  adr: number | null;
  /** enemy-hp-v1: matches whose ADR is PARTIAL (some hits left out); the pooled ADR is a floor. */
  adrPartialMatches: number;
  kast: number | null;
  hsPercent: number | null;
  rating: number | null;
  wins: number;
  /** Matches with a win or a loss: the win-rate denominator. */
  decided: number;
  /** Matches without a decided result (L04, end not verified, conflict…): never counted. */
  resultUnresolved: number;
  /** Decided matches whose result was reconstructed from the rounds (cs2.match-result.v1). */
  resultDerived: number;
  /** Matches admitted with declared limitations (admission contract v3). */
  limited: number;
}

export interface PlayerOverview {
  state: OverviewState;
  generatedAt: string;
  counts: Record<
    "total" | "inFlight" | "processed" | "failed" | "blocked" | "cancelled" | "identityPending",
    number
  >;
  latestJobs: OverviewJob[];
  matches: OverviewMatch[];
  aggregates: OverviewAggregates | null;
}

const JOB_STATUSES: readonly JobStatus[] = [
  "pending",
  "processing",
  "processed",
  "failed",
  "cancel_requested",
  "cancelled",
  "blocked_raw_audit",
];

const CONFIRMED = new Set(["user_confirmed", "manual_selected"]);

export function jobStatus(value: string): JobStatus | null {
  return (JOB_STATUSES as readonly string[]).includes(value) ? (value as JobStatus) : null;
}

/** Identity of the player in a processed demo; only processed jobs can have one. */
export function jobIdentity(
  row: Pick<OverviewJobRow, "status" | "attachment_state" | "attachment_confirmation_status">,
): JobIdentity {
  if (row.status !== "processed") return "NOT_APPLICABLE";
  if (row.attachment_state === "conflict") return "CONFLICT";
  if (row.attachment_state !== "attached") return "UNATTACHED";
  return CONFIRMED.has(row.attachment_confirmation_status ?? "") ? "CONFIRMED" : "PENDING";
}

function num(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * UX-1.0 — the ADR shown to players (`enemy-hp-v1`, src/lib/metrics/enemyDamage.ts). Demo rows use
 * damage_enemy_hp ÷ rounds; rows from FACEIT/Gamersclub carry the source's own ADR. A demo row
 * without damage_enemy_hp is NOT MEASURED (null), never the historical uncapped value.
 */
export function playerAdr(
  row: Pick<
    OverviewMetricRow,
    "adr" | "damage_enemy_hp" | "damage_enemy_hp_excluded_hits" | "rounds_played"
  >,
  source: string | null,
): { adr: number | null; damageEnemyHp: number | null; adrPartial: boolean } {
  const hp = num(row.damage_enemy_hp);
  const rounds = row.rounds_played;
  if (hp !== null && rounds && rounds > 0) {
    return {
      adr: Math.round((hp / rounds) * 10) / 10,
      damageEnemyHp: hp,
      adrPartial: (num(row.damage_enemy_hp_excluded_hits) ?? 0) > 0,
    };
  }
  if (source && source !== "demo")
    return { adr: num(row.adr), damageEnemyHp: null, adrPartial: false };
  return { adr: null, damageEnemyHp: null, adrPartial: false };
}

export function aggregate(matches: OverviewMatch[]): OverviewAggregates | null {
  if (!matches.length) return null;
  const kd = pooledValue(matches, "kd");
  const decided = matches.filter((m) => m.result === "win" || m.result === "loss");
  return {
    matches: matches.length,
    // metrics-catalog-v2: every rate pooled over its own denominator (canonicalAggregate.ts),
    // the same function the X-ray, the AI Coach and Evolution use.
    kd: kd.value,
    adr: pooledValue(matches, "adr").value,
    adrPartialMatches: matches.filter((m) => m.adr !== null && m.adrPartial).length,
    kast: pooledValue(matches, "kast").value,
    hsPercent: pooledValue(matches, "hsPercent").value,
    rating: pooledValue(matches, "rating").value,
    wins: matches.filter((m) => m.result === "win").length,
    decided: decided.length,
    resultUnresolved: matches.filter((m) => m.result === null).length,
    resultDerived: matches.filter((m) => m.result !== null && m.resultStatus === "DERIVED").length,
    limited: matches.filter((m) => m.admission === "LIMITED").length,
  };
}

/**
 * One real match per `match_metrics` row the player owns, joined with its
 * canonical match. A metric row whose match is not readable is dropped, never
 * shown with invented context.
 */
export function shapeMatches(
  metrics: OverviewMetricRow[],
  matches: OverviewMatchRow[],
  jobs: OverviewJobRow[] = [],
  resultInputs: Map<string, MatchResultRoundsInput> | null = null,
): OverviewMatch[] {
  const byId = new Map(matches.map((m) => [m.id, m]));
  const admission = admissionByMatch(jobs);
  const ends = matchEndByMatch(jobs);
  const integrity = integrityByMatch(jobs);
  return metrics
    .flatMap((row) => {
      const match = byId.get(row.match_id);
      if (!match) return [];
      const admitted = admission.get(match.id);
      const ownDate = match.played_at ?? match.match_date;
      const l04 = admitted?.limitations.includes(RESULT_UNRESOLVED_LIMITATION) ?? false;
      const computed = resultInputs ? resultFor(match, resultInputs, integrity) : null;
      const shown = computed
        ? {
            resultStatus: statusOf(computed, l04),
            result: computed.playerResult,
            scorePlayer: computed.teamScore,
            scoreOpponent: computed.opponentScore,
          }
        : {
            resultStatus:
              match.result !== null
                ? ("KNOWN" as const)
                : l04
                  ? ("UNRESOLVED_BY_DEMO" as const)
                  : ("UNKNOWN" as const),
            result: match.result,
            scorePlayer: match.score_player,
            scoreOpponent: match.score_opponent,
          };
      return [
        {
          matchId: match.id,
          map: match.map,
          playedAt: ownDate ?? match.created_at,
          dateSource: ownDate ? ("played" as const) : ("processed" as const),
          ...shown,
          matchResult: computed,
          source: match.data_source,
          kills: row.kills,
          deaths: row.deaths,
          assists: row.assists,
          ...playerAdr(row, match.data_source),
          kast: num(row.kast),
          hsPercent: num(row.hs_percent),
          rating: num(row.rating),
          ratingUnfloored: ratingUnfloored(row, match.data_source),
          firstKills: row.first_kills ?? null,
          firstDeaths: row.first_deaths ?? null,
          tradeKills: row.trade_kills ?? null,
          flashAssists: row.flash_assists ?? null,
          utilityDamage: num(row.utility_damage),
          clutchAttempts: row.clutch_attempts ?? null,
          clutchWins: row.clutch_wins ?? null,
          ctRating: num(row.ct_rating),
          tRating: num(row.t_rating),
          roundsPlayed: row.rounds_played ?? null,
          admission: admitted?.admission ?? null,
          limitations: admitted?.limitations ?? [],
          matchEnd: ends.get(match.id) ?? null,
        },
      ];
    })
    .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
}

/**
 * The admission of each match, from the player's own processed jobs that produced it.
 * A match any of whose admitting jobs was LIMITED is LIMITED: limitations are never
 * hidden by another observation of the same match.
 */
export function admissionByMatch(
  jobs: OverviewJobRow[],
): Map<string, { admission: MatchAdmission; limitations: string[] }> {
  const out = new Map<string, { admission: MatchAdmission; limitations: string[] }>();
  for (const job of jobs) {
    if (job.status !== "processed" || !job.match_id) continue;
    if (job.admission_verdict !== "LIMITED" && job.admission_verdict !== "PASS") continue;
    const current = out.get(job.match_id);
    const limitations = [
      ...new Set([...(current?.limitations ?? []), ...(job.admission_limitations ?? [])]),
    ].sort();
    const admission: MatchAdmission =
      current?.admission === "LIMITED" || job.admission_verdict === "LIMITED"
        ? "LIMITED"
        : "CERTIFIED";
    out.set(job.match_id, { admission, limitations });
  }
  return out;
}

/**
 * The overview as stored before cs2.match-result.v1: reconstructed or undecided results are
 * removed and only official ones kept. Used for the AI Coach, whose context and prompt describe
 * the match result as unavailable (L04) — feeding it reconstructed results would contradict that
 * text, and changing it is a prompt change this mission does not make.
 */
export function withStoredResultsOnly(overview: PlayerOverview): PlayerOverview {
  const matches = overview.matches.map((m) =>
    m.resultStatus === "KNOWN"
      ? { ...m, matchResult: null }
      : {
          ...m,
          result: null,
          scorePlayer: null,
          scoreOpponent: null,
          resultStatus: m.limitations.includes(RESULT_UNRESOLVED_LIMITATION)
            ? ("UNRESOLVED_BY_DEMO" as const)
            : ("UNKNOWN" as const),
          matchResult: null,
        },
  );
  return { ...overview, matches, aggregates: aggregate(matches) };
}

/** The rounds of one match as read by `match_result_inputs` (server only; keys never leave). */
export interface MatchResultRoundsInput {
  ownKeys: string[];
  rounds: ResultRound[] | null;
}

/** cs2.match-integrity.v1 decision of each match from the player's processed jobs. */
export function integrityByMatch(jobs: OverviewJobRow[]): Map<string, ResultIntegrity> {
  const out = new Map<string, ResultIntegrity>();
  for (const job of jobs) {
    if (job.status !== "processed" || !job.match_id) continue;
    const d = integrityFromJob(job.match_integrity);
    if (!d) continue;
    const current = out.get(job.match_id);
    // An eligible decision wins over a non-eligible one; a surrender is never hidden.
    if (current?.eligible && !d.eligible) continue;
    if (current?.endedBy === "SURRENDER" && d.endedBy === "NORMAL") continue;
    out.set(job.match_id, d);
  }
  return out;
}

function resultFor(
  match: OverviewMatchRow,
  inputs: Map<string, MatchResultRoundsInput>,
  integrity: Map<string, ResultIntegrity>,
): MatchResult {
  const read = inputs.get(match.id);
  return matchResult({
    matchId: match.id,
    rounds: read?.rounds ?? null,
    playerKeys: read?.ownKeys ?? [],
    integrity: integrity.get(match.id) ?? null,
    official:
      match.result !== null
        ? {
            result: match.result,
            scorePlayer: match.score_player,
            scoreOpponent: match.score_opponent,
            source: match.data_source === "demo" ? "DEMO_OFFICIAL" : "OFFICIAL_SOURCE",
          }
        : null,
  });
}

function statusOf(r: MatchResult, l04: boolean): MatchResultStatus {
  if (r.source === "OFFICIAL_SOURCE" || r.source === "DEMO_OFFICIAL") return "KNOWN";
  if (r.source === "ROUND_DERIVED") return "DERIVED";
  if (r.status === "CONFLICT") return "CONFLICT";
  if (r.status === "INCOMPLETE") return "INCOMPLETE";
  return l04 ? "UNRESOLVED_BY_DEMO" : "UNKNOWN";
}

/** PM6 C: official end of each match from its eligible match-integrity decisions. */
export function matchEndByMatch(
  jobs: OverviewJobRow[],
): Map<string, { endedBy: "NORMAL" | "SURRENDER"; validRounds: number }> {
  const out = new Map<string, { endedBy: "NORMAL" | "SURRENDER"; validRounds: number }>();
  for (const job of jobs) {
    if (job.status !== "processed" || !job.match_id) continue;
    const d = job.match_integrity;
    if (!d || typeof d !== "object") continue;
    const r = d as Record<string, unknown>;
    if (r["contract"] !== "cs2.match-integrity.v1" || r["eligible"] !== true) continue;
    const endedBy = r["endedBy"];
    const validRounds = r["validRounds"];
    if ((endedBy !== "NORMAL" && endedBy !== "SURRENDER") || !Number.isInteger(validRounds))
      continue;
    // A surrender on any admitting job is never hidden by another observation.
    const current = out.get(job.match_id);
    if (current?.endedBy === "SURRENDER" && endedBy === "NORMAL") continue;
    out.set(job.match_id, { endedBy, validRounds: validRounds as number });
  }
  return out;
}

export function shapeJobs(rows: OverviewJobRow[], fileNames: Map<string, string>): OverviewJob[] {
  return rows.flatMap((row) => {
    const status = jobStatus(row.status);
    if (!status) return [];
    return [
      {
        jobId: row.id,
        uploadId: row.upload_id,
        fileName: fileNames.get(row.upload_id) ?? null,
        status,
        queuedAt: row.queued_at,
        finishedAt: row.finished_at,
        errorCode: row.error_code,
        identity: jobIdentity(row),
      },
    ];
  });
}

export function countJobs(jobs: OverviewJob[]): PlayerOverview["counts"] {
  const by = (predicate: (job: OverviewJob) => boolean) => jobs.filter(predicate).length;
  return {
    total: jobs.length,
    inFlight: by(
      (j) => j.status === "pending" || j.status === "processing" || j.status === "cancel_requested",
    ),
    processed: by((j) => j.status === "processed"),
    failed: by((j) => j.status === "failed"),
    blocked: by((j) => j.status === "blocked_raw_audit"),
    cancelled: by((j) => j.status === "cancelled"),
    identityPending: by(
      (j) => j.identity === "PENDING" || j.identity === "UNATTACHED" || j.identity === "CONFLICT",
    ),
  };
}

/**
 * READY needs at least one real match with the player's metrics. Otherwise the
 * most actionable truthful state wins: work in flight, then an identity the
 * player must confirm, then demos stopped by the RAW audit, then failures.
 */
export function deriveState(counts: PlayerOverview["counts"], matches: number): OverviewState {
  if (matches > 0) return "READY";
  if (counts.inFlight > 0) return "PROCESSING";
  if (counts.identityPending > 0) return "IDENTITY_PENDING";
  if (counts.blocked > 0) return "BLOCKED";
  if (counts.failed > 0) return "FAILED";
  return "EMPTY";
}

export function buildOverview(args: {
  jobs: OverviewJobRow[];
  fileNames: Map<string, string>;
  metrics: OverviewMetricRow[];
  matches: OverviewMatchRow[];
  now: Date;
  /** cs2.match-result.v1 inputs; null/absent = not read (results stay as stored). */
  resultInputs?: Map<string, MatchResultRoundsInput> | null;
}): PlayerOverview {
  const jobs = shapeJobs(args.jobs, args.fileNames);
  const matches = shapeMatches(args.metrics, args.matches, args.jobs, args.resultInputs ?? null);
  const counts = countJobs(jobs);
  return {
    state: deriveState(counts, matches.length),
    generatedAt: args.now.toISOString(),
    counts,
    latestJobs: jobs.slice(0, 10),
    matches,
    aggregates: aggregate(matches),
  };
}
