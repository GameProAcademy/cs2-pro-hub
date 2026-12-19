/**
 * Canonical CS2 INSIGHTS pipeline schema.
 *
 * The database and the rest of the application depend ONLY on these shapes,
 * never on the internal structure of the parser library. The parser adapter
 * produces `RawParserOutput`; the normalizer converts it into the canonical
 * types below.
 */

export type Side = "CT" | "T";
import type { WinnerEvidence } from "@/lib/rounds/winnerEvidence";

export type CanonicalEventType =
  | "kill"
  | "death"
  | "assist"
  | "damage"
  | "flash"
  | "smoke"
  | "molotov"
  | "incendiary"
  | "he"
  | "bomb_plant"
  | "bomb_defuse"
  | "bomb_explode"
  | "weapon_fire"
  | "weapon_purchase"
  | "round_start"
  | "round_end";

export type BuyContext = "full_buy" | "force_buy" | "half_buy" | "eco" | "save" | "unknown";

/* ------------------------------------------------------------------ *
 * Raw parser contract (what the external parser worker must return)  *
 * ------------------------------------------------------------------ */

export interface RawParserPosition {
  x?: number | undefined;
  y?: number | undefined;
  z?: number | undefined;
}

export interface RawParserPlayer {
  /** Stable source-local participant identity. Optional for contract-v1 compatibility. */
  participant_key?: string | undefined;
  /** External Steam evidence. A participant may validly have no Steam ID. */
  steam_id?: string | undefined;
  name?: string | undefined;
  team?: string | undefined;
  side?: string | undefined;
}

export interface RawParserRound {
  number: number;
  winner_team?: string | undefined;
  winner_side?: string | undefined;
  /** R-07 round-winner-evidence-v1 (parser adapter `round_winner_evidence`). */
  winner_method?: string | undefined;
  winner_status?: string | undefined;
  winner_sources?: { round_end_event?: string | null; game_state?: string | null } | undefined;
  start_tick?: number | undefined;
  end_tick?: number | undefined;
  /** D36: tick of the round's own round_freeze_end (the round becomes live). */
  freeze_end_tick?: number | undefined;
  /** D36: the same instant on the event clock (same precedence as event `time_seconds`). */
  freeze_end_time_seconds?: number | undefined;
  duration_seconds?: number | undefined;
  bomb_planted?: boolean | undefined;
  bomb_defused?: boolean | undefined;
  bomb_exploded?: boolean | undefined;
  /** steam_id -> value */
  money_start?: Record<string, number> | undefined;
  money_end?: Record<string, number> | undefined;
  equipment_value?: Record<string, number> | undefined;
  sides?: Record<string, string> | undefined;
}

export interface RawParserEvent {
  type: string;
  round: number;
  tick?: number | undefined;
  time_seconds?: number | undefined;
  attacker?: string | undefined;
  victim?: string | undefined;
  assister?: string | undefined;
  weapon?: string | undefined;
  headshot?: boolean | undefined;
  wallbang?: boolean | undefined;
  penetration?: number | undefined;
  noscope?: boolean | undefined;
  blind?: boolean | undefined;
  /** D35: the game's flash-assist flag on player_death (the assister flashed the victim). */
  assisted_flash?: boolean | undefined;
  distance?: number | undefined;
  damage?: number | undefined;
  armor_damage?: number | undefined;
  flash_duration?: number | undefined;
  players_flashed?: number | undefined;
  grenade_type?: string | undefined;
  cost?: number | undefined;
  position?: RawParserPosition | undefined;
  victim_position?: RawParserPosition | undefined;
  /** PM3 (R5.8.30): hit group of a player_hurt / killing hit (demoparser2 names: head, chest, …). */
  hitgroup?: string | undefined;
  /** PM3 (R5.8.30): victim health right after a player_hurt. */
  health_after?: number | undefined;
  /** PM3 (R5.8.30): player_death through smoke / killer airborne. */
  thru_smoke?: boolean | undefined;
  attacker_in_air?: boolean | undefined;
  /** PM3 (R5.8.30): weapon_fire with a silenced weapon. */
  silenced?: boolean | undefined;
  /** PM3 (R5.8.30): where a grenade detonated / a fire started (all three axes or absent). */
  detonation_position?: RawParserPosition | undefined;
  /** PM4 (R5.8.31), round_end only: cash_spent_this_round per player at the round end tick. */
  money_spent?: Record<string, number> | undefined;
  /** PM4 (R5.8.31), round_end only: humans who disconnected inside the round, `{steamId: tick}`. */
  disconnected?: Record<string, number> | undefined;
}

