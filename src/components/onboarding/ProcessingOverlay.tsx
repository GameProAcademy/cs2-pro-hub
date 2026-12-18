/**
 * Mission 2 — the "analyzing your 3 matches" experience of the Player Initialization.
 *
 * Shown once the player has handed in enough demos to reach the requirement (valid matches +
 * demos still being sent, analyzed or waiting for the nickname choice ≥ required). Since 18/12 it
 * already opens while the demos are uploading. Everything it shows
 * is the SERVER's state: the counter and the bar are `validMatches / required` from
 * `getActivationState` (never a timer), the per-demo states come from the player's own jobs.
 * It has no close or cancel button; closing the browser loses nothing (the state lives on the
 * server and the overlay comes back on the next visit). If demos fail and the requirement can no
 * longer be reached by what is in flight, it steps aside so the player can send other demos.
 *
 * A demo that needs the nickname choice shows the onboarding choice inline (Missão 3 F6:
 * `OnboardingIdentityChoice`, same server actions and rules as /upload, but mandatory and with the
 * "same nickname in the other matches" question).
 */
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Loader2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { OnboardingIdentityChoice } from "@/components/onboarding/OnboardingIdentityChoice";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";
import { fill } from "@/lib/format";
import { onboardingStateOf } from "@/lib/onboarding/activation";
import { useRedirectCountdown } from "@/lib/onboarding/redirectCountdown";
import { usePendingUploads } from "@/lib/onboarding/uploadProgress";
import { emitOnboardingEvent } from "@/lib/onboarding/events";
import { ACTIVATION_QUERY_KEY, type ActivationState } from "@/lib/onboarding.functions";
import { listMyDemoJobs, type DemoJobView } from "@/lib/pipeline.functions";
import { declareDemoPlayer, getDemoIdentity } from "@/lib/pipeline-identity.functions";
import { sameNicknameTargets, type SameNicknameTarget } from "@/lib/onboarding/sameNickname";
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
  /** Demos picked in this screen that are still being sent (owner, 18/12: show during upload). */
  uploading = 0,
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
  const inFlight = active.length + identity.length + Math.max(0, uploading);
  const show = !data.activated && inFlight > 0 && data.validMatches + inFlight >= data.required;
  return { active, identity, processed, show };
}

/**
 * Missão 3 (F6): the big centered VGL check of the completion screen — ring draws, then the check
 * mark; static under reduced motion.
 */
