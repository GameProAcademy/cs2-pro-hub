/** Profile Experience 2.0 — the GamePro ID (where the account itself lives) and support. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ExternalLink, LifeBuoy } from "lucide-react";

import { ChartCard } from "@/components/common/ChartCard";
import { PUBLIC_PROFILE_SETTINGS_KEY } from "@/components/profile/PublicProfileToggle";
import { Button } from "@/components/ui/button";
import { useI18n, useT } from "@/i18n";
import { GAMEPRO_ID_ISSUER } from "@/lib/gameproId/config";
import { getMyPublicProfileSettings } from "@/lib/publicProfile.functions";

export function GameProIdCard({ email }: { email: string | null }) {
  const { t, locale } = useI18n();
  // Same query as the public profile card: the public id IS the GamePro ID.
  const q = useQuery({
    queryKey: PUBLIC_PROFILE_SETTINGS_KEY,
    queryFn: () => getMyPublicProfileSettings(),
  });
  const url = new URL("/account", GAMEPRO_ID_ISSUER);
  url.searchParams.set("lang", locale);
  return (
    <ChartCard
      title={t("pf2.id.title")}
      subtitle={t("pf2.id.desc")}
      showDemoTag={false}
      className="h-full"
    >
      <dl className="mb-4 divide-y divide-border/60 text-sm">
        <div className="flex justify-between gap-4 py-2">
          <dt className="text-muted-foreground">{t("pf2.id.yourId")}</dt>
          <dd className="font-mono font-semibold text-foreground" data-gamepro-id>
            {q.data?.publicId ?? "—"}
          </dd>
        </div>
        <div className="flex justify-between gap-4 py-2">
          <dt className="shrink-0 text-muted-foreground">{t("profile.field.email")}</dt>
          <dd className="min-w-0 break-all text-right text-foreground">{email ?? "—"}</dd>
        </div>
      </dl>
      <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal">
        <a href={url.toString()} target="_blank" rel="noopener noreferrer">
          {t("pf2.id.open")}
          <ExternalLink className="size-4" aria-hidden />
        </a>
      </Button>
    </ChartCard>
  );
}

export function SupportCard() {
  const t = useT();
  return (
    <ChartCard
      title={t("pf2.support.title")}
      subtitle={t("pf2.support.desc")}
      showDemoTag={false}
      className="h-full"
    >
      <Button asChild variant="outline" className="min-h-11">
        <Link to="/support" data-profile-support>
          <LifeBuoy className="size-4" aria-hidden />
          {t("pf2.support.open")}
        </Link>
      </Button>
    </ChartCard>
  );
}
