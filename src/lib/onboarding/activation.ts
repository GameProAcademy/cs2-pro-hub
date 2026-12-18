/**
 * ONBOARDING 1.0 — activation rules (pure; the server function is the only caller that decides).
 *
 * A match counts when it is in the player's own overview (`loadPlayerOverview`): a `match_metrics`
 * row for one of HIS player ids (identity graph: attached by accepted evidence), the canonical
 * match not quarantined, unique per match id — and its source is a processed DEMO. FACEIT /
 * external listings never count. Nothing here trusts the client.
 */
import { REQUIRED_VALID_MATCHES } from "@/config/onboarding";

export type ActivationReason = "ADMIN" | "GRANDFATHERED" | "MATCHES" | "PENDING";

export interface ActivationInput {
  /** `profiles.created_at` (trigger-protected), null when unknown. */
  accountCreatedAt: string | null;
  gateEffectiveAt: string;
  isAdmin: boolean;
  /** The overview's matches (only matchId and source are read). */
  matches: ReadonlyArray<{ matchId: string; source: string | null }>;
  required?: number;
}

export interface ActivationDecision {
  activated: boolean;
  reason: ActivationReason;
  required: number;
  validMatches: number;
}

export function countValidMatches(
  matches: ReadonlyArray<{ matchId: string; source: string | null }>,
): number {
  return new Set(matches.filter((m) => m.source === "demo").map((m) => m.matchId)).size;
}

export function decideActivation(input: ActivationInput): ActivationDecision {
  const required = Math.max(1, Math.floor(input.required ?? REQUIRED_VALID_MATCHES));
  const validMatches = countValidMatches(input.matches);
  if (input.isAdmin) return { activated: true, reason: "ADMIN", required, validMatches };
  const created = input.accountCreatedAt ? Date.parse(input.accountCreatedAt) : NaN;
  const cutoff = Date.parse(input.gateEffectiveAt);
  // Unknown creation date: fail OPEN for existing accounts would be unsafe either way; an unknown
  // date is treated as a NEW account (gated) — it can still activate with its matches.
  if (Number.isFinite(created) && Number.isFinite(cutoff) && created < cutoff)
    return { activated: true, reason: "GRANDFATHERED", required, validMatches };
  if (validMatches >= required)
    return { activated: true, reason: "MATCHES", required, validMatches };
  return { activated: false, reason: "PENDING", required, validMatches };
}

/* ---------------------------------------------------- per-job onboarding state (display only) */

export type OnboardingMatchState =
  | "UPLOAD_PENDING"
  | "QUEUED"
  | "PROCESSING"
  | "PROCESSED_VALID"
  | "IDENTITY_PENDING"
  | "INVALID"
  | "REJECTED"
  | "FAILED";

/** Projection of the pipeline's own job classification (`classifyDemoJob` category). */
export function onboardingStateOf(status: string, category: string): OnboardingMatchState {
  if (status === "pending") return "QUEUED";
  if (status === "processing" || status === "cancel_requested") return "PROCESSING";
  switch (category) {
    case "completed":
    case "partial":
      return "PROCESSED_VALID";
    case "identity_pending":
      return "IDENTITY_PENDING";
    case "invalid_file":
    case "incompatible_format":
    case "insufficient_sample":
    case "match_not_finished":
    case "match_insufficient_rounds":
    case "match_player_coverage":
      return "INVALID";
    case "raw_audit_review":
    case "canonical_review":
    case "quarantined":
      return "REJECTED";
    default:
      return "FAILED";
  }
}

/** Overall setup stage, for the progress copy (never an authorization). */
export type OnboardingStage =
  "WAITING_FOR_MATCHES" | "PROCESSING_MATCHES" | "READY_TO_ACTIVATE" | "COMPLETED";

export function onboardingStage(
  decision: ActivationDecision,
  states: ReadonlyArray<OnboardingMatchState>,
): OnboardingStage {
  if (decision.activated) return "COMPLETED";
  if (decision.validMatches >= decision.required) return "READY_TO_ACTIVATE";
  return states.some((s) => s === "QUEUED" || s === "PROCESSING")
    ? "PROCESSING_MATCHES"
    : "WAITING_FOR_MATCHES";
}

/** States of a demo that will not count toward the requirement (another one must be sent). */
export const NOT_COUNTED_STATES: ReadonlySet<OnboardingMatchState> = new Set([
  "INVALID",
  "REJECTED",
  "FAILED",
]);

/**
 * Pure: how many demos did not count and how many more the player must send so that valid +
 * still-in-flight reaches the requirement (owner, 18/12: say "send 1 / 2 / 3 more" plainly).
 */
export function setupShortage(
  data: { validMatches: number; required: number },
  counts: Partial<Record<OnboardingMatchState, number>>,
): { failed: number; need: number } {
  const failed = (counts.INVALID ?? 0) + (counts.REJECTED ?? 0) + (counts.FAILED ?? 0);
  const inFlight = (counts.QUEUED ?? 0) + (counts.PROCESSING ?? 0) + (counts.IDENTITY_PENDING ?? 0);
  const need = Math.max(0, data.required - data.validMatches - inFlight);
  return { failed, need };
}
