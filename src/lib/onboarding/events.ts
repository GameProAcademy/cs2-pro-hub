/**
 * ONBOARDING 1.0 — product telemetry, same transport as the demo-flow events (structured
 * console lines collected by the platform logs). Never an authorization input. Allowed fields
 * are fixed: no ids of third parties, no tokens, no file contents, no free text.
 */
export const ONBOARDING_EVENTS = [
  "onboarding_started",
  "onboarding_step_viewed",
  "onboarding_step_completed",
  "onboarding_step_skipped",
  "steam_connect_started",
  "steam_connect_completed",
  "faceit_connect_started",
  "faceit_connect_completed",
  "extension_install_clicked",
  "extension_detected",
  "demo_upload_started",
  "demo_upload_completed",
  "match_processing_completed",
  "match_identity_resolved",
  "onboarding_activated",
  "tutorial_started",
  "tutorial_completed",
  "tutorial_abandoned",
] as const;
export type OnboardingEvent = (typeof ONBOARDING_EVENTS)[number];

export interface OnboardingEventFields {
  step?: string;
  tutorialId?: string;
  stepIndex?: number;
  validMatches?: number;
  files?: number;
  outcome?: string;
  device?: string;
}

const ALLOWED: ReadonlyArray<keyof OnboardingEventFields> = [
  "step",
  "tutorialId",
  "stepIndex",
  "validMatches",
  "files",
  "outcome",
  "device",
];

export function onboardingEventRecord(event: OnboardingEvent, fields: OnboardingEventFields = {}) {
  const out: Record<string, unknown> = { event, at: new Date().toISOString() };
  for (const k of ALLOWED) {
    const v = fields[k];
    if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    else if (typeof v === "string" && /^[a-z0-9_.:-]{1,64}$/i.test(v)) out[k] = v;
  }
  return out;
}

export function emitOnboardingEvent(event: OnboardingEvent, fields: OnboardingEventFields = {}) {
  try {
    console.info(`[onboarding] ${JSON.stringify(onboardingEventRecord(event, fields))}`);
  } catch {
    // Observability never breaks the flow.
  }
}
