/**
 * Mission 2 — the "analyzing your 3 matches" experience of the Player Initialization.
 *
 * Shown once the player has handed in enough demos to reach the requirement (valid matches +
 * demos still being analyzed or waiting for the nickname choice ≥ required). Everything it shows
 * is the SERVER's state: the counter and the bar are `validMatches / required` from
 * `getActivationState` (never a timer), the per-demo states come from the player's own jobs.
 * It has no close or cancel button; closing the browser loses nothing (the state lives on the
 * server and the overlay comes back on the next visit). If demos fail and the requirement can no
 * longer be reached by what is in flight, it steps aside so the player can send other demos.
 *
 * A demo that needs the nickname choice opens the EXISTING identification dialog
 * (`DemoPlayerIdentity`: same server actions, same rules) on top of this overlay.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";

import { DemoPlayerIdentity } from "@/components/pipeline/DemoPlayerIdentity";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { fill } from "@/lib/format";
import { onboardingStateOf } from "@/lib/onboarding/activation";
import { emitOnboardingEvent } from "@/lib/onboarding/events";
import { ACTIVATION_QUERY_KEY, type ActivationState } from "@/lib/onboarding.functions";
import { listMyDemoJobs, type DemoJobView } from "@/lib/pipeline.functions";
import { classifyDemoJob } from "@/lib/pipeline/errorGuidance";
import { cn } from "@/lib/utils";

export const REDIRECT_DELAY_MS = 2500;

export interface ProcessingSummary {
  active: DemoJobView[];
  identity: DemoJobView[];
  processed: number;
  show: boolean;
}

/** Pure: what the overlay shows for the server state and the player's jobs. */
export function processingSummary(
  data: Pick<ActivationState, "activated" | "validMatches" | "required" | "counted">,
  jobs: ReadonlyArray<DemoJobView>,
): ProcessingSummary {
  const counted = new Set(data.counted.map((c) => c.matchId));
  const open = jobs.filter((j) => !j.supersededByJobId && !(j.matchId && counted.has(j.matchId)));
  const states = open.map((j) => ({
    j,
    s: onboardingStateOf(j.status, classifyDemoJob(j).category),
  }));
  const active = states.filter((x) => x.s === "QUEUED" || x.s === "PROCESSING").map((x) => x.j);
  const identity = states.filter((x) => x.s === "IDENTITY_PENDING").map((x) => x.j);
  const processed = states.filter((x) => x.s === "PROCESSED_VALID").length;
  const inFlight = active.length + identity.length;
  const show = !data.activated && inFlight > 0 && data.validMatches + inFlight >= data.required;
  return { active, identity, processed, show };
}

