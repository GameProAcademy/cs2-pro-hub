/**
 * Fase 4.2 — entrega 4.2.1 (contratos e cobertura das métricas): `metric-contract-v1`.
 *
 * The specification's provenance taxonomy (original §4) and metric envelope, plus the release
 * matrix that says, for every metric the product shows today and every metric the 4.2 deliveries
 * propose, whether it can be released and why not. Pure: it describes and adapts, it computes no
 * statistic. Existing producers (`canonicalMetrics.ts`, `playerDna.ts`, `proScore.ts`,
 * `roundContext.ts`) keep their own contracts (`xray-v1`, `coach-context-v1`); this module maps
 * them onto the common envelope without renaming any consumed field.
 */
import { CANONICAL_METRICS, type CanonicalMetric } from "@/lib/metrics/canonicalMetrics";
import type { XRayObservation } from "@/lib/diagnostics/xray";

/**
 * v1.1 (specification v1.1, 12/11/2026): adds `PARTIAL` to the taxonomy. Additive: every v1
 * envelope is still valid, no consumed field was renamed.
 */
export const METRIC_CONTRACT_VERSION = "metric-contract-v1.1";

/** Specification v1.1 §4, verbatim order (v1.0 had the first seven). */
export const METRIC_STATUSES = [
  "OBSERVED",
  "DERIVED",
  "INFERRED",
  "NOT_OBSERVED",
  "NOT_MEASURED",
  "INSUFFICIENT_SAMPLE",
  "UNAVAILABLE",
  "PARTIAL",
] as const;
export type MetricStatus = (typeof METRIC_STATUSES)[number];

/**
 * Statuses that may carry a value; every other status carries `value: null`. `PARTIAL` carries the
 * value computed over the measured part only, and must say how much was measured (coverage).
 */
export const VALUED_STATUSES: readonly MetricStatus[] = [
  "OBSERVED",
  "DERIVED",
  "INFERRED",
  "PARTIAL",
];

export interface EvidenceRef {
  matchId: string;
  round?: number;
  tick?: number;
}

/** Original §4 "campo de métrica recomendado". */
export interface MetricEnvelope {
  metric_key: string;
  value: number | null;
  unit: string;
  status: MetricStatus;
  provenance_method: string;
  /** Denominator and its unit (e.g. 63 rounds, 3 matches); null when there is none. */
  sample_size: { n: number; unit: string } | null;
  /** Eligible units actually measured / eligible units; null when not defined for the metric. */
  coverage: { measured: number; eligible: number } | null;
  /** Only when calibrated — nothing in the product is calibrated today, so always null. */
  confidence: null;
  evidence_refs: EvidenceRef[];
  schema_version: typeof METRIC_CONTRACT_VERSION;
}

export class MetricEnvelopeError extends Error {}

/** Builds an envelope and enforces the invariants the specification makes verifiable. */
export function envelope(e: Omit<MetricEnvelope, "schema_version" | "confidence">): MetricEnvelope {
  if (!(METRIC_STATUSES as readonly string[]).includes(e.status))
    throw new MetricEnvelopeError(`unknown_status:${e.status}`);
  const valued = VALUED_STATUSES.includes(e.status);
  // Null ≠ zero: a status without a value must not carry one, and a valued status needs one.
  if (!valued && e.value !== null)
    throw new MetricEnvelopeError(`value_without_measure:${e.metric_key}`);
  if (valued && (e.value === null || !Number.isFinite(e.value)))
    throw new MetricEnvelopeError(`measure_without_value:${e.metric_key}`);
  if (
    e.coverage &&
    (!Number.isInteger(e.coverage.measured) ||
      !Number.isInteger(e.coverage.eligible) ||
      e.coverage.measured < 0 ||
      e.coverage.measured > e.coverage.eligible)
  )
    throw new MetricEnvelopeError(`coverage_out_of_range:${e.metric_key}`);
  // v1.1 §4: incomplete known coverage is PARTIAL, never presented as a complete total…
  const incomplete = !!e.coverage && e.coverage.measured < e.coverage.eligible;
  if (valued && e.status !== "PARTIAL" && incomplete)
    throw new MetricEnvelopeError(`incomplete_coverage_must_be_partial:${e.metric_key}`);
  // …and PARTIAL needs that coverage: something measured, something not.
  if (e.status === "PARTIAL" && !(incomplete && e.coverage!.measured > 0))
    throw new MetricEnvelopeError(`partial_without_incomplete_coverage:${e.metric_key}`);
  // A percentage needs a positive denominator (original §4.1).
  if (valued && e.unit === "percent" && !(e.sample_size && e.sample_size.n > 0))
    throw new MetricEnvelopeError(`percent_without_denominator:${e.metric_key}`);
  return { ...e, confidence: null, schema_version: METRIC_CONTRACT_VERSION };
}

