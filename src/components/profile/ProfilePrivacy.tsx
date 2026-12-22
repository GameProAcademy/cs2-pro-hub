/**
 * Profile Experience 2.0 — privacy: the overview's two-line summary and the plain list of what the
 * public profile shows. The list mirrors the server whitelist (`PublicProfile` in
 * lib/publicProfile/publicProfile.ts; a test keeps both in step); hiding is done there, not here.
 */
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Check, EyeOff } from "lucide-react";

import { ChartCard } from "@/components/common/ChartCard";
import { MARKETING_CONSENT_KEY } from "@/components/profile/MarketingConsentCard";
import { usePublicProfileSetting } from "@/components/profile/PublicProfileToggle";
import { useT, type TranslationKey } from "@/i18n";
import { getMyMarketingConsent } from "@/lib/marketing/marketing.functions";
import { cn } from "@/lib/utils";

export const PUBLIC_ITEMS = [
  "pf2.privacy.see.identity",
  "pf2.privacy.see.game",
  "pf2.privacy.see.team",
  "pf2.privacy.see.accounts",
  "pf2.privacy.see.stats",
] as const satisfies readonly TranslationKey[];

export const PRIVATE_ITEMS = [
  "pf2.privacy.hide.email",
  "pf2.privacy.hide.ids",
  "pf2.privacy.hide.goals",
  "pf2.privacy.hide.nicks",
  "pf2.privacy.hide.billing",
  "pf2.privacy.hide.coach",
] as const satisfies readonly TranslationKey[];

export function PrivacySummaryCard() {
  const t = useT();
  const { q, isPublic } = usePublicProfileSetting();
  const mail = useQuery({
    queryKey: MARKETING_CONSENT_KEY,
    queryFn: () => getMyMarketingConsent(),
  });
  const m = mail.data;
  const undecided = Boolean(m && !m.granted && !m.grantedAt && !m.revokedAt);
  const row = (label: string, value: string | null, on: boolean, key: string) => (
    <div className="flex items-center justify-between gap-3 py-2 text-sm" data-privacy-row={key}>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("font-medium", on ? "text-primary" : "text-foreground")}>{value ?? "—"}</dd>
    </div>
  );
  return (
    <ChartCard title={t("pf2.privacy.summary")} showDemoTag={false}>
      <dl className="-my-2 divide-y divide-border/60">
        {row(
          t("pf2.privacy.public"),
          q.data ? t(isPublic ? "pf2.privacy.on" : "pf2.privacy.off") : null,
          isPublic,
          "public",
        )}
        {row(
          t("pf2.privacy.email"),
          m
            ? t(
                undecided
                  ? "pf2.privacy.undecided"
                  : m.granted
                    ? "pf2.privacy.on"
                    : "pf2.privacy.off",
              )
            : null,
          m?.granted === true,
          "email",
        )}
      </dl>
      <Link
        to="/profile"
        search={{ tab: "privacy" }}
        className="mt-4 inline-flex min-h-10 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline"
        data-overview-privacy
      >
        {t("pf2.privacy.manage")}
      </Link>
    </ChartCard>
  );
}

export function PublicVisibilityCard() {
  const t = useT();
  return (
    <ChartCard
      title={t("pf2.privacy.whatTitle")}
      subtitle={t("pf2.privacy.whatDesc")}
      showDemoTag={false}
    >
      <div className="grid gap-6 sm:grid-cols-2" data-public-visibility>
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t("pf2.privacy.visible")}</h3>
          <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
            {PUBLIC_ITEMS.map((k) => (
              <li key={k} className="flex items-start gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold text-foreground">{t("pf2.privacy.hidden")}</h3>
          <ul className="mt-3 space-y-2.5 text-sm text-muted-foreground">
            {PRIVATE_ITEMS.map((k) => (
              <li key={k} className="flex items-start gap-2">
                <EyeOff className="mt-0.5 size-4 shrink-0" aria-hidden />
                {t(k)}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </ChartCard>
  );
}
