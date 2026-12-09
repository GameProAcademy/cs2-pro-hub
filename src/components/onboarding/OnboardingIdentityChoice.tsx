/**
 * Missão 3 (Frente 6) — "Quem é você nesta demo?" inside the onboarding overlay. Same server
 * actions and rules as the /upload identification (getDemoIdentity, declareDemoPlayer,
 * decideAutomaticDemoPlayer; shared pure helpers), but built for the new player's first demos:
 *   - the choice is mandatory: no "Deixar para depois", nothing to dismiss (the overlay is modal);
 *   - a server suggestion is asked as "is this you?", never attached without the player's yes;
 *   - `forceList` skips straight to the full list ("Não, quero escolher outro").
 * The frozen /upload component (DemoPlayerIdentity.tsx) is not touched.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";

import {
  deriveIdentityUiState,
  identityDialogBody,
  identityErrorKey,
} from "@/components/pipeline/DemoPlayerIdentity";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { fill } from "@/lib/format";
import {
  declareDemoPlayer,
  decideAutomaticDemoPlayer,
  getDemoIdentity,
  type DeclareResult,
} from "@/lib/pipeline-identity.functions";
import { cn } from "@/lib/utils";

export function OnboardingIdentityChoice({
  jobId,
  forceList = false,
  onAttached,
}: {
  jobId: string;
  forceList?: boolean;
  /** The chosen player's nickname once the declaration attached (or the Steam match confirmed). */
  onAttached?: ((nickname: string | null) => void) | undefined;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(forceList);
  const [manualMode, setManualMode] = useState(false);
  const [result, setResult] = useState<DeclareResult | null>(null);

  const identity = useQuery({
    queryKey: ["pipeline", "identity", jobId],
    queryFn: () => getDemoIdentity({ data: { jobId } }),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["pipeline", "jobs"] });
    void queryClient.invalidateQueries({ queryKey: ["pipeline", "identity", jobId] });
  };
  const declare = useMutation({
    mutationFn: (participantKey: string) => declareDemoPlayer({ data: { jobId, participantKey } }),
    onSuccess: (declared, participantKey) => {
      setResult(declared);
      if (declared.state === "attached") {
        const chosen = identity.data?.participants.find((p) => p.participantKey === participantKey);
        onAttached?.(chosen?.nickname ?? null);
      }
      refresh();
    },
  });
  const decision = useMutation({
    mutationFn: (action: "confirm" | "reject") =>
      decideAutomaticDemoPlayer({ data: { jobId, action } }),
    onSuccess: (value) => {
      if (value.action === "reject") setManualMode(true);
      else onAttached?.(identity.data?.observedNickname ?? null);
      refresh();
    },
  });

  if (identity.isPending)
    return <div className="h-24 animate-pulse rounded-lg bg-muted/30" aria-busy="true" />;
  const data = identity.data;
  const uiState = deriveIdentityUiState(data, {
    loading: false,
    error: identity.isError,
    manualMode,
  });
  const participants = data?.participants ?? [];
  const suggestion = data?.suggestion ?? null;
  const attached = result?.state === "attached";
  const body = identityDialogBody({
    askSuggestion: suggestion !== null && !showAll && !result && uiState !== "automatic_review",
    attached,
    participants: participants.length,
  });

  return (
    <div className="space-y-3 text-left" data-onboarding-identity>
      <p className="font-semibold text-foreground">{t("pipeline.identify.title")}</p>
      {uiState === "automatic_review" && !manualMode ? (
        <div className="space-y-3">
          <div className="flex gap-3 rounded-lg border border-success/30 bg-success/8 p-3">
            <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden />
            <div>
              <p className="font-semibold text-foreground">
                {data?.observedNickname ?? t("pipeline.history.unavailable")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("pipeline.identify.steamMatch")}
              </p>
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="min-h-11"
              disabled={decision.isPending}
              onClick={() => decision.mutate("confirm")}
            >
              {t("pipeline.identify.continue")}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={decision.isPending}
              onClick={() => decision.mutate("reject")}
            >
              {t("pipeline.identify.notMe")}
            </Button>
          </div>
        </div>
      ) : body === "result_only" ? null : body === "suggestion" && suggestion ? (
        <div className="space-y-3 rounded-lg border border-primary/30 bg-primary/8 p-3">
          <p className="font-semibold text-foreground">
            {t("pipeline.identify.suggestion").replace(
              "{nickname}",
              suggestion.nickname ?? t("pipeline.identify.unnamedSuggested"),
            )}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              className="min-h-11"
              disabled={declare.isPending}
              onClick={() => declare.mutate(suggestion.participantKey)}
            >
              {t("pipeline.identify.selectCta")}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={declare.isPending}
              onClick={() => setShowAll(true)}
            >
              {t("pipeline.identify.showAll")}
            </Button>
          </div>
        </div>
      ) : body === "list" ? (
        <fieldset className="space-y-2" data-identity-list>
          <legend className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            {t("pipeline.identify.selectLabel")}
          </legend>
          <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
            {participants.map((participant, index) => (
              <label
                key={participant.participantKey}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring",
                  selected === participant.participantKey
                    ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                    : "border-border bg-background/40 hover:border-primary/30",
                )}
              >
                <input
                  type="radio"
                  name={`onb-player-${jobId}`}
                  value={String(index)}
                  checked={selected === participant.participantKey}
                  onChange={() => setSelected(participant.participantKey)}
                  className="size-4 shrink-0 accent-primary"
                />
                <span className="min-w-0">
                  <span className="block break-words font-medium text-foreground">
                    {participant.nickname ?? fill(t("pipeline.identify.unnamed"), { n: index + 1 })}
                  </span>
                  {participant.team ? (
                    <span className="block text-xs text-muted-foreground">{participant.team}</span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
          <Button
            className="min-h-11 w-full sm:w-auto"
            disabled={!selected || declare.isPending || attached}
            onClick={() => selected && declare.mutate(selected)}
            data-onboarding-identity-confirm
          >
            {t("pipeline.identify.selectCta")}
          </Button>
        </fieldset>
      ) : (
        <p className="rounded-md border border-border bg-background/40 px-3 py-2.5 text-xs text-muted-foreground">
          {t("pipeline.identify.empty")}
        </p>
      )}
      {declare.isPending || decision.isPending ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status">
          <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
          {t("common.loading")}
        </p>
      ) : null}
      {declare.isError || decision.isError ? (
        <p role="alert" className="text-xs text-destructive">
          {t(identityErrorKey(declare.error ?? decision.error))}
        </p>
      ) : null}
      {result ? (
        <p
          role="status"
          className={cn(
            "flex items-start gap-2 rounded-md border px-3 py-2 text-xs",
            attached
              ? "border-success/30 bg-success/8 text-success"
              : "border-destructive/30 bg-destructive/8 text-destructive",
          )}
        >
          {attached ? <CheckCircle2 className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : null}
          {attached
            ? t("pipeline.identify.reprocessing")
            : result.state === "conflict"
              ? t("pipeline.identify.conflict")
              : t("pipeline.identify.notFound")}
        </p>
      ) : null}
    </div>
  );
}
