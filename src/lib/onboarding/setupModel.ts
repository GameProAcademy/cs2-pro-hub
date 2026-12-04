/**
 * ONBOARDING 1.0 — pure model of the /setup screen (step resume, the three match slots).
 * Kept free of React and network imports so it is unit-tested directly.
 */
import { onboardingStateOf, type OnboardingMatchState } from "@/lib/onboarding/activation";
import type { ActivationState } from "@/lib/onboarding.functions";
import type { DemoJobView } from "@/lib/pipeline.functions";
import { classifyDemoJob } from "@/lib/pipeline/errorGuidance";

export const SETUP_STEPS = ["welcome", "steam", "faceit", "extension", "matches"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/** Local UX memory (never authorization): did the player start, which optional steps were skipped. */
export interface SetupMemory {
  started: boolean;
  skipped: Partial<Record<"steam" | "faceit" | "extension", boolean>>;
}

/** Pure: the step to open — the first one not done (server/bridge) and not skipped. */
export function firstOpenStep(input: {
  started: boolean;
  steamLinked: boolean;
  faceitLinked: boolean;
  extensionReady: boolean;
  skipped: SetupMemory["skipped"];
}): SetupStep {
  if (!input.started && !input.steamLinked && !input.faceitLinked) return "welcome";
  if (!input.steamLinked && !input.skipped.steam) return "steam";
  if (!input.faceitLinked && !input.skipped.faceit) return "faceit";
  if (!input.extensionReady && !input.skipped.extension) return "extension";
  return "matches";
}

export interface Slot {
  key: string;
  state: OnboardingMatchState;
  map: string | null;
  date: string | null;
  jobId: string | null;
  fileName: string | null;
}

/** Pure: three slots — counted matches first, then the newest unfinished jobs (never counted). */
export function buildSlots(
  data: Pick<ActivationState, "counted" | "required">,
  jobs: ReadonlyArray<DemoJobView>,
): Slot[] {
  const countedIds = new Set(data.counted.map((c) => c.matchId));
  const slots: Slot[] = data.counted.map((c) => ({
    key: `m:${c.matchId}`,
    state: "PROCESSED_VALID",
    map: c.map,
    date: c.playedAt,
    jobId: null,
    fileName: null,
  }));
  const open = jobs
    .filter((j) => !j.supersededByJobId && !(j.matchId && countedIds.has(j.matchId)))
    .map((j) => ({ job: j, state: onboardingStateOf(j.status, classifyDemoJob(j).category) }))
    // A processed job whose match is not counted yet is still being attached: show its state.
    .filter(
      (x) => x.state !== "PROCESSED_VALID" || !x.job.matchId || !countedIds.has(x.job.matchId),
    );
  for (const { job, state } of open) {
    if (slots.length >= Math.max(data.required, 3)) break;
    slots.push({
      key: `j:${job.jobId}`,
      state,
      map: job.map,
      date: job.queuedAt,
      jobId: job.jobId,
      fileName: job.fileName,
    });
  }
  while (slots.length < data.required)
    slots.push({
      key: `e:${slots.length}`,
      state: "UPLOAD_PENDING",
      map: null,
      date: null,
      jobId: null,
      fileName: null,
    });
  return slots.slice(0, Math.max(data.required, 3));
}
