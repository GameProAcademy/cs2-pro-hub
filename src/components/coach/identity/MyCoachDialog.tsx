/**
 * "Meu Treinador" (coach-identity-v1, Coach Personality 2.0): pick a coach character and a temperament, see a fixed
 * preview (no AI call), save. Works the same in the floating chat and on /coach (one dialog,
 * one query key). The preview is controlled text from the i18n dictionaries, never generated.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, UserRoundCog } from "lucide-react";
import { useState } from "react";

import { CoachPersonaAvatar } from "@/components/coach/identity/CoachPersonaAvatar";
import { COACH_STATE_KEY } from "@/components/coach/coachErrors";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT, type TranslationKey } from "@/i18n";
import type { CoachState } from "@/lib/coach.functions";
import {
  COACH_IDENTITY_ENABLED,
  COACH_PERSONAS,
  COACH_TEMPERAMENT_IDS,
  DEFAULT_TEMPERAMENT,
  personaById,
  type CoachIdentity,
  type CoachPersonaId,
  type CoachTemperamentId,
} from "@/lib/coach/identity/coachIdentity";
import {
  getCoachIdentity,
  resetCoachIdentity,
  saveCoachIdentity,
  type CoachIdentityState,
} from "@/lib/coachIdentity.functions";
import { cn } from "@/lib/utils";

export const COACH_IDENTITY_KEY = ["coach", "identity"] as const;

export function useCoachIdentity() {
  return useQuery({
    queryKey: COACH_IDENTITY_KEY,
    queryFn: () => getCoachIdentity(),
    enabled: COACH_IDENTITY_ENABLED,
    staleTime: 60_000,
  });
}

const tk = (key: string) => key as TranslationKey;
/** "Resposta do {nick}" with the nick kept as written (zonic, sAw, maaRaa) inside uppercase labels. */
export function ReplyOf({ nick }: { nick: string }) {
  const t = useT();
  const [before, after] = t("coachid.replyOf").split("{nick}");
  return (
    <>
      {before}
      <span className="normal-case" data-coach-nick>
        {nick}
      </span>
      {after}
    </>
  );
}

export const temperamentName = (t: (k: TranslationKey) => string, id: CoachTemperamentId) =>
  t(tk(`coachid.temp.${id}.name`));

/**
 * The "Meu Treinador" entry point (hidden when the feature is off or not migrated). Mission 2: it
 * ALWAYS opens the coach selection (characters + temperament); the current coach stays until the
 * new choice is saved. The coach's photo in the chat opens its configuration instead.
 */
