/**
 * ONBOARDING 1.0 — CS2 INSIGHTS · PLAYER INITIALIZATION (/setup).
 *
 * WELCOME → CONNECT (Steam, FACEIT) → IMPORT (extension) → ANALYZE (3 valid matches) → ACTIVATE.
 *
 * Every "done" state is real: Steam / FACEIT from the server (OpenID / OAuth links), the
 * extension from the bridge handshake, matches from the server's activation state. The only
 * local data is which optional steps the player chose to skip (UX, never authorization). The
 * page has no close button — the account menu (language, sign out) is always available.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check, Copy, LogOut, RefreshCw } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { LanguageSelector } from "@/components/common/LanguageSelector";
import { MapTile } from "@/components/common/GameVisuals";
import { ImporterEnvironmentNotice } from "@/components/integrations/ImporterEnvironment";
import { FaceitPanel } from "@/components/integrations/FaceitPanel";
import { MatchImporterCard, useMatchImporter } from "@/components/integrations/MatchImporter";
import { SteamPanel } from "@/components/integrations/SteamPanel";
import { Brand } from "@/components/layout/Brand";
import { MultiDemoUploader } from "@/components/onboarding/MultiDemoUploader";
import { Button } from "@/components/ui/button";
import { ONBOARDING_VERSION } from "@/config/onboarding";
import { useAccount } from "@/hooks/useAccount";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { signOutEverywhere } from "@/lib/auth";
import { fill, formatDate } from "@/lib/format";
import {
  onboardingStage,
  onboardingStateOf,
  NOT_COUNTED_STATES,
  setupShortage,
  type OnboardingMatchState,
} from "@/lib/onboarding/activation";
import { emitOnboardingEvent } from "@/lib/onboarding/events";
import { useRedirectCountdown } from "@/lib/onboarding/redirectCountdown";
import {
  SETUP_STEPS,
  buildSlots,
  firstOpenStep,
  type SetupMemory,
  type SetupStep,
} from "@/lib/onboarding/setupModel";
import {
  ACTIVATION_QUERY_KEY,
  getActivationState,
  type ActivationState,
} from "@/lib/onboarding.functions";
import { listMyDemoJobs } from "@/lib/pipeline.functions";
import { classifyDemoJob } from "@/lib/pipeline/errorGuidance";
import { ProcessingOverlay } from "@/components/onboarding/ProcessingOverlay";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------ local UX memory (never auth) */

const memoryKey = (userId: string) => `cs2pro.${ONBOARDING_VERSION}.${userId}`;
function readMemory(userId: string | null): SetupMemory {
  if (!userId || typeof window === "undefined") return { started: false, skipped: {} };
  try {
    const raw = window.localStorage.getItem(memoryKey(userId));
    const v = raw ? (JSON.parse(raw) as SetupMemory) : null;
    return v && typeof v === "object"
      ? { started: !!v.started, skipped: v.skipped ?? {} }
      : { started: false, skipped: {} };
  } catch {
    return { started: false, skipped: {} };
  }
}
function writeMemory(userId: string | null, m: SetupMemory) {
  if (!userId || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(memoryKey(userId), JSON.stringify(m));
  } catch {
    // Private mode: the setup still works, it just re-asks the optional steps.
  }
}

/* ------------------------------------------------------------------------------- the page */