export interface HotSemanticObservationBase {
  player?: string | undefined;
  tick?: number | undefined;
  round?: number | undefined;
  time_seconds?: number | undefined;
  side?: Side | undefined;
}

export interface HotAimObservation extends HotSemanticObservationBase {
  pitch?: number | undefined;
  yaw?: number | undefined;
  shots_fired?: number | undefined;
  health?: number | undefined;
  armor_value?: number | undefined;
  is_scoped?: boolean | undefined;
  active_weapon?: unknown;
  active_weapon_name?: unknown;
  aim_punch_angle?: unknown;
  aim_punch_angle_vel?: unknown;
}

export interface HotPositionSnapshot extends HotSemanticObservationBase {
  x?: number | undefined;
  y?: number | undefined;
  z?: number | undefined;
  velocity?: number | undefined;
  velocity_x?: number | undefined;
  velocity_y?: number | undefined;
  velocity_z?: number | undefined;
  last_place_name?: string | undefined;
  move_state?: string | undefined;
  is_alive?: boolean | undefined;
  is_airborne?: boolean | undefined;
  is_strafing?: boolean | undefined;
  is_walking?: boolean | undefined;
  ducked?: boolean | undefined;
  ducking?: boolean | undefined;
}

export interface HotEconomySnapshot extends HotSemanticObservationBase {
  balance?: number | undefined;
  start_balance?: number | undefined;
  total_cash_spent?: number | undefined;
  cash_spent_this_round?: number | undefined;
  round_start_equip_value?: number | undefined;
  current_equip_value?: number | undefined;
  weapon_purchases_this_round?: unknown;
  weapon_purchases_this_match?: unknown;
}

export interface HotSemanticDataV1 {
  schema_version: 1;
  aim_observations: HotAimObservation[];
  position_snapshots: HotPositionSnapshot[];
  economy_snapshots: HotEconomySnapshot[];
  quality: Pick<
    Record<"aim_observations" | "position_snapshots" | "economy_snapshots", HotSectionQuality>,
    "aim_observations" | "position_snapshots" | "economy_snapshots"
  >;
}

export interface RawParserOutput {
  parser: {
    name: string;
    version: string;
    /** Backward-compatible semantic parser lock. */
    revision?: string | undefined;
    semantic_revision?: string | undefined;
    /** Exact source/build identity; optional during coordinated rollout. */
    build_revision?: string | null | undefined;
  };
  contract_version: number;
  header: {
    map?: string | undefined;
    game_version?: string | undefined;
    tickrate?: number | undefined;
    duration_seconds?: number | undefined;
    match_date?: string | undefined;
    score?: { team_a?: number | undefined; team_b?: number | undefined } | undefined;
    teams?: { team_a?: string | undefined; team_b?: string | undefined } | undefined;
  };
  players: RawParserPlayer[];
  rounds: RawParserRound[];
  events: RawParserEvent[];
  warnings?: string[] | undefined;
  /** Bounded semantic evidence from HOT. It remains separate from canonical events. */
  hot_semantic_data?: HotSemanticDataV1 | undefined;
  /** Parser-native evidence, validated and persisted before normalization. */
  raw_evidence?: import("@/lib/pipeline/rawEvidence").RawDemoEvidence | undefined;
  /** PM6 C: identity-free official-end evidence for cs2.match-integrity.v1. */
  match_end_evidence?: MatchEndEvidenceWireV1 | null | undefined;
  /** PM2 4.2.4: sampled positions per round (cs2.round-trajectory.v1); absent on older workers. */
  round_trajectories?: import("@/lib/replay/trajectory").RoundTrajectoriesWireV1 | null | undefined;
}