function DoneCheck() {
  return (
    <svg
      viewBox="0 0 120 120"
      className="size-full text-primary"
      role="img"
      aria-hidden
      data-done-check
    >
      <circle
        cx="60"
        cy="60"
        r="54"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.15"
        strokeWidth="6"
      />
      <circle
        cx="60"
        cy="60"
        r="54"
        fill="none"
        stroke="currentColor"
        strokeWidth="6"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray="1"
        className="origin-center -rotate-90 motion-safe:animate-[onb-draw_700ms_ease-out_both]"
        style={{ transformBox: "fill-box" }}
      />
      <path
        d="M36 62 L53 78 L86 44"
        fill="none"
        stroke="currentColor"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={1}
        strokeDasharray="1"
        className="motion-safe:animate-[onb-draw_450ms_ease-out_550ms_both]"
      />
    </svg>
  );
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
  const uploads = usePendingUploads();
  const summary = useMemo(
    () => processingSummary(data, jobs.data ?? [], uploads.length),
    [data, jobs.data, uploads.length],
  );

  // Missão 3 (F6): after the player picks himself in one demo, the other demos waiting for the
  // choice are checked for the SAME nickname (exact). "Sim, sou eu" declares it in those demos
  // (server-validated, one by one); "Não" leaves each demo to the full list. Never automatic.
  const [chosenNick, setChosenNick] = useState<string | null>(null);
  const [declined, setDeclined] = useState(false);
  const [applying, setApplying] = useState(false);
  const [asked, setAsked] = useState<ReadonlySet<string>>(() => new Set());
  const others = useQueries({
    queries: summary.identity.map((j) => ({
      queryKey: ["pipeline", "identity", j.jobId],
      queryFn: () => getDemoIdentity({ data: { jobId: j.jobId } }),
      enabled: chosenNick !== null && !declined,
    })),
  });
  const targets: SameNicknameTarget[] =
    chosenNick === null || declined
      ? []
      : sameNicknameTargets(
          chosenNick,
          others.flatMap((q) =>
            q.data
              ? [
                  {
                    jobId: q.data.jobId,
                    attached: q.data.attachmentState === "attached",
                    participants: q.data.participants,
                  },
                ]
              : [],
          ),
        ).filter((x) => !asked.has(x.jobId));
  const confirmSame = async () => {
    setApplying(true);
    try {
      for (const target of targets) {
        await declareDemoPlayer({
          data: { jobId: target.jobId, participantKey: target.participantKey },
        }).catch(() => null);
      }
    } finally {
      setAsked(new Set([...asked, ...targets.map((x) => x.jobId)]));
      setApplying(false);
      void queryClient.invalidateQueries({ queryKey: ["pipeline"] });
    }
  };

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
  // Missão 3 (F6) + owner 18/12: the conclusion offers "Ir para o Painel" and goes there by itself
  // after a 4-second countdown.

  const left = useRedirectCountdown(done, goDashboard);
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
          <div
            className={cn(
              "mx-auto flex items-center justify-center",
              done ? "size-32 sm:size-40" : "size-16",
            )}
          >
            {done ? (
              <DoneCheck />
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
              <Button
                ref={doneButton}
                size="lg"
                className="mt-6 gap-2 uppercase tracking-wider"
                onClick={goDashboard}
                data-processing-done
              >
                {t("m3.onb.goDashboard" as TranslationKey)}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
              <p
                className="mt-3 text-sm text-muted-foreground"
                aria-live="polite"
                data-processing-redirect={left}
              >
                {fill(t("onb.done.countdown" as TranslationKey), { n: left })}
              </p>
            </>
          ) : (
            <>
              <p id="proc-warn" className="mt-4 text-sm font-medium text-foreground">
                {t("onb.proc.warn")}
              </p>
              <ul className="mt-4 space-y-1.5 text-left text-xs" data-processing-jobs>
                {uploads.slice(0, 6).map((u) => (
                  <li
                    key={u.key}
                    className="rounded-md border border-border bg-background/50 px-2.5 py-1.5"
                    data-processing-upload={u.phase}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-mono text-foreground">
                        {u.name}
                      </span>
                      <span className="shrink-0 text-side-ct">
                        {fill(t(`imp.phase.${u.phase}` as TranslationKey), { pct: u.percent })}
                      </span>
                    </span>
                    {u.phase === "uploading" ? (
                      <span
                        aria-hidden
                        className="mt-1 block h-1 overflow-hidden rounded-full bg-muted"
                      >
                        <span
                          className="block h-full rounded-full bg-primary transition-[width]"
                          style={{ width: `${u.percent}%` }}
                        />
                      </span>
                    ) : null}
                  </li>
                ))}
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
                  {targets.length ? (
                    <div className="mt-3 space-y-3" data-same-nickname={targets.length}>
                      <p className="font-semibold text-foreground">
                        {fill(
                          t(
                            (targets.length === 1
                              ? "m3.onb.sameNick.one"
                              : "m3.onb.sameNick.other") as TranslationKey,
                          ),
                          { n: targets.length },
                        )}
                      </p>
                      <p className="font-mono text-sm text-primary">{chosenNick}</p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Button
                          className="min-h-11"
                          disabled={applying}
                          onClick={() => void confirmSame()}
                          data-same-nickname-yes
                        >
                          {applying ? (
                            <Loader2
                              className="mr-2 size-4 animate-spin motion-reduce:animate-none"
                              aria-hidden
                            />
                          ) : null}
                          {applying
                            ? t("m3.onb.applying" as TranslationKey)
                            : t("m3.onb.yes" as TranslationKey)}
                        </Button>
                        <Button
                          variant="outline"
                          className="min-h-11"
                          disabled={applying}
                          onClick={() => setDeclined(true)}
                          data-same-nickname-no
                        >
                          {t("m3.onb.no" as TranslationKey)}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    // The existing identification flow (server-side rules unchanged); mandatory
                    // during onboarding (no "Deixar para depois").
                    <div className="mt-2">
                      <OnboardingIdentityChoice
                        key={`${identityJob.jobId}:${declined ? "list" : "auto"}`}
                        jobId={identityJob.jobId}
                        forceList={declined}
                        onAttached={(nick) => {
                          if (!declined) setChosenNick(nick);
                        }}
                      />
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
