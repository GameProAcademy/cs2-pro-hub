import { ExternalLink } from "lucide-react";

import { ChartCard } from "@/components/common/ChartCard";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { GAMEPRO_ID_ISSUER } from "@/lib/gameproId/config";
import { cn } from "@/lib/utils";

/**
 * Password = GamePro ID password: one account and one password for every GamePro product (owner
 * decision, 2026-12-19). It is changed only at id.gamepro.gg, which also ends the other sessions
 * and tells every product (back-channel logout). Nothing about the password is handled here.
 */
export function PasswordCard({ className }: { className?: string } = {}) {
  const t = useT();
  const securityUrl = new URL("/account/security", GAMEPRO_ID_ISSUER).toString();
  return (
    <ChartCard title={t("security.title")} showDemoTag={false} className={cn("h-full", className)}>
      <div className="space-y-3" data-gamepro-id-password>
        <p className="text-sm text-muted-foreground">{t("login.gameproId.passwordHere")}</p>
        <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal">
          <a href={securityUrl} target="_blank" rel="noopener noreferrer">
            {t("login.gameproId.manage")}
            <ExternalLink className="size-4" aria-hidden />
          </a>
        </Button>
      </div>
    </ChartCard>
  );
}