/** PM6 C: worker `match_end_evidence` (services/cs2-demo-parser/adapter.py). */
export interface MatchEndEvidenceWireV1 {
  schema_version: number;
  game_phase_available: boolean;
  rounds: {
    number: number | null;
    end_tick: number | null;
    reason: string | null;
    game_phase: number | null;
  }[];
  /** null = advertised but unreadable; [] = not advertised by the demo. */
  win_panel_ticks: number[] | null;
  voided_rounds: number;
}

export const HOT_DEMO_PAYLOAD_VERSION = 1;
export const DURABLE_HOT_TARGET_BYTES = 4 * 1024 * 1024;
export const DURABLE_HOT_HARD_MAX_BYTES = 8 * 1024 * 1024;
export const RAW_CHUNK_TARGET_BYTES = 4 * 1024 * 1024;
export const RAW_CHUNK_HARD_MAX_BYTES = 8 * 1024 * 1024;
export const HOT_DEMO_LIMITS = {
  players: 64,
  rounds: 256,
  combatEvents: 50_000,
  utilityEvents: 20_000,
  objectiveEvents: 4_096,
  aimObservations: 4_096,
  positionSnapshots: 4_096,
  economySnapshots: 4_096,
  warnings: 128,
} as const;

export interface HotSectionQuality {
  status: "complete" | "limited" | "unavailable" | "not_implemented";
  observed_rows: number;
  included_rows: number;
  limit: number;
  overflow_rows: number;
}

export interface HotDemoPayloadV1 {
  schema_version: 1;
  /** PM6 C: official-end evidence (absent on workers before R5.8.27). */
  match_end_evidence?: MatchEndEvidenceWireV1 | null | undefined;
  /** PM2 4.2.4: cs2.round-trajectory.v1 (absent on workers before the PM2 release). */
  round_trajectories?: unknown;
  parser: RawParserOutput["parser"];
  contract_version: number;
  demo: { sha256: string; upload_id: string };
  header: RawParserOutput["header"];
  players: RawParserPlayer[];
  rounds: RawParserRound[];
  combat_events: RawParserEvent[];
  utility_events: RawParserEvent[];
  objective_events: RawParserEvent[];
  aim_observations: HotAimObservation[];
  position_snapshots: HotPositionSnapshot[];
  economy_snapshots: HotEconomySnapshot[];
  quality: {
    partial: boolean;
    limited_sections: string[];
    sections: Record<string, HotSectionQuality>;
    unclassified_event_rows: number;
  };
  provenance: { source: "demo"; raw_artifact_required: true };
  warnings: string[];
}

export interface RawArtifactReferenceV1 {
  schema_version: 1;
  artifact_id: string;
  bucket: "cs2-raw-evidence";
  manifest_storage_path: string;
  root_digest: string;
  status: "ready";
  raw_status: "ready";
  audit_status: "approved" | "limited" | "blocked";
  job_id: string;
  upload_id: string;
  user_id: string;
  attempt_number: number;
  demo_sha256: string;
  parser: RawParserOutput["parser"];
  contract_version: number;
  total_chunks: number;
  total_rows: number;
  total_bytes: number;
}

export interface DurableDemoCompletionV1 {
  hot: HotDemoPayloadV1;
  raw: RawArtifactReferenceV1;
}

/* ------------------------------------------------------------------ *
 * Canonical schema                                                    *
 * ------------------------------------------------------------------ */

export interface CanonicalPlayer {
  /** Stable source-local key for this participant. */
  participantKey?: string;
  /** Optional external Steam evidence. It is never the participant key by definition. */
  steamId: string | null;
  name: string | null;
  team: string | null;
  side: Side | null;
}