export function PlayerInitialization() {
  const t = useT();
  const account = useAccount();
  const userId = account.data?.id ?? null;
  const activation = useQuery({
    queryKey: ACTIVATION_QUERY_KEY,
    queryFn: () => getActivationState(),
    refetchInterval: (q) => (q.state.data && !q.state.data.activated ? 10_000 : false),
  });
  const env = useMatchImporter();
  const [memory, setMemory] = useState<SetupMemory>(() => readMemory(null));
  const [step, setStep] = useState<SetupStep | null>(null);
  const [celebrate, setCelebrate] = useState(false);
  const wasPending = useRef<boolean | null>(null);
  const extensionReady = Boolean(env.companion);

  useEffect(() => setMemory(readMemory(userId)), [userId]);
  const remember = (m: SetupMemory) => {
    setMemory(m);
    writeMemory(userId, m);
  };

  const data = activation.data;
  // Open the first pending step once the real state is known (resume after leaving).
  useEffect(() => {
    if (!data || step !== null || !userId) return;
    const s = firstOpenStep({
      started: memory.started,
      steamLinked: data.steam.linked,
      faceitLinked: data.faceit.linked,
      extensionReady,
      skipped: memory.skipped,
    });
    setStep(s);
    emitOnboardingEvent(memory.started ? "onboarding_step_viewed" : "onboarding_started", {
      step: s,
    });
  }, [data, step, userId, memory, extensionReady]);

  // The server says "activated" while the player is here, after waiting: celebrate.
  useEffect(() => {
    if (!data) return;
    if (wasPending.current === null) wasPending.current = !data.activated;
    else if (wasPending.current && data.activated) {
      wasPending.current = false;
      setCelebrate(true);
      emitOnboardingEvent("onboarding_activated", { validMatches: data.validMatches });
    }
  }, [data]);

  useEffect(() => {
    if (env.companion) emitOnboardingEvent("extension_detected", { step: "extension" });
  }, [env.companion]);

  const go = (s: SetupStep) => {
    setStep(s);
    emitOnboardingEvent("onboarding_step_viewed", { step: s });
  };
  const done: Record<SetupStep, boolean> = {
    welcome: memory.started,
    steam: !!data?.steam.linked,
    faceit: !!data?.faceit.linked,
    extension: extensionReady,
    matches: !!data && data.validMatches >= data.required,
  };
  const next = (from: SetupStep) => {
    emitOnboardingEvent("onboarding_step_completed", { step: from });
    const i = SETUP_STEPS.indexOf(from);
    go(SETUP_STEPS[Math.min(SETUP_STEPS.length - 1, i + 1)]!);
  };
  const skip = (from: "steam" | "faceit" | "extension") => {
    remember({ ...memory, started: true, skipped: { ...memory.skipped, [from]: true } });
    emitOnboardingEvent("onboarding_step_skipped", { step: from });
    next(from);
  };

  return (
    <div
      className="relative min-h-screen overflow-x-clip bg-background bg-[radial-gradient(900px_500px_at_15%_-10%,color-mix(in_oklch,var(--primary)_10%,transparent),transparent),radial-gradient(700px_400px_at_100%_110%,color-mix(in_oklch,var(--side-ct)_8%,transparent),transparent)]"
      data-player-initialization={step ?? "loading"}
    >
      <div aria-hidden className="vgl-grid pointer-events-none absolute inset-0 opacity-40" />
      <SetupHeader />
      {/* Mission 2: a full-screen experience (no floating card): the page itself is the setup. */}
      <main
        className="relative flex min-h-[calc(100dvh-4rem)] w-full flex-col"
        aria-labelledby="setup-title"
        data-setup-fullscreen
      >
        <div className="flex w-full flex-1 flex-col">
          <div className="border-b border-border/70 bg-background/40 px-4 py-5 backdrop-blur-sm sm:px-8 lg:px-12">
            <div className="mx-auto w-full max-w-[1200px]" data-setup-width>
              <p className="font-mono text-xs uppercase tracking-[0.28em] text-primary">
                {t("onb.eyebrow")}
              </p>
              <h1
                id="setup-title"
                className="mt-1 font-display text-xl font-semibold uppercase tracking-[0.08em] text-foreground sm:text-2xl"
              >
                {t("onb.title")}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{t("onb.subtitle")}</p>
              {data && step ? <StepRail step={step} done={done} onGo={go} /> : null}
            </div>
          </div>
          <div className="w-full flex-1 px-4 py-6 sm:px-8 sm:py-8 lg:px-12">
            {/* Owner, 18/12: every action in the setup is larger and easier to see (buttons and
                button-styled links of the step panels; radio choices keep their size). */}
            <div
              className={cn(
                "mx-auto w-full max-w-[1200px]",
                "[&_a.inline-flex]:min-h-12 [&_a.inline-flex]:px-6 [&_a.inline-flex]:text-base [&_a.inline-flex]:font-semibold",
                "[&_button.inline-flex:not([role=radio])]:min-h-12 [&_button.inline-flex:not([role=radio])]:px-6 [&_button.inline-flex:not([role=radio])]:text-base [&_button.inline-flex:not([role=radio])]:font-semibold",
                "[&_button.inline-flex_svg]:size-5 [&_a.inline-flex_svg]:size-5",
              )}
              data-setup-large-actions
            >
              {!data || !step ? (
                <SetupLoading
                  failed={activation.isError}
                  onRetry={() => void activation.refetch()}
                />
              ) : data.activated && !celebrate ? (
                <AlreadyActive data={data} />
              ) : step === "welcome" ? (
                <WelcomeStep
                  onStart={() => {
                    remember({ ...memory, started: true });
                    next("welcome");
                  }}
                />
              ) : step === "steam" ? (
                <ConnectStep
                  // A fresh instance per step: the "skip?" confirmation of one step must never
                  // carry over to the next one (owner, 19/12).
                  key="steam"
                  kind="steam"
                  linked={data.steam.linked}
                  onBack={() => go("welcome")}
                  onNext={() => next("steam")}
                  onSkip={() => skip("steam")}
                >
                  <SteamPanel />
                </ConnectStep>
              ) : step === "faceit" ? (
                <ConnectStep
                  // A fresh instance per step: the "skip?" confirmation of one step must never
                  // carry over to the next one (owner, 19/12).
                  key="faceit"
                  kind="faceit"
                  linked={data.faceit.linked}
                  onBack={() => go("steam")}
                  onNext={() => next("faceit")}
                  onSkip={() => skip("faceit")}
                >
                  <FaceitPanel />
                </ConnectStep>
              ) : step === "extension" ? (
                <ExtensionStep
                  env={env}
                  onBack={() => go("faceit")}
                  onNext={() => next("extension")}
                  onSkip={() => skip("extension")}
                />
              ) : (
                <MatchesStep
                  data={data}
                  onBack={() => go("extension")}
                  onGo={(s) => go(s)}
                  steamLinked={data.steam.linked}
                />
              )}
            </div>
          </div>
        </div>
      </main>
      {data && step ? <ProcessingOverlay data={data} celebrate={celebrate} /> : null}
    </div>
  );
}