/**
 * Adapter: an `xray-v1` observation as an envelope. MEASURED counts are OBSERVED, measured ratios
 * and means are DERIVED; NOT_MEASURED stays NOT_MEASURED; EXCLUDED_BY_ADMISSION is UNAVAILABLE
 * (an admission limitation removed the source). Value, numerator and denominator are unchanged.
 */
export function fromObservation(o: XRayObservation): MetricEnvelope {
  const spec = CANONICAL_METRICS.find((m) => m.id === o.metric);
  if (!spec) throw new MetricEnvelopeError(`unknown_canonical_metric:${o.metric}`);
  const status: MetricStatus =
    o.status === "MEASURED"
      ? spec.aggregation === "sum"
        ? "OBSERVED"
        : "DERIVED"
      : o.status === "EXCLUDED_BY_ADMISSION"
        ? "UNAVAILABLE"
        : "NOT_MEASURED";
  return envelope({
    metric_key: `match.${o.metric}`,
    value: status === "OBSERVED" || status === "DERIVED" ? o.value : null,
    unit: spec.unit,
    status,
    provenance_method: `${spec.source} · ${spec.aggregation} · ${spec.formula}`,
    sample_size:
      o.denominator !== null
        ? { n: o.denominator, unit: spec.denominator }
        : o.matches > 0
          ? { n: o.matches, unit: "matches" }
          : null,
    coverage: null,
    evidence_refs: [],
  });
}

// ------------------------------------------------------------------ release matrix

/** Original §24 step 7 ("matriz de liberação"). */
export type ReleaseStatus =
  | "SUPPORTED"
  | "PARTIAL"
  | "NOT_MEASURED"
  | "INSUFFICIENT_SAMPLE"
  | "UNAVAILABLE"
  | "BLOCKED_PROVENANCE";

/** Why a metric is not (fully) released. */
export type ReleaseBlocker =
  | "L02_TICK_DOMAIN"
  | "L03_USERCMD"
  | "L04_MATCH_RESULT"
  | "POSITIONS_NOT_PERSISTED"
  /** Radar transform not yet validated against real positions for that map. */
  | "MAP_NOT_VALIDATED"
  /** Matches analysed before the R5.8.24/R5.8.25 parser carry no positions (no backfill). */
  | "LEGACY_MATCHES_WITHOUT_POSITIONS"
  | "SHOOTER_NOT_ATTRIBUTED"
  | "NO_BUY_CLASSIFIER"
  | "HEURISTIC_ATTRIBUTION"
  | "NO_LICENSED_DATASET"
  | "SAMPLE_VOLUME"
  | "NOT_IMPLEMENTED"
  /** Matches processed before parser R5.8.30 carry no shooter / throw / hitgroup / fire telemetry. */
  | "LEGACY_MATCHES_WITHOUT_TELEMETRY"
  /** Present only in some demo sources (e.g. HLTV demos carry no player_blind). */
  | "DEMO_SOURCE_DEPENDENT";

