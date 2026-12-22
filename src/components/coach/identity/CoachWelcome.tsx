/**
 * Empty chat greeting (floating chat and /coach): the Coach's own icon (the side menu robot) and
 * a small button, both opening "Meu Treinador" (characters + temperament). While the identity
 * feature is unavailable the icon is static and there is no button, so nothing leads nowhere.
 */
import { Bot, UserRoundCog } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/common/States";
import { MyCoachDialog, useCoachIdentity } from "@/components/coach/identity/MyCoachDialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { COACH_IDENTITY_ENABLED } from "@/lib/coach/identity/coachIdentity";
import { cn } from "@/lib/utils";

const TILE =
  "flex size-11 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary";

export function CoachWelcome({ title, description }: { title: string; description: string }) {
  const t = useT();
  const identity = useCoachIdentity();
  const [open, setOpen] = useState(false);
  const available = COACH_IDENTITY_ENABLED && identity.data?.available === true;
  return (
    <>
      <EmptyState
        title={title}
        description={description}
        media={
          available ? (
            <button
              type="button"
              className={cn(
                TILE,
                "transition-colors hover:border-primary/60 hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
              )}
              aria-label={t("coachid.title")}
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
              data-coach-welcome-icon
            >
              <Bot className="size-5" aria-hidden />
            </button>
          ) : (
            <span className={TILE} data-coach-welcome-icon>
              <Bot className="size-5" aria-hidden />
            </span>
          )
        }
        action={
          available ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
              data-coach-welcome-customize
            >
              <UserRoundCog className="size-3.5" aria-hidden />
              {t("coachid.customize")}
            </Button>
          ) : undefined
        }
      />
      {available && open ? (
        <MyCoachDialog
          initial={identity.data?.identity ?? null}
          onOpenChange={(v) => {
            if (!v) setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