export interface CanonicalRound {
  roundNumber: number;
  winnerTeam: string | null;
  /** Only when the winner evidence is confirmed (or, without evidence, as the parser recorded). */
  winnerSide: Side | null;
  /** R-07: how the winner was determined; null when the parser did not report it. */
  winnerEvidence?: WinnerEvidence | null;
  startTick: number | null;
  endTick: number | null;
  /**
   * D36: tick at which the round became live (end of freeze time). In-memory analytical
   * reference only (not part of the canonical persisted round); absent => unknown.
   */
  freezeEndTick?: number | null;
  /** D36: the same instant on the event clock (comparable with event `timeSeconds`). */
  freezeEndTimeSeconds?: number | null;
  durationSeconds: number | null;
  /**
   * FASE 2.7 — NULL ≠ FALSE. `null` means the parser did not report the fact;
   * `false` means it reported that it did NOT happen. The absence of evidence is
   * never turned into negative evidence.
   */
  bombPlanted: boolean | null;
  bombDefused: boolean | null;
  bombExploded: boolean | null;
  moneyStart: Record<string, number>;
  moneyEnd: Record<string, number>;
  equipmentValue: Record<string, number>;
  sides: Record<string, Side>;
}

export interface CanonicalEvent {
  roundNumber: number;
  type: CanonicalEventType;
  tick: number | null;
  timeSeconds: number | null;
  actorSteamId: string | null;
  victimSteamId: string | null;
  assisterSteamId: string | null;
  weapon: string | null;
  headshot: boolean | null;
  distance: number | null;
  damage: number | null;
  data: Record<string, unknown>;
  /**
   * D35: game-attributed flash assist on a kill (the assister flashed the victim).
   * In-memory analytical field (not persisted); null/absent = not reported.
   */
  assistedFlash?: boolean | null;
}

/** Quality of the extraction. Never claim a partial parse is complete. */
export interface ExtractionQuality {
  extractionConfidence: number;
  partialParse: boolean;
  roundsDetected: number;
  roundsValid: number;
  playersDetected: number;
  eventsDetected: number;
  flags: QualityFlag[];
}

export type QualityFlag =
  | "missing_players"
  | "missing_rounds"
  | "missing_positions"
  | "missing_economy"
  | "missing_utility"
  | "partial_parse"
  | "unsupported_event"
  | "low_sample";

export interface CanonicalMatch {
  map: string | null;
  matchDate: string | null;
  gameVersion: string | null;
  durationSeconds: number | null;
  tickrate: number | null;
  teamA: string | null;
  teamB: string | null;
  scoreA: number | null;
  scoreB: number | null;
  players: CanonicalPlayer[];
  rounds: CanonicalRound[];
  events: CanonicalEvent[];
  /** Optional source-reported total; when present it must equal `rounds.length`. */
  roundCount?: number | null;
  quality: ExtractionQuality;
  parser: { name: string; version: string; revision: string | null };
  schemaVersion: number;
  /** Bounded source evidence retained for canonical-source persistence and future derivation. */
  hotSemanticData?: HotSemanticDataV1 | undefined;
}

/* ------------------------------------------------------------------ *
 * Derived metrics + features                                          *
 * ------------------------------------------------------------------ */

/**
 * FASE 2.7 — classes of evidence the observation actually carries. Metrics that
 * depend on a missing class are emitted as NULL, never as 0.
 */
export interface MetricsAvailability {
  killEvents: boolean;
  damageEvents: boolean;
  utilityEvents: boolean;
  /**
   * D35: at least one utility event names its thrower. Per-player utility usage
   * (grenades thrown, enemies flashed, flash assists) is only measurable with it;
   * utility events without a thrower make those counters NULL, never 0.
   */
  utilityAttribution: boolean;
  /** D35: per-victim blind events (who flashed whom). Needed for enemies flashed. */
  blindEvents: boolean;
  /** D35: every kill carries the game's flash-assist flag (assister flashed the victim). */
  flashAssistFlag: boolean;
  roundEndEvidence: boolean;
  economy: boolean;
  /** Every kill event has a trustworthy instant (time_seconds or tick+tickrate). */
  timing: boolean;
  /**
   * The extraction covers the whole match. FALSE on a partial parse, which makes
   * whole-match rates (rating, KAST) unknown instead of understated.
   */
  completeCoverage: boolean;
}