export function MyCoachButton({
  variant = "inline",
  className,
}: {
  variant?: "inline" | "sidebar";
  className?: string;
}) {
  const t = useT();
  const identity = useCoachIdentity();
  const [open, setOpen] = useState(false);
  if (!COACH_IDENTITY_ENABLED || identity.data?.available !== true) return null;
  const current = identity.data.identity;
  const button = (
    <Button
      type="button"
      variant="ghost"
      size={variant === "sidebar" ? "default" : "sm"}
      className={cn(
        variant === "sidebar" &&
          "mt-1 w-full justify-start gap-2 text-muted-foreground hover:text-foreground",
        className,
      )}
      onClick={() => setOpen(true)}
      aria-haspopup="dialog"
      data-my-coach-open
    >
      {current ? (
        <CoachPersonaAvatar persona={current.persona} size={variant === "sidebar" ? 20 : 18} />
      ) : (
        <UserRoundCog className={variant === "sidebar" ? "size-4" : "size-3.5"} aria-hidden />
      )}
      <span className={variant === "inline" ? "max-sm:sr-only" : undefined}>
        {t("coachid.title")}
      </span>
    </Button>
  );
  return (
    <>
      {button}
      {open ? (
        <MyCoachDialog
          initial={current}
          onOpenChange={(v) => {
            if (!v) setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}

/** How long the "saved" confirmation stays before the dialog closes by itself. */
const SAVED_CLOSE_DELAY_MS = 900;

export function MyCoachDialog({
  initial,
  onOpenChange,
}: {
  initial: CoachIdentity | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [persona, setPersona] = useState<CoachPersonaId>(initial?.persona ?? "zonic");
  const [temperament, setTemperament] = useState<CoachTemperamentId>(
    initial?.temperament ?? DEFAULT_TEMPERAMENT,
  );
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const nick = personaById(persona).nick;

  const apply = (identity: CoachIdentity | null) => {
    queryClient.setQueryData<CoachIdentityState>(COACH_IDENTITY_KEY, { available: true, identity });
    queryClient.setQueryData<CoachState>(COACH_STATE_KEY, (prev) =>
      prev ? { ...prev, identity } : prev,
    );
  };
  const save = async () => {
    setStatus("saving");
    try {
      const r = await saveCoachIdentity({ data: { persona, temperament } });
      if (!r.ok) throw new Error(r.error ?? "FAILED");
      apply(r.state.identity);
      setStatus("saved");
      // The owner asked for the dialog to close as soon as the save is confirmed; the short pause
      // lets the "saved" confirmation be read first.
      window.setTimeout(() => onOpenChange(false), SAVED_CLOSE_DELAY_MS);
    } catch {
      setStatus("error");
    }
  };
  const reset = async () => {
    setStatus("saving");
    try {
      const r = await resetCoachIdentity();
      if (!r.ok) throw new Error("FAILED");
      apply(null);
      onOpenChange(false);
    } catch {
      setStatus("error");
    }
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-3xl overflow-y-auto p-4 sm:p-6"
        data-my-coach-dialog
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 font-display uppercase tracking-wide">
            <UserRoundCog className="size-5 text-primary" aria-hidden />
            {t("coachid.title")}
          </DialogTitle>
          <DialogDescription>{t("coachid.subtitle")}</DialogDescription>
        </DialogHeader>

        <section aria-labelledby="mycoach-step1" className="space-y-2">
          <h3
            id="mycoach-step1"
            className="font-mono text-xs uppercase tracking-[0.16em] text-primary"
          >
            {t("coachid.step.coach")}
          </h3>
          <div
            role="radiogroup"
            aria-labelledby="mycoach-step1"
            className="grid grid-cols-2 gap-2 sm:grid-cols-4"
            data-my-coach-personas
          >
            {COACH_PERSONAS.map((p) => {
              const on = p.id === persona;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={`${p.nick} — ${t("coachid.inspired").replace("{nick}", p.nick)}`}
                  onClick={() => {
                    setPersona(p.id);
                    setStatus("idle");
                  }}
                  className={cn(
                    "relative flex min-h-11 flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-center sm:flex-row sm:gap-2.5 sm:px-2.5 sm:text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    on
                      ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                      : "border-border bg-elevated/40 hover:border-primary/40",
                  )}
                  data-persona={p.id}
                  data-selected={on ? "true" : undefined}
                >
                  <CoachPersonaAvatar persona={p.id} size={52} rounded="lg" />
                  <span className="w-full min-w-0">
                    <span className="block font-display text-sm font-semibold leading-tight text-foreground sm:truncate">
                      {p.nick}
                    </span>
                    <span className="block text-xs leading-tight text-muted-foreground sm:truncate">
                      {p.realName ?? t("coachid.mascot")}
                    </span>
                  </span>
                  {on ? (
                    <Check
                      className="absolute right-1.5 top-1.5 size-3.5 text-primary"
                      aria-hidden
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="mycoach-step2" className="space-y-2">
          <h3
            id="mycoach-step2"
            className="font-mono text-xs uppercase tracking-[0.16em] text-primary"
          >
            {t("coachid.step.temperament")}
          </h3>
          <div
            role="radiogroup"
            aria-labelledby="mycoach-step2"
            className="grid gap-2 sm:grid-cols-2"
            data-my-coach-temperaments
          >
            {COACH_TEMPERAMENT_IDS.map((id) => {
              const on = id === temperament;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setTemperament(id);
                    setStatus("idle");
                  }}
                  className={cn(
                    "rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                    on
                      ? "border-primary bg-primary/10 ring-1 ring-primary/40"
                      : "border-border bg-elevated/40 hover:border-primary/40",
                  )}
                  data-temperament={id}
                  data-selected={on ? "true" : undefined}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-semibold text-foreground">
                      {temperamentName(t, id)}
                    </span>
                    {on ? <Check className="size-3.5 text-primary" aria-hidden /> : null}
                  </span>
                  <span className="mt-0.5 block font-mono text-xs uppercase tracking-wider text-muted-foreground">
                    {t(tk(`coachid.temp.${id}.traits`))}
                  </span>
                  <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
                    {t(tk(`coachid.temp.${id}.desc`))}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="mycoach-step3" className="space-y-2">
          <h3
            id="mycoach-step3"
            className="font-mono text-xs uppercase tracking-[0.16em] text-primary"
          >
            {t("coachid.step.preview")}
          </h3>
          <div
            className="surface-panel flex gap-3 rounded-lg border border-border p-3"
            data-my-coach-preview={`${persona}:${temperament}`}
            aria-live="polite"
          >
            <CoachPersonaAvatar persona={persona} size={64} rounded="lg" />
            <div className="min-w-0">
              <p className="font-mono text-xs uppercase tracking-[0.16em] text-primary">
                <ReplyOf nick={nick} />
              </p>
              <p className="text-xs text-muted-foreground">
                {t("coachid.inspired").replace("{nick}", nick)} · {temperamentName(t, temperament)}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-foreground">
                “{t(tk(`coachid.temp.${temperament}.preview`))}”
              </p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{t("coachid.previewNote")}</p>
        </section>

        <p
          className="rounded-md border border-border bg-elevated/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
          data-my-coach-disclaimer
        >
          {t("coachid.disclaimer")}
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2">
          {initial ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={status === "saving"}
              onClick={() => void reset()}
              data-my-coach-reset
            >
              {t("coachid.reset")}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
              {t("coachid.close")}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={status === "saving"}
              onClick={() => void save()}
              data-my-coach-save
            >
              {status === "saving" ? t("coachid.saving") : t("coachid.save")}
            </Button>
          </div>
        </div>
        {status === "saved" ? (
          <p role="status" className="text-xs text-success" data-my-coach-saved>
            {t("coachid.saved")}
          </p>
        ) : null}
        {status === "error" ? (
          <p role="alert" className="text-xs text-destructive">
            {t("coachid.error")}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