export function ProcessingOverlay({
  data,
  celebrate,
}: {
  data: ActivationState;
  celebrate: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const jobs = useQuery({
    queryKey: ["pipeline", "jobs"],
    queryFn: () => listMyDemoJobs(),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((j) => j.status === "pending" || j.status === "processing")
        ? 4000
        : 15_000,
  });
  const summary = useMemo(() => processingSummary(data, jobs.data ?? []), [data, jobs.data]);

  // A demo finished on the worker: ask the server for the new count right away.
  const finished = (jobs.data ?? []).filter((j) => j.status === "processed").length;
  const lastFinished = useRef(finished);
  useEffect(() => {
    if (finished !== lastFinished.current) {
      lastFinished.current = finished;
      emitOnboardingEvent("match_processing_completed", { validMatches: data.validMatches });
      void queryClient.invalidateQueries({ queryKey: ACTIVATION_QUERY_KEY });
    }
  }, [finished, data.validMatches, queryClient]);

  const done = celebrate && data.activated;
  const goDashboard = () => void navigate({ to: "/dashboard" });
  // Conclusion: automatic redirect, with the button as a safety net.
  useEffect(() => {
    if (!done) return;
    const id = window.setTimeout(goDashboard, REDIRECT_DELAY_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const doneButton = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (done) doneButton.current?.focus();
  }, [done]);

  if (!done && !summary.show) return null;

  const valid = Math.min(data.validMatches, data.required);
  const pct = done ? 100 : Math.round((valid / Math.max(1, data.required)) * 100);
  const identityJob = summary.identity[0] ?? null;

  return (
    <div
      // Below the Radix dialogs (z-50) so the nickname choice opens ON TOP of this overlay.
      className="fixed inset-0 z-40 flex items-center justify-center bg-background/70 p-4 backdrop-blur-md"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="proc-title"
      aria-describedby="proc-warn"
      data-processing-overlay={done ? "done" : identityJob ? "identity" : "processing"}
    >
      <div className="onb-ready surface-panel relative w-full max-w-xl overflow-hidden rounded-2xl border border-primary/40 bg-card/70 p-6 text-center shadow-[0_0_90px_-25px_var(--primary)] backdrop-blur-xl sm:p-8">
        <span aria-hidden className="onb-sweep absolute -inset-1/2 opacity-30" />
        <div className="relative">
          <div className="mx-auto flex size-16 items-center justify-center">
            {done ? (
              <CheckCircle2 className="size-14 text-primary" aria-hidden />
            ) : (
              <Loader2
                className="size-14 animate-spin text-primary motion-reduce:animate-none"
                aria-hidden
              />
            )}
          </div>
          <p
            className="mt-4 font-mono text-sm uppercase tracking-[0.24em] text-primary"
            aria-live="polite"
            data-processing-count={valid}
          >
            {fill(t("onb.proc.count"), { n: valid, total: data.required })}
          </p>
          <h2
            id="proc-title"
            className="mt-2 font-display text-2xl font-semibold uppercase tracking-[0.08em] text-foreground"
          >
            {done ? t("act.ready.title") : t("onb.proc.title")}
          </h2>
          <span
            aria-hidden
            className="mt-5 block h-2.5 overflow-hidden rounded-full border border-primary/30 bg-muted"
          >
            <span
              className="block h-full rounded-full bg-primary transition-[width] duration-700 motion-reduce:transition-none"
              style={{ width: `${pct}%` }}
              data-processing-bar={pct}
            />
          </span>
          {done ? (
            <>
              <p className="mt-4 text-sm text-muted-foreground">{t("onb.done.redirect")}</p>
              <Button
                ref={doneButton}
                size="lg"
                className="mt-5 gap-2 uppercase tracking-wider"
                onClick={goDashboard}
                data-processing-done
              >
                {t("onb.done.cta")}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            </>
          ) : (
            <>
              <p id="proc-warn" className="mt-4 text-sm font-medium text-foreground">
                {t("onb.proc.warn")}
              </p>
              <ul className="mt-4 space-y-1.5 text-left text-xs" data-processing-jobs>
                {[...summary.identity, ...summary.active].slice(0, 6).map((j) => {
                  const s = onboardingStateOf(j.status, classifyDemoJob(j).category);
                  return (
                    <li
                      key={j.jobId}
                      className="flex items-center gap-2 rounded-md border border-border bg-background/50 px-2.5 py-1.5"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-foreground">
                        {j.fileName ?? j.map ?? j.jobId.slice(0, 8)}
                      </span>
                      <span
                        className={cn(
                          "shrink-0",
                          s === "IDENTITY_PENDING" ? "text-warning" : "text-side-ct",
                        )}
                      >
                        {t(`act.state.${s}` as "act.state.QUEUED")}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {identityJob ? (
                <div
                  className="mt-4 rounded-lg border border-warning/50 bg-warning/10 p-3 text-left"
                  data-processing-identify
                >
                  <p className="text-sm text-foreground">{t("onb.proc.identify")}</p>
                  <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                    {identityJob.fileName ?? identityJob.jobId.slice(0, 8)}
                  </p>
                  {/* The existing identification flow (server-side rules unchanged). */}
                  <div className="mt-2">
                    <DemoPlayerIdentity key={identityJob.jobId} jobId={identityJob.jobId} />
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
