/**
 * FACEIT MATCH INTELLIGENCE — multi-source consolidation (pure, tested).
 *
 * One canonical match can be observed by FACEIT (API: competitive context + the player's
 * scoreboard line) and by a demo processed by the Railway parser (rounds, events, utility…).
 * The existing canonical engine already keeps ONE match with one `match_sources` row per
 * observation and lets the stronger source write the canonical columns. This module adds the
 * FIELD-LEVEL view on top of it:
 *
 *  - every field has an explicit precedence (demo for measured in-game facts, FACEIT for
 *    competitive context), decided field by field — never "the whole match from one source";
 *  - each source value carries a measurement state: MEASURED (a real value, 0 included),
 *    NOT_MEASURED (the source has no value — never turned into 0), INVALID (rejected by a
 *    consistency check), PENDING (the source is still being processed);
 *  - a demo value only wins when the demo is VALIDATED for this match and the field was measured;
 *  - values are never summed across sources, and the losing value is kept for audit.
 *
 * The FACEIT values come from the snapshot stored with the FACEIT observation
 * (`match_sources.metadata.player_metrics`), so a demo writing the match's metrics never erases
 * what FACEIT said.
 */

export type MeasurementState = "MEASURED" | "NOT_MEASURED" | "INVALID" | "PENDING";
export type SourceName = "faceit" | "demo";
export type Precedence = "demo" | "faceit";

export interface FieldSpec {
  key: string;
  /** Who wins when both measured it (and the demo is validated). */
  precedence: Precedence;
  /** The FACEIT Data API can report this field for the player (what our mapper reads). */
  faceit: boolean;
  /** The parser pipeline measures this field from a demo. */
  demo: boolean;
  /** Plausibility bounds; a value outside is INVALID, never silently clamped. */
  min?: number;
  max?: number;
  integer?: boolean;
}

/**
 * Catalog AUDITED against the code (not the API docs): FACEIT side = `mapFaceitMatchStatsToMetrics`
 * (kills, deaths, assists, ADR, HS%, KAST, multi-kills, rounds); demo side = `match_metrics`
 * columns written by the demo projection plus the round/event tables. FACEIT "rating" is not the
 * CS2 INSIGHTS rating (different formula) and is therefore NOT consolidated.
 */