function SetupHeader() {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return (
    <header className="relative z-10 flex h-16 items-center gap-2 border-b border-border/60 bg-background/70 px-3 backdrop-blur-md sm:px-6">
      <div className="min-w-0 flex-1">
        <Brand compact to="/setup" />
      </div>
      <LanguageSelector compact />
      <Button
        variant="ghost"
        size="sm"
        className="gap-2"
        data-setup-logout
        onClick={async () => {
          await queryClient.cancelQueries();
          queryClient.clear();
          await signOutEverywhere();
          navigate({ to: "/login", replace: true });
        }}
      >
        <LogOut className="size-4" aria-hidden />
        <span className="hidden sm:inline">{t("nav.logout")}</span>
      </Button>
    </header>
  );
}

const STEP_ICON: Record<SetupStep, GameIconName> = {
  welcome: "dna",
  steam: "shield",
  faceit: "trend",
  extension: "rounds",
  matches: "target",
};

function StepRail({
  step,
  done,
  onGo,
}: {
  step: SetupStep;
  done: Record<SetupStep, boolean>;
  onGo: (s: SetupStep) => void;
}) {
  const t = useT();
  return (
    <ol className="mt-4 grid grid-cols-5 gap-1.5" aria-label={t("onb.rail")} data-setup-rail>
      {SETUP_STEPS.map((s, i) => (
        <li key={s} className="min-w-0">
          <button
            type="button"
            onClick={() => onGo(s)}
            aria-current={s === step ? "step" : undefined}
            data-setup-step={s}
            data-setup-step-done={done[s] || undefined}
            className={cn(
              "group flex w-full min-w-0 flex-col items-start gap-1 rounded-md border px-2 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              s === step
                ? "border-primary/60 bg-primary/10"
                : "border-border bg-background/40 hover:border-primary/40",
            )}
          >
            <span className="flex items-center gap-1.5">
              <span
                className={cn(
                  "flex size-5 shrink-0 items-center justify-center rounded-full border font-mono text-xs",
                  done[s]
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border-strong text-muted-foreground",
                )}
              >
                {done[s] ? <Check className="size-3" aria-hidden /> : i + 1}
              </span>
              <GameIcon name={STEP_ICON[s]} className="hidden size-4 text-primary sm:block" />
            </span>
            <span className="w-full truncate text-xs font-medium text-foreground">
              {t(`onb.step.${s}` as TranslationKey)}
            </span>
            <span className="sr-only">{done[s] ? t("onb.step.done") : t("onb.step.todo")}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

function SetupLoading({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const t = useT();
  return (
    <div
      className="flex flex-col items-center gap-3 py-12 text-center"
      role="status"
      aria-busy={!failed}
    >
      <div className="relative size-16" aria-hidden>
        <span className="absolute inset-0 rounded-full border border-primary/30" />
        <span className="absolute inset-0 animate-spin rounded-full border-2 border-transparent border-t-primary motion-reduce:animate-none" />
        <GameIcon name="dna" className="absolute inset-0 m-auto size-6 text-primary" />
      </div>
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
        {failed ? t("act.error.title") : t("onb.loading")}
      </p>
      {failed ? (
        <Button onClick={onRetry} size="sm" className="gap-2">
          <RefreshCw className="size-4" aria-hidden />
          {t("act.error.retry")}
        </Button>
      ) : null}
    </div>
  );
}

const FEATURES: Array<{ icon: GameIconName; key: string }> = [
  { icon: "rounds", key: "match" },
  { icon: "trend", key: "evolution" },
  { icon: "dna", key: "dna" },
  { icon: "target", key: "score" },
  { icon: "crosshair", key: "xray" },
  { icon: "rifle", key: "arsenal" },
  { icon: "map", key: "replay" },
  { icon: "assist", key: "coach" },
];

function WelcomeStep({ onStart }: { onStart: () => void }) {
  const t = useT();
  return (
    <section
      className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] lg:items-center"
      data-setup-welcome
    >
      <div>
        <h2 className="font-display text-2xl font-semibold uppercase tracking-wide text-foreground sm:text-3xl">
          {t("onb.welcome.title")}
        </h2>
        <p className="mt-2 max-w-xl text-muted-foreground">{t("onb.welcome.body")}</p>
        <ul className="mt-5 grid gap-2 sm:grid-cols-2">
          {FEATURES.map((f, i) => (
            <li
              key={f.key}
              className="vgl-rise flex items-start gap-2.5 rounded-lg border border-border bg-background/40 px-3 py-2"
              style={{ ["--vgl-i" as string]: i }}
            >
              <GameIcon name={f.icon} className="mt-0.5 size-4 shrink-0 text-primary" />
              <span className="text-sm text-foreground">
                {t(`onb.welcome.f.${f.key}` as TranslationKey)}
              </span>
            </li>
          ))}
        </ul>
        <Button
          size="lg"
          className="mt-6 gap-2 uppercase tracking-wider"
          onClick={onStart}
          data-setup-start
        >
          {t("onb.welcome.cta")}
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      </div>
      <ProfileBoot />
    </section>
  );
}

/** A short "profile initialization" HUD (decorative; reduced motion shows it static). */
function ProfileBoot() {
  const t = useT();
  return (
    <div aria-hidden className="relative mx-auto aspect-square w-full max-w-[18rem]">
      <span className="absolute inset-0 rounded-full border border-primary/20" />
      <span className="absolute inset-6 rounded-full border border-primary/15" />
      <span className="absolute inset-12 rounded-full border border-primary/10" />
      <span className="onb-sweep absolute inset-0 rounded-full" />
      <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-primary/15" />
      <span className="absolute left-0 top-1/2 h-px w-full -translate-y-1/2 bg-primary/15" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-1">
        <GameIcon name="dna" className="size-9 text-primary" />
        <span className="font-mono text-xs uppercase tracking-[0.24em] text-primary">
          {t("onb.boot")}
        </span>
      </div>
    </div>
  );
}

function StepNav({
  onBack,
  primary,
  secondary,
}: {
  onBack?: (() => void) | undefined;
  primary: ReactNode;
  secondary?: ReactNode;
}) {
  const t = useT();
  return (
    <div className="mt-6 flex flex-col-reverse gap-2 border-t border-border/70 pt-5 sm:flex-row sm:items-center">
      {onBack ? (
        <Button variant="ghost" className="gap-2 sm:mr-auto" onClick={onBack}>
          <ArrowLeft className="size-4" aria-hidden />
          {t("onb.back")}
        </Button>
      ) : (
        <span className="sm:mr-auto" />
      )}
      {secondary}
      {primary}
    </div>
  );
}

/**
 * The top of the Steam / FACEIT / Extension steps (owner, 18/12): two equal columns side by side —
 * title, text and state on the left, the step's own actions on the right (larger, so no step looks
 * mandatory). Stacks on small screens.
 */
function StepIntro({
  title,
  body,
  state,
  actions,
  note,
}: {
  title: string;
  body: string;
  state?: ReactNode;
  actions: ReactNode;
  note?: ReactNode;
}) {
  return (
    <div className="grid gap-5 md:grid-cols-2 md:items-start" data-setup-intro>
      <div className="min-w-0">
        <h2 className="font-display text-xl font-semibold uppercase tracking-wide text-foreground">
          {title}
        </h2>
        <p className="mt-1 text-muted-foreground">{body}</p>
        {state}
      </div>
      <div className="flex min-w-0 flex-col gap-2.5 md:items-end" data-setup-actions>
        <div className="flex w-full flex-col gap-2.5 sm:flex-row sm:justify-end">{actions}</div>
        {note}
      </div>
    </div>
  );
}

function ConnectStep({
  kind,
  linked,
  onBack,
  onNext,
  onSkip,
  children,
}: {
  kind: "steam" | "faceit";
  linked: boolean;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
  children: ReactNode;
}) {
  const t = useT();
  const [skipping, setSkipping] = useState(false);
  return (
    <section data-setup-connect={kind} data-setup-linked={linked || undefined}>
      <StepIntro
        title={t(`onb.${kind}.title` as TranslationKey)}
        body={t(`onb.${kind}.body` as TranslationKey)}
        state={
          <p
            className={cn(
              "mt-4 inline-flex items-center gap-2 rounded-md border px-2.5 py-1 font-mono text-xs uppercase tracking-wider",
              linked ? "border-primary/50 text-primary" : "border-border text-muted-foreground",
            )}
            data-setup-link-state={linked ? "linked" : "not-linked"}
          >
            <span
              aria-hidden
              className={cn("size-2 rounded-full", linked ? "bg-primary" : "bg-muted-foreground")}
            />
            {t(linked ? "onb.link.linked" : "onb.link.notLinked")}
          </p>
        }
        actions={
          <StepActions
            onBack={onBack}
            linked={linked}
            skipping={skipping}
            onAskSkip={() => setSkipping(true)}
            onSkip={onSkip}
            onNext={onNext}
          />
        }
        note={
          skipping ? (
            <p
              className="w-full rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground"
              role="note"
            >
              {t(`onb.${kind}.skipNote` as TranslationKey)}
            </p>
          ) : null
        }
      />
      {/* The real connection panel (OpenID / OAuth), the same one as Contas conectadas. */}
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Back / skip (or next, once done) for an optional step, larger than before (owner, 18/12). */
function StepActions({
  onBack,
  linked,
  skipping,
  onAskSkip,
  onSkip,
  onNext,
}: {
  onBack: () => void;
  linked: boolean;
  skipping: boolean;
  onAskSkip: () => void;
  onSkip: () => void;
  onNext: () => void;
}) {
  const t = useT();
  return (
    <>
      <Button size="lg" variant="outline" className="gap-2" onClick={onBack} data-setup-back>
        <ArrowLeft className="size-4" aria-hidden />
        {t("onb.back")}
      </Button>
      {linked ? (
        <Button size="lg" className="gap-2" onClick={onNext} data-setup-next>
          {t("onb.next")}
          <ArrowRight className="size-4" aria-hidden />
        </Button>
      ) : skipping ? (
        <Button size="lg" variant="outline" onClick={onSkip} data-setup-skip-confirm>
          {t("onb.skip.confirm")}
        </Button>
      ) : (
        <Button size="lg" variant="outline" onClick={onAskSkip} data-setup-skip>
          {t("onb.skip")}
        </Button>
      )}
    </>
  );
}

function ExtensionStep({
  env,
  onBack,
  onNext,
  onSkip,
}: {
  env: ReturnType<typeof useMatchImporter>;
  onBack: () => void;
  onNext: () => void;
  onSkip: () => void;
}) {
  const t = useT();
  const [skipping, setSkipping] = useState(false);
  const ready = Boolean(env.companion);
  const [copied, setCopied] = useState(false);
  return (
    <section data-setup-extension={ready ? "detected" : "absent"}>
      <StepIntro
        title={t("onb.ext.title")}
        body={t("onb.ext.body")}
        actions={
          <StepActions
            onBack={onBack}
            linked={ready}
            skipping={skipping}
            onAskSkip={() => setSkipping(true)}
            onSkip={onSkip}
            onNext={onNext}
          />
        }
        note={
          skipping ? (
            <p
              className="w-full rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm text-foreground"
              role="note"
            >
              {t("onb.ext.skipNote")}
            </p>
          ) : null
        }
      />
      {/* Device / browser reality first (mobile, PWA, unsupported browser): same notice as the
          connected-accounts page. Install / "already installed" live only inside the card. */}
      <div className="mt-5 space-y-3">
        <ImporterEnvironmentNotice env={env} />
        {env.deviceType !== "desktop" ? (
          <div
            className="rounded-lg border border-border bg-background/50 p-3 text-sm"
            data-setup-desktop-hint
          >
            <p className="text-foreground">{t("onb.ext.desktopOnly")}</p>
            <Button
              size="sm"
              variant="outline"
              className="mt-2 gap-2"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(`${window.location.origin}/setup`)
                  .then(() => setCopied(true));
              }}
            >
              <Copy className="size-4" aria-hidden />
              {t(copied ? "onb.ext.copied" : "onb.ext.copy")}
            </Button>
          </div>
        ) : null}
        <MatchImporterCard
          env={env}
          large
          onInstallClick={() => emitOnboardingEvent("extension_install_clicked")}
        />
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------------- the 3 matches */

const STATE_TONE: Record<OnboardingMatchState, string> = {
  UPLOAD_PENDING: "border-dashed border-border-strong text-muted-foreground",
  QUEUED: "border-side-ct/50 text-side-ct",
  PROCESSING: "border-side-ct/50 text-side-ct",
  PROCESSED_VALID: "border-primary/60 text-primary",
  IDENTITY_PENDING: "border-warning/60 text-warning",
  INVALID: "border-destructive/50 text-destructive",
  REJECTED: "border-destructive/50 text-destructive",
  FAILED: "border-destructive/50 text-destructive",
};

function MatchesStep({
  data,
  onBack,
  onGo,
  steamLinked,
}: {
  data: ActivationState;
  onBack: () => void;
  /** Mission 2: the "other ways" cards move inside the setup, never to another page. */
  onGo: (s: SetupStep) => void;
  steamLinked: boolean;
}) {
  const t = useT();
  const { intlTag } = useI18n();
  const jobs = useQuery({
    queryKey: ["pipeline", "jobs"],
    queryFn: () => listMyDemoJobs(),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((j) => j.status === "pending" || j.status === "processing")
        ? 4000
        : false,
  });
  const slots = useMemo(() => buildSlots(data, jobs.data ?? []), [data, jobs.data]);
  const states = slots.map((s) => s.state);
  const stage = onboardingStage(data, states);
  const pct = Math.min(100, (data.validMatches / data.required) * 100);
  const counts = useMemo(() => {
    const c: Partial<Record<OnboardingMatchState, number>> = {};
    for (const j of jobs.data ?? []) {
      if (j.supersededByJobId) continue;
      const s = onboardingStateOf(j.status, classifyDemoJob(j).category);
      c[s] = (c[s] ?? 0) + 1;
    }
    return c;
  }, [jobs.data]);
  const shortage = setupShortage(data, counts);

  return (
    <section data-setup-matches={stage}>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-semibold uppercase tracking-wide text-foreground">
            {t("onb.matches.title")}
          </h2>
          <p className="mt-1 text-muted-foreground">{t("onb.matches.subtitle")}</p>
          <p className="mt-2 text-sm text-muted-foreground">{t("onb.matches.why")}</p>
        </div>
        <div
          className="rounded-xl border border-primary/30 bg-background/50 p-4 text-center"
          data-setup-counter
        >
          <p className="font-mono text-4xl font-semibold tabular-nums text-foreground">
            {data.validMatches} <span className="text-muted-foreground">/ {data.required}</span>
          </p>
          <p className="mt-1 font-mono text-xs uppercase tracking-[0.2em] text-primary">
            {t("act.validMatches")}
          </p>
          <span aria-hidden className="mt-3 block h-1.5 overflow-hidden rounded-full bg-muted">
            <span
              className="vgl-grow block h-full rounded-full bg-primary"
              style={{ width: `${pct}%` }}
            />
          </span>
          <p className="mt-2 text-xs text-muted-foreground" data-setup-stage={stage}>
            {t(`act.stage.${stage}` as TranslationKey)}
          </p>
        </div>
      </div>

      <ol className="mt-5 grid gap-3 sm:grid-cols-3" data-setup-slots>
        {slots.map((s, i) => (
          <li
            key={s.key}
            className={cn("rounded-xl border bg-background/40 p-3", STATE_TONE[s.state])}
            data-setup-slot={s.state}
          >
            <p className="font-mono text-xs uppercase tracking-[0.2em]">
              {fill(t("onb.slot"), { n: String(i + 1).padStart(2, "0") })}
            </p>
            <div className="mt-2 flex items-center gap-2">
              {s.map ? (
                <MapTile map={s.map} size="sm" />
              ) : (
                <GameIcon name="map" className="size-5" />
              )}
              <span className="min-w-0 truncate text-sm text-foreground">
                {s.map
                  ? s.map.replace(/^de_/, "").toUpperCase()
                  : (s.fileName ?? t("onb.slot.empty"))}
              </span>
            </div>
            <p className="mt-2 text-xs font-medium">
              {/* Owner, 18/12: a demo that will not count says so plainly (never "under review"
                  as if it might still change). */}
              {NOT_COUNTED_STATES.has(s.state)
                ? t("onb.slot.notCounted" as TranslationKey)
                : t(`act.state.${s.state}` as TranslationKey)}
            </p>
            {s.date ? (
              <p className="text-xs text-muted-foreground">{formatDate(s.date, intlTag)}</p>
            ) : null}
            {s.state === "IDENTITY_PENDING" && s.jobId ? (
              <Link
                to="/upload"
                search={{ identify: s.jobId }}
                className="mt-2 inline-flex min-h-9 items-center text-xs font-medium text-primary underline-offset-2 hover:underline"
                data-setup-identify
              >
                {t("onb.slot.identify")}
              </Link>
            ) : null}
          </li>
        ))}
      </ol>

      {/* Real counters of the player's own jobs (never counted toward activation by the client). */}
      <dl
        className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"
        data-setup-job-counts
      >
        {(["QUEUED", "PROCESSING", "IDENTITY_PENDING"] as const).map((k) =>
          counts[k] ? (
            <div key={k} className="flex gap-1">
              <dt>{t(`act.state.${k}` as TranslationKey)}:</dt>
              <dd className="font-mono text-foreground">{counts[k]}</dd>
            </div>
          ) : null,
        )}
        {shortage.failed ? (
          <div className="flex gap-1">
            <dt>{t("onb.count.notCounted" as TranslationKey)}:</dt>
            <dd className="font-mono text-foreground">{shortage.failed}</dd>
          </div>
        ) : null}
      </dl>
      {!data.activated && shortage.failed > 0 && shortage.need > 0 ? (
        <p
          className="mt-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm font-medium text-foreground"
          role="note"
          data-setup-short={shortage.need}
        >
          {fill(
            t(
              (shortage.failed === 1
                ? "onb.short.failed.one"
                : "onb.short.failed.other") as TranslationKey,
            ),
            { n: shortage.failed },
          )}{" "}
          {fill(
            t(
              (shortage.need === 1
                ? "onb.short.need.one"
                : "onb.short.need.other") as TranslationKey,
            ),
            { n: shortage.need, total: data.required },
          )}
        </p>
      ) : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
        <div className="min-w-0">
          <h3 className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
            {t("imp.manual.title")}
          </h3>
          <MultiDemoUploader />
          <p className="mt-2 text-xs text-muted-foreground">{t("imp.manual.note")}</p>
        </div>
        <aside className="space-y-2 text-sm" data-setup-alternatives>
          <h3 className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground">
            {t("imp.alt.title")}
          </h3>
          <Alt
            onClick={() => onGo(steamLinked ? "extension" : "steam")}
            icon="shield"
            title={t("imp.alt.steam")}
            body={t("imp.alt.steam.body")}
            id="steam"
          />
          <Alt
            onClick={() => onGo("faceit")}
            icon="trend"
            title={t("imp.alt.faceit")}
            body={t("imp.alt.faceit.body")}
            id="faceit"
          />
          <Alt
            onClick={() => onGo("extension")}
            icon="rounds"
            title={t("imp.alt.gc")}
            body={t("imp.alt.gc.body")}
            id="gc"
          />
        </aside>
      </div>
      <StepNav onBack={onBack} primary={null} />
    </section>
  );
}

function Alt({
  onClick,
  icon,
  title,
  body,
  id,
}: {
  onClick: () => void;
  icon: GameIconName;
  title: string;
  body: string;
  id: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      onClick={onClick}
      data-setup-alt={id}
      className="block w-full rounded-lg border border-border bg-background/40 p-3 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="flex items-center gap-2 font-medium text-foreground">
        <GameIcon name={icon} className="size-4 text-primary" />
        {title}
      </span>
      <span className="mt-1 block text-xs text-muted-foreground">{body}</span>
      <span className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-primary">
        {t("onb.alt.go")}
        <ArrowRight className="size-4" aria-hidden />
      </span>
    </button>
  );
}

/* -------------------------------------------------------------------- activation moments */

function AlreadyActive({ data }: { data: ActivationState }) {
  const t = useT();
  const navigate = useNavigate();
  const left = useRedirectCountdown(true, () => void navigate({ to: "/dashboard" }));
  return (
    <section className="py-6 text-center" data-setup-already-active={data.reason}>
      <GameIcon name="shield" className="mx-auto size-10 text-primary" />
      <h2 className="mt-3 font-display text-xl font-semibold uppercase tracking-wide">
        {t("act.active.title")}
      </h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{t("act.active.body")}</p>
      <p
        className="mt-3 text-sm font-medium text-primary"
        aria-live="polite"
        data-setup-redirect={left}
      >
        {fill(t("onb.done.countdown" as TranslationKey), { n: left })}
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Button asChild>
          <Link to="/dashboard">{t("act.goDashboard")}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/support">{t("acad.open")}</Link>
        </Button>
      </div>
    </section>
  );
}