export interface ReleaseEntry {
  metric_key: string;
  /** 4.2 delivery that owns it (original §8), or "current" for what the product shows today. */
  delivery: "current" | `4.2.${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10}`;
  release: ReleaseStatus;
  blockers: ReleaseBlocker[];
  /** Where the evidence for the decision is (file, table, document section). */
  evidence: string;
}

const current = (m: CanonicalMetric): ReleaseEntry => ({
  metric_key: `match.${m.id}`,
  delivery: "current",
  // cs2.match-result.v1: decided results are reconstructed from the canonical rounds of matches
  // with a verified official end; L04 still blocks every match without one (PARTIAL).
  release: m.id === "winRate" ? "PARTIAL" : "SUPPORTED",
  blockers: m.id === "winRate" ? ["L04_MATCH_RESULT"] : [],
  evidence:
    m.id === "winRate"
      ? "docs/ADMISSION_CONTRACT_V3.md (L04); docs/match-result/MATCH_RESULT_SPEC.md"
      : `canonicalMetrics.ts → ${m.source}`,
});

export const RELEASE_MATRIX: readonly ReleaseEntry[] = [
  ...CANONICAL_METRICS.map(current),
  {
    metric_key: "dna.dna-weighted-v2",
    delivery: "current",
    release: "SUPPORTED",
    blockers: [],
    evidence: "src/lib/playerDna.ts; methodology §3",
  },
  {
    metric_key: "dna.economy",
    delivery: "current",
    release: "NOT_MEASURED",
    blockers: ["NO_BUY_CLASSIFIER"],
    evidence: "features.catalog.ts economy.* not derivable; round_players.buy_context empty",
  },
  {
    metric_key: "score.pro-score-v1",
    delivery: "current",
    release: "SUPPORTED",
    blockers: [],
    evidence: "src/lib/proScore.ts; docs/reference/PRO_SCORE.md",
  },
  {
    metric_key: "round_context.side_rounds_won",
    delivery: "current",
    release: "SUPPORTED",
    blockers: [],
    evidence:
      "src/lib/roundContext.ts; docs/reference/ROUND_CONTEXT.md (validated against eliminations)",
  },
  {
    metric_key: "round_context.side_kills_damage",
    delivery: "current",
    release: "SUPPORTED",
    blockers: [],
    evidence: "src/lib/roundContext.ts (CT+T = match totals)",
  },
  {
    metric_key: "match.result_and_score",
    delivery: "current",
    release: "PARTIAL",
    blockers: ["L04_MATCH_RESULT"],
    evidence:
      "src/lib/matchResult/matchResult.ts (cs2.match-result.v1, ROUND_DERIVED); docs/ADMISSION_CONTRACT_V3.md (L04)",
  },
  // Original §4 table — proposed 4.2 metrics.
  {
    metric_key: "spatial.death_heatmap",
    delivery: "4.2.2",
    release: "PARTIAL",
    blockers: ["MAP_NOT_VALIDATED", "LEGACY_MATCHES_WITHOUT_POSITIONS"],
    evidence:
      "spatial-heatmap-v1 (/maps); victim position at the death tick in round_events.data since R5.8.24/R5.8.25; " +
      "proven in production 2026-11-13 (job aa968c9e: 142/142 kills with both positions, equal to the local parse); " +
      "only de_dust2 VALIDATED (docs/reference/SPATIAL_HEATMAP.md); older matches keep no positions",
  },
  {
    metric_key: "spatial.kill_heatmap",
    delivery: "4.2.2",
    release: "PARTIAL",
    blockers: ["MAP_NOT_VALIDATED", "LEGACY_MATCHES_WITHOUT_POSITIONS"],
    evidence:
      "spatial-heatmap-v1 (/maps); attacker position at the death tick; same production proof and limits as spatial.death_heatmap",
  },
  {
    metric_key: "spatial.density",
    delivery: "4.2.2",
    release: "NOT_MEASURED",
    blockers: ["POSITIONS_NOT_PERSISTED", "L02_TICK_DOMAIN"],
    evidence:
      "ADMISSION_CONTRACT_V3 L02: no positioning/exposure metrics; only death-tick positions are persisted, never continuous ones",
  },
  {
    metric_key: "combat.duels_by_weapon_distance",
    delivery: "4.2.5",
    release: "SUPPORTED",
    blockers: [],
    evidence:
      "cs2.duels.v1 (src/lib/combat/duels.ts, /duels): duel win rate overall, by weapon class and by kill distance band (meters); real demo FURIA×Vitality: duels won 20 = kills, lost 12 = deaths",
  },
  {
    metric_key: "combat.opening_duels",
    delivery: "4.2.5",
    release: "SUPPORTED",
    blockers: [],
    evidence: "cs2.duels.v1: duel closed by the round's first kill between opponents",
  },
  {
    metric_key: "aim.first_bullet",
    delivery: "4.2.5",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.duels.v1: burst's first bullet hit, shot↔hit by shooter + tick (100% in the corpus); weapon_fire shooter only from R5.8.30 (PR #310)",
  },
  {
    metric_key: "aim.shot_accuracy",
    delivery: "4.2.5",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence: "cs2.duels.v1 shot_hit_rate and head_hit_share (player_hurt hitgroup); R5.8.30+ only",
  },
  {
    metric_key: "aim.spray",
    delivery: "4.2.5",
    release: "NOT_MEASURED",
    blockers: ["L03_USERCMD"],
    evidence:
      "recoil control needs aim punch per bullet (not persisted); /duels shows hit rate by bullet position only, labelled as not a recoil score",
  },
  {
    metric_key: "aim.crosshair_placement",
    delivery: "4.2.5",
    release: "NOT_MEASURED",
    blockers: ["L03_USERCMD", "POSITIONS_NOT_PERSISTED"],
    evidence: "L03; original §11.5 forbids inferring angle from position",
  },
  {
    metric_key: "movement.counter_strafe",
    delivery: "4.2.5",
    release: "NOT_MEASURED",
    blockers: ["L03_USERCMD", "L02_TICK_DOMAIN"],
    evidence: "L02, L03",
  },
  {
    metric_key: "utility.flash_affected",
    delivery: "4.2.6",
    release: "PARTIAL",
    blockers: ["DEMO_SOURCE_DEPENDENT"],
    evidence:
      "cs2.utility.v1 (src/lib/utility/utility.ts, /utility): player_blind tied to the flash detonation by thrower + tick (100% in 3 real demos); HLTV demos carry no player_blind → NOT_OBSERVED",
  },
  {
    metric_key: "utility.throws_and_timing",
    delivery: "4.2.6",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.utility.v1: detonations by thrower and round phase for every match; throws (weapon_fire) and fire starts (inferno_startburn) from R5.8.30; throws = detonations per type in 3 real demos",
  },
  {
    metric_key: "utility.he_fire_damage",
    delivery: "4.2.6",
    release: "SUPPORTED",
    blockers: [],
    evidence:
      "cs2.utility.v1: player_hurt with hegrenade/inferno/molotov/incgrenade split by victim side",
  },
  {
    metric_key: "utility.flash_assist",
    delivery: "4.2.6",
    release: "PARTIAL",
    blockers: ["HEURISTIC_ATTRIBUTION"],
    evidence: "metrics.ts: game flag, else temporal attribution (FLASH_ASSIST_WINDOW_SECONDS = 3)",
  },
  {
    metric_key: "economy.equipment_value",
    delivery: "4.2.7",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.economy.v1 (src/lib/rounds/economy.ts, /rounds): round_players.money_start + equipment_value (equipment held before buying); hidden on pistol rounds (warmup gear); spend per player only from parser R5.8.31",
  },
  {
    metric_key: "economy.buy_classification",
    delivery: "4.2.7",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.economy.v1: team equipment + spend bands from Xenopoulos et al. 2021 (arXiv 2109.12990, Table 1); pistol = economy reset; cash_spent_this_round at round end (= value at buytime_ended in 679/679 player-rounds); matches before R5.8.31 → UNKNOWN, never eco",
  },
  {
    metric_key: "impact.opening",
    delivery: "4.2.7",
    release: "SUPPORTED",
    blockers: [],
    evidence:
      "cs2.rounds.v1 (src/lib/rounds/roundImpact.ts): first death of the round by unique earliest tick; same-tick ties AMBIGUOUS; world/self first deaths kept without an opening kill",
  },
  {
    metric_key: "impact.trade",
    delivery: "4.2.7",
    release: "SUPPORTED",
    blockers: [],
    evidence:
      "TRADE_WINDOW_SECONDS = 5 (src/config/pipeline.ts), reused by cs2.rounds.v1 for trade kills and deaths traded",
  },
  {
    metric_key: "impact.numerical_advantage",
    delivery: "4.2.7",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.rounds.v1: alive counts from round_players.side and kills, same-tick deaths applied together; rounds with a disconnect (player_disconnect, R5.8.31+) or a victim outside the roster are NOT_MEASURED; older matches cannot detect disconnects",
  },
  {
    metric_key: "impact.clutch",
    delivery: "4.2.7",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.rounds.v1: last alive vs N ≥ 1 opponents, won = round won and survived; split 1v1/1v2/…; same disconnect limit as impact.numerical_advantage",
  },
  {
    metric_key: "impact.retake_post_plant",
    delivery: "4.2.7",
    release: "SUPPORTED",
    blockers: [],
    evidence:
      "cs2.rounds.v1: bomb_plant event with planter, alive counts at the plant tick, bomb_defuse/bomb_explode; team rates only",
  },
  {
    metric_key: "impact.objective",
    delivery: "4.2.7",
    release: "SUPPORTED",
    blockers: [],
    evidence: "cs2.rounds.v1: bomb_plant / bomb_defuse authorship (actor of the event)",
  },
  {
    metric_key: "impact.survival",
    delivery: "4.2.7",
    release: "PARTIAL",
    blockers: ["LEGACY_MATCHES_WITHOUT_TELEMETRY"],
    evidence:
      "cs2.rounds.v1: denominator = valid rounds with the player's side known and no disconnect of the player; disconnect only observable from R5.8.31",
  },
  {
    metric_key: "evolution.trend",
    delivery: "4.2.8",
    release: "PARTIAL",
    blockers: ["SAMPLE_VOLUME"],
    evidence:
      "cs2.evolution.v1 (src/lib/evolution/evolution.ts, /evolution): windows 5/10/20/50 with the real N, rates pooled Σnum/Σden, comparison recent vs previous window only with ≥ 3 matches per side and one method; production holds ≤ 5 matches per player (2026-11-17), so most windows are PARTIAL",
  },
  {
    metric_key: "evolution.consistency",
    delivery: "4.2.8",
    release: "PARTIAL",
    blockers: ["SAMPLE_VOLUME"],
    evidence:
      "cs2.evolution.v1: median, IQR, SD and CV per match, descriptive only, ≥ 5 matches; no consistent/inconsistent label (no validated threshold)",
  },
  {
    metric_key: "evolution.by_side",
    delivery: "4.2.8",
    release: "PARTIAL",
    blockers: ["NOT_IMPLEMENTED"],
    evidence:
      "only the rating is stored per side (match_metrics.ct_rating / t_rating); other metrics have no per-match side split",
  },
  {
    metric_key: "evolution.by_weapon",
    delivery: "4.2.8",
    release: "NOT_MEASURED",
    blockers: ["NOT_IMPLEMENTED"],
    evidence:
      "match_metrics carries no weapon split; per-match weapon duels live in cs2.duels.v1 (/duels)",
  },
  {
    metric_key: "pro.benchmark",
    delivery: "4.2.10",
    release: "UNAVAILABLE",
    blockers: ["NO_LICENSED_DATASET"],
    evidence: "original §11.7",
  },
];

export function releaseEntry(key: string): ReleaseEntry | undefined {
  return RELEASE_MATRIX.find((e) => e.metric_key === key);
}