export const FIELD_CATALOG: readonly FieldSpec[] = [
  { key: "kills", precedence: "demo", faceit: true, demo: true, min: 0, max: 200, integer: true },
  { key: "deaths", precedence: "demo", faceit: true, demo: true, min: 0, max: 200, integer: true },
  { key: "assists", precedence: "demo", faceit: true, demo: true, min: 0, max: 200, integer: true },
  { key: "adr", precedence: "demo", faceit: true, demo: true, min: 0, max: 1000 },
  { key: "kast", precedence: "demo", faceit: true, demo: true, min: 0, max: 100 },
  { key: "hs_percent", precedence: "demo", faceit: true, demo: true, min: 0, max: 100 },
  {
    key: "multi_kills",
    precedence: "demo",
    faceit: true,
    demo: true,
    min: 0,
    max: 100,
    integer: true,
  },
  {
    key: "rounds_played",
    precedence: "demo",
    faceit: true,
    demo: true,
    min: 0,
    max: 200,
    integer: true,
  },
  // Demo-only measurements (the reason a demo is worth sending).
  { key: "first_kills", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  { key: "first_deaths", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  { key: "trade_kills", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  { key: "clutch_wins", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  { key: "flash_assists", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  { key: "utility_damage", precedence: "demo", faceit: false, demo: true, min: 0 },
  { key: "grenade_damage", precedence: "demo", faceit: false, demo: true, min: 0 },
  { key: "damage_taken", precedence: "demo", faceit: false, demo: true, min: 0 },
  { key: "round_timeline", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  { key: "round_events", precedence: "demo", faceit: false, demo: true, min: 0, integer: true },
  // Competitive context: FACEIT is the authority.
  { key: "faceit_match_id", precedence: "faceit", faceit: true, demo: false },
  { key: "competition", precedence: "faceit", faceit: true, demo: false },
  { key: "region", precedence: "faceit", faceit: true, demo: false },
] as const;

export type FieldValue = number | string | null | undefined;

export interface SourceSide {
  /** Values as the source reported them (null/undefined = the source has no value). */
  values: Record<string, FieldValue>;
  /** The source is still being processed (e.g. demo job queued/processing). */
  pending?: boolean;
  /** Fields the source explicitly flagged as failed extraction. */
  failed?: readonly string[];
}

export interface DemoValidation {
  /** The demo was associated to THIS match by a positive identity decision. */
  validated: boolean;
  parserVersion?: string | null;
}

export interface ConsolidatedField {
  key: string;
  faceit: { value: FieldValue; state: MeasurementState };
  demo: { value: FieldValue; state: MeasurementState };
  final: FieldValue;
  winner: SourceName | null;
  reason:
    | "demo_validated_measured"
    | "faceit_authority"
    | "demo_not_validated"
    | "demo_not_measured"
    | "demo_invalid"
    | "demo_pending"
    | "only_demo"
    | "only_faceit"
    | "not_measured";
  /** Both sources measured it and they disagree (both values are kept). */
  divergent: boolean;
  /** Final state of the consolidated value. */
  state: MeasurementState;
}

export function measure(
  spec: FieldSpec,
  side: SourceSide | null,
  source: SourceName,
): {
  value: FieldValue;
  state: MeasurementState;
} {
  const provides = source === "faceit" ? spec.faceit : spec.demo;
  if (!side || !provides) return { value: null, state: "NOT_MEASURED" };
  const value = side.values[spec.key];
  if (side.failed?.includes(spec.key)) return { value: value ?? null, state: "INVALID" };
  if (value === null || value === undefined || value === "") {
    return { value: null, state: side.pending ? "PENDING" : "NOT_MEASURED" };
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return { value, state: "INVALID" };
    if (spec.min !== undefined && value < spec.min) return { value, state: "INVALID" };
    if (spec.max !== undefined && value > spec.max) return { value, state: "INVALID" };
    if (spec.integer && !Number.isInteger(value)) return { value, state: "INVALID" };
  }
  return { value, state: "MEASURED" };
}

function differs(a: FieldValue, b: FieldValue): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) > 1e-9;
  return a !== b;
}

export function consolidateField(
  spec: FieldSpec,
  faceitSide: SourceSide | null,
  demoSide: SourceSide | null,
  validation: DemoValidation,
): ConsolidatedField {
  const faceit = measure(spec, faceitSide, "faceit");
  const demo = measure(spec, demoSide, "demo");
  const fMeasured = faceit.state === "MEASURED";
  const dMeasured = demo.state === "MEASURED";
  const divergent = fMeasured && dMeasured && differs(faceit.value, demo.value);
  const base = { key: spec.key, faceit, demo, divergent };

  if (spec.precedence === "faceit") {
    if (fMeasured)
      return {
        ...base,
        final: faceit.value,
        winner: "faceit",
        reason: "faceit_authority",
        state: "MEASURED",
      };
    if (dMeasured && validation.validated)
      return { ...base, final: demo.value, winner: "demo", reason: "only_demo", state: "MEASURED" };
    return { ...base, final: null, winner: null, reason: "not_measured", state: faceit.state };
  }

  // Demo precedence: the demo wins only when it is validated for this match AND measured.
  if (dMeasured && validation.validated) {
    return {
      ...base,
      final: demo.value,
      winner: "demo",
      reason: fMeasured ? "demo_validated_measured" : "only_demo",
      state: "MEASURED",
    };
  }
  if (fMeasured) {
    const reason: ConsolidatedField["reason"] = !demoSide
      ? "only_faceit"
      : dMeasured
        ? "demo_not_validated"
        : demo.state === "INVALID"
          ? "demo_invalid"
          : demo.state === "PENDING"
            ? "demo_pending"
            : spec.demo
              ? "demo_not_measured"
              : "only_faceit";
    return { ...base, final: faceit.value, winner: "faceit", reason, state: "MEASURED" };
  }
  const state: MeasurementState =
    demo.state === "PENDING" ? "PENDING" : demo.state === "INVALID" ? "INVALID" : "NOT_MEASURED";
  return { ...base, final: null, winner: null, reason: "not_measured", state };
}

export function consolidateMatch(
  faceitSide: SourceSide | null,
  demoSide: SourceSide | null,
  validation: DemoValidation,
  catalog: readonly FieldSpec[] = FIELD_CATALOG,
): ConsolidatedField[] {
  return catalog.map((spec) => consolidateField(spec, faceitSide, demoSide, validation));
}

/* ---------------------------------------------------------------- coverage */

export type CoverageCase =
  /** A — FACEIT-only and the demo would add measured fields: invite. */
  | "incomplete"
  /** B — every demo-capable field is already measured: no invite. */
  | "complete"
  /** C — a validated demo is already part of the match: no invite, show its state. */
  | "demo_processed"
  /** D — a demo for this match is in the pipeline: show progress. */
  | "demo_processing"
  /** E — the last demo sent for this match was refused or failed: explain, allow retry. */
  | "demo_failed"
  /** F — nothing a demo could add here (or the match cannot be matched to a demo): no invite. */
  | "no_gain";

export interface CoverageInput {
  /** Fields currently measured for the player on this match (any source). */
  measured: Record<string, FieldValue>;
  hasDemoSource: boolean;
  request: null | {
    status: "requested" | "submitted" | "attached" | "rejected" | "duplicate" | "failed";
  };
  /** A demo can only be matched to a single map with a known map name. */
  mapKnown: boolean;
  /** The match is finished (an unfinished match has no complete demo). */
  finished: boolean;
}

export interface CoverageResult {
  case: CoverageCase;
  invite: boolean;
  /** Fields the demo would add (measured by the parser, not measured now). */
  gains: string[];
}

export function evaluateDemoCoverage(
  input: CoverageInput,
  catalog: readonly FieldSpec[] = FIELD_CATALOG,
): CoverageResult {
  const gains = catalog
    .filter((spec) => spec.demo)
    .filter((spec) => {
      const v = input.measured[spec.key];
      return v === null || v === undefined || v === ""; // zero is a measurement, not a gap
    })
    .map((spec) => spec.key);
  if (input.hasDemoSource) return { case: "demo_processed", invite: false, gains: [] };
  const status = input.request?.status ?? null;
  if (status === "requested" || status === "submitted")
    return { case: "demo_processing", invite: false, gains };
  if (!input.mapKnown || !input.finished) return { case: "no_gain", invite: false, gains: [] };
  if (gains.length === 0) return { case: "complete", invite: false, gains };
  if (status === "rejected" || status === "failed" || status === "duplicate")
    return { case: "demo_failed", invite: true, gains };
  return { case: "incomplete", invite: true, gains };
}
