/**
 * Coach Personality 2.0 — identity popover. Clicking a coach portrait (a reply's avatar, or the
 * "Meu Treinador" button) shows the identity: large illustration, nick, temperament, the AI label
 * and a compact "Trocar treinador" that opens the existing "Meu Treinador" dialog (no second
 * settings screen). For a reply it shows the identity that reply was WRITTEN with (its stored
 * tag); for the button it shows the saved configuration. Radix Popover: closes on outside click,
 * Esc and focus loss, flips/shifts to stay on screen on mobile.
 */
import { useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";

import { CoachPersonaAvatar } from "@/components/coach/identity/CoachPersonaAvatar";
import {
  MyCoachDialog,
  temperamentName,
  useCoachIdentity,
} from "@/components/coach/identity/MyCoachDialog";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT, type TranslationKey } from "@/i18n";
import { personaById, type CoachIdentity } from "@/lib/coach/identity/coachIdentity";

export function CoachIdentityPopover({
  identity,
  source,
  children,
}: {
  identity: CoachIdentity;
  /** "message": identity a reply was written with. "current": the saved configuration. */
  source: "message" | "current";
  /** The trigger (rendered asChild): a button. */
  children: ReactNode;
}) {
  const t = useT();
  const current = useCoachIdentity().data?.identity ?? null;
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState(false);
  const p = personaById(identity.persona);
  const isCurrent =
    source === "current" ||
    (current?.persona === identity.persona && current?.temperament === identity.temperament);
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{children}</PopoverTrigger>
        <PopoverContent
          align="start"
          side="bottom"
          sideOffset={8}
          collisionPadding={12}
          className="w-[min(18rem,calc(100vw-1.5rem))] overflow-hidden border-border bg-card p-0 shadow-xl"
          data-coach-identity-popover={`${identity.persona}:${identity.temperament}`}
          data-popover-source={source}
        >
          <div
            className="relative flex justify-center px-4 pb-3 pt-4"
            style={{
              background: `radial-gradient(120% 80% at 50% 0%, hsl(${p.avatar.hue} 80% 50% / 0.22), transparent 70%)`,
            }}
          >
            <CoachPersonaAvatar
              persona={identity.persona}
              size={168}
              rounded="xl"
              alt={t("coachid.portraitAlt").replace("{nick}", p.nick)}
              className="shadow-lg"
            />
          </div>
          <div className="space-y-2 border-t border-border px-4 pb-4 pt-3">
            <div className="flex items-start justify-between gap-2">
              <p
                className="font-display text-lg font-semibold leading-tight text-foreground"
                data-popover-nick
              >
                {p.nick}
              </p>
              <span
                className="shrink-0 rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 font-mono text-xs uppercase tracking-wider text-primary"
                data-popover-state={isCurrent ? "current" : "history"}
              >
                {isCurrent ? t("coachid.currentLabel") : t("coachid.usedHere")}
              </span>
            </div>
            <p className="text-sm text-foreground" data-popover-temperament={identity.temperament}>
              <span className="text-muted-foreground">{t("coachid.temperamentLabel")}: </span>
              <strong>{temperamentName(t, identity.temperament)}</strong>
            </p>
            <p className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              {t(`coachid.temp.${identity.temperament}.traits` as TranslationKey)}
            </p>
            <p className="text-xs text-muted-foreground" data-popover-ai-label>
              {t("coachid.inspired").replace("{nick}", p.nick)}
            </p>
            <div className="flex justify-end pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 px-2.5 text-xs"
                onClick={() => {
                  setOpen(false);
                  setDialog(true);
                }}
                data-popover-change
              >
                <RefreshCw className="size-3.5" aria-hidden />
                {t("coachid.change")}
              </Button>
            </div>
          </div>
        </PopoverContent>
      </Popover>
      {dialog ? (
        <MyCoachDialog
          initial={current}
          onOpenChange={(v) => {
            if (!v) setDialog(false);
          }}
        />
      ) : null}
    </>
  );
}