export interface CanonicalMetrics {
  /** Participant key used for every player-scoped calculation. */
  participantKey: string;
  /** External Steam evidence for compatibility; null for a participant without Steam. */
  steamId: string | null;
  /** Which evidence classes backed this computation. */
  availability: MetricsAvailability;
  roundsPlayed: number;
  /**
   * FASE 2.7.1F — denominator for survival-style rates. It is NOT `roundsPlayed`.
   *
   * It counts the rounds where (1) the player provably participated, (2) the
   * round carries round-end evidence and (3) `playerSurvivedRound()` reaches a
   * DECISION: `true` = survival proven, `false` = death proven. A round whose
   * result is `null` (not determinable) is excluded from the denominator — the
   * absence of a death event is never read as a survival. A round having ENDED
   * does not by itself make that player's survival determinable.
   *
   * NULL (never 0) when the extraction does not cover the whole match or no
   * participated round is determinable: NULL = unknown, 0 = observed zero.
   */
  survivalRounds: number | null;
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  hsPercent: number | null;
  damageGiven: number | null;
  damageTaken: number | null;
  adr: number | null;
  /**
   * UX-1.0 `enemy-hp-v1`: enemy health removed by the player (each hit capped at the victim's
   * remaining health; team, self, world and unknown-side hits excluded). Null without damage
   * events or rounds.
   */
  damageEnemyHp: number | null;
  /** How the health cap was obtained: the game's health_after, reconstructed, or both. */
  damageEnemyHpMethod: "HEALTH_AFTER" | "RECONSTRUCTED" | "MIXED" | null;
  /**
   * Player hits on non-teammates left OUT of damageEnemyHp because the victim's side was unknown
   * or the health removed could not be determined. > 0 means the value is PARTIAL coverage.
   */
  damageEnemyHpExcludedHits: number | null;
  /** The ADR shown to players: damageEnemyHp ÷ roundsPlayed, one decimal. */
  adrEnemyHp: number | null;
  kast: number | null;
  /**
   * NULL when no round has a determinable opening duel (missing kill evidence,
   * or unknown/ambiguous instants). Zero would claim "no opening duel happened".
   */
  firstKills: number | null;
  firstDeaths: number | null;
  openingAttempts: number | null;
  openingSuccess: number | null;
  openingSuccessRate: number | null;

  /** NULL when timing is unknown: trades cannot be observed without instants. */
  tradeKills: number | null;
  tradeDeaths: number | null;
  untradedDeaths: number | null;
  earlyDeaths: number | null;
  /** NULL when kill events are missing: alive/dead state is unknowable. */
  clutchAttempts: number | null;
  clutchWins: number | null;
  multiKills: number;
  multiKillBreakdown: { k2: number; k3: number; k4: number; ace: number };
  utilityDamage: number | null;
  grenadeDamage: number | null;
  flashAssists: number | null;
  enemiesFlashed: number | null;
  grenadesUsed: number | null;
  ctRating: number | null;
  tRating: number | null;
  /** Rating derived from this pipeline. NOT the CS2 PRO Score. */
  sourceRating: number | null;
  damageEfficiency: number | null;
}

/** Feature signals consumed by the future analysis engine, per DNA dimension. */
export interface CanonicalFeatures {
  /** Participant key inherited from the metrics target. */
  participantKey: string;
  steamId: string | null;
  sampleRounds: number;
  /** NULL when no round had a determinable opening duel. */
  sampleOpeningDuels: number | null;

  /** NULL when clutches were not observable (no kill events). */
  sampleClutches: number | null;

  /** dimension -> feature name -> value */
  dimensions: Record<string, Record<string, number | null>>;
}
