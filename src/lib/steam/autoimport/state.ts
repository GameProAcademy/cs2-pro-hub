/**
 * STEAM AUTO-IMPORT — the ONE place that turns stored facts into the state a player sees.
 *
 * Every state is backed by a stored fact; nothing is inferred optimistically:
 *  - "processed" only when the EXISTING pipeline job says `processed` AND it produced a match;
 *  - "demo_available" only when the player's own Steam match page listed a replay link;
 *  - a match whose demo availability was never observed is "found" (not "available").
 */

export type DemoJobStatus =
  | "pending"
  | "processing"
  | "processed"
  | "failed"
  | "cancel_requested"
  | "cancelled"
  | "blocked_raw_audit";

export type SteamMatchState =
  | "found"
  | "no_demo"
  | "demo_available"
  | "acquisition_failed"
  | "queued"
  | "processing"
  | "processed"
  | "processing_failed"
  | "cancelled";

export interface SteamMatchFacts {
  demoAvailability: "unknown" | "available" | "unavailable";
  acquisitionState: "none" | "failed" | "submitted";
  jobStatus: DemoJobStatus | null;
  jobMatchId: string | null;
}

export function steamMatchState(f: SteamMatchFacts): SteamMatchState {
  if (f.acquisitionState === "submitted") {
    switch (f.jobStatus) {
      case "processed":
        return f.jobMatchId ? "processed" : "processing_failed";
      case "processing":
      case "cancel_requested":
        return "processing";
      case "failed":
      case "blocked_raw_audit":
        return "processing_failed";
      case "cancelled":
        return "cancelled";
      case "pending":
      default:
        return "queued";
    }
  }
  if (f.acquisitionState === "failed") return "acquisition_failed";
  if (f.demoAvailability === "available") return "demo_available";
  if (f.demoAvailability === "unavailable") return "no_demo";
  return "found";
}

/** States in which the browser may try (again) to acquire the demo. */
export function canAcquire(state: SteamMatchState): boolean {
  return state === "demo_available" || state === "acquisition_failed";
}

export type SteamMatchCounts = Record<SteamMatchState, number>;

export function countStates(states: SteamMatchState[]): SteamMatchCounts {
  const counts: SteamMatchCounts = {
    found: 0,
    no_demo: 0,
    demo_available: 0,
    acquisition_failed: 0,
    queued: 0,
    processing: 0,
    processed: 0,
    processing_failed: 0,
    cancelled: 0,
  };
  for (const s of states) counts[s] += 1;
  return counts;
}
