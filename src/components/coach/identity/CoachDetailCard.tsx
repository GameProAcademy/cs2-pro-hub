/**
 * Missão 3 (Frente 1.2) — the coach's detail card. It opens ONLY from the coach avatar next to a
 * reply (never from the header, the "Meu Treinador" button or the sidebar) and shows the identity
 * the reply was WRITTEN with: portrait, name, temperament with its description, and personality.
 * Read-only: changing the coach stays in "Meu Treinador".
 */
import { Bot } from "lucide-react";
import type { ReactNode } from "react";

import { CoachPersonaAvatar } from "@/components/coach/identity/CoachPersonaAvatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT, type TranslationKey } from "@/i18n";
import { personaById, type CoachIdentity } from "@/lib/coach/identity/coachIdentity";

const tk = (key: string) => key as TranslationKey;

export function CoachDetailCard({
  identity,
  children,
}: {
  /** The identity stored on the reply; null for the default coach (no character). */
  identity: CoachIdentity | null;
  /** The avatar button (the only trigger). */
  children: ReactNode;
}) {
  const t = useT();
  const persona = identity ? personaById(identity.persona) : null;
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        align="start"
        side="right"
        collisionPadding={12}
        className="w-[min(20rem,calc(100vw-2rem))] overflow-hidden p-0"
        data-coach-detail-card
      >
        <div className="relative border-b border-border bg-gradient-to-br from-primary/15 via-transparent to-transparent p-4">
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-primary">
            {t(tk("m3.coach.cardTitle"))}
          </p>
          <div className="mt-3 flex items-center gap-3">
            {persona ? (
              <CoachPersonaAvatar
                persona={persona.id}
                size={64}
                rounded="xl"
                alt={t("coachid.portraitAlt").replace("{nick}", persona.nick)}
              />
            ) : (
              <span className="flex size-16 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
                <Bot className="size-7" aria-hidden />
              </span>
            )}
            <div className="min-w-0">
              <p
                className="truncate font-display text-lg font-semibold leading-tight"
                data-coach-detail-name
              >
                {persona ? persona.nick : t("real.aicoach.aiLabel")}
              </p>
              {persona ? (
                <p className="text-xs text-muted-foreground">
                  {persona.kind === "mascot"
                    ? t("coachid.mascot")
                    : t("coachid.inspired").replace("{nick}", persona.nick)}
                </p>
              ) : null}
            </div>
          </div>
        </div>
        {identity ? (
          <dl className="space-y-3 p-4 text-sm">
            <div data-coach-detail-temperament>
              <dt className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                {t(tk("m3.coach.temperament"))}
              </dt>
              <dd className="mt-0.5 font-semibold">
                {t(tk(`coachid.temp.${identity.temperament}.name`))}
              </dd>
              <dd className="mt-1 leading-relaxed text-muted-foreground">
                {t(tk(`coachid.temp.${identity.temperament}.desc`))}
              </dd>
            </div>
            <div data-coach-detail-personality>
              <dt className="font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                {t(tk("m3.coach.personality"))}
              </dt>
              <dd className="mt-0.5">{t(tk(`coachid.temp.${identity.temperament}.traits`))}</dd>
            </div>
            <p className="border-t border-border pt-3 text-xs text-muted-foreground">
              {t(tk("m3.coach.cardNote"))}
            </p>
          </dl>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">{t(tk("m3.coach.noIdentity"))}</p>
        )}
      </PopoverContent>
    </Popover>
  );
}
