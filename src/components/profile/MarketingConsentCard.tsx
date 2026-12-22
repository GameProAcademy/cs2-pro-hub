/**
 * Missão 3 (F4) — the player's own marketing e-mail consent (revocable at any time). The text
 * shown is the versioned consent text; turning it on or off records a new event server-side.
 *
 * 2026-12-10 (owner's decision): a player who never decided sees the option ON. That visual default
 * is NOT a consent: nothing is recorded until the player confirms it (or turns it off). Recorded
 * decisions are shown as they are, with their date.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { getMyMarketingConsent, setMyMarketingConsent } from "@/lib/marketing/marketing.functions";

export const MARKETING_CONSENT_KEY = ["marketing", "consent"] as const;
const tk = (k: string) => k as TranslationKey;

export function MarketingConsentCard() {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: MARKETING_CONSENT_KEY, queryFn: () => getMyMarketingConsent() });
  const m = useMutation({
    mutationFn: (granted: boolean) => setMyMarketingConsent({ data: { granted } }),
    onSuccess: (next) => qc.setQueryData(MARKETING_CONSENT_KEY, next),
  });
  // no grant and no revocation on record → the player never decided
  const undecided = Boolean(q.data && !q.data.granted && !q.data.grantedAt && !q.data.revokedAt);
  const granted = m.isPending ? m.variables === true : undecided || q.data?.granted === true;
  const since = q.data?.granted ? q.data.grantedAt : q.data?.revokedAt;
  return (
    <section className="surface-panel rounded-xl border border-border p-4" data-marketing-card>
      <label className="flex items-start justify-between gap-4">
        <span className="min-w-0">
          <span className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide">
            <Mail className="size-4 text-primary" aria-hidden />
            {t(tk("m3.marketing.title"))}
          </span>
          <span className="mt-1 block text-sm text-muted-foreground">
            {t(tk("m3.marketing.consent"))}
          </span>
          {undecided && !m.isPending ? (
            <span className="mt-2 flex flex-wrap items-center gap-2" data-marketing-undecided>
              <span className="text-xs text-muted-foreground">{t(tk("m3.marketing.pending"))}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  m.mutate(true);
                }}
                className="inline-flex min-h-8 items-center rounded-md border border-primary px-3 text-xs font-semibold text-primary hover:bg-primary/10"
                data-marketing-confirm
              >
                {t(tk("m3.marketing.confirm"))}
              </button>
            </span>
          ) : null}
          {since ? (
            <span className="mt-1 block text-xs text-muted-foreground">
              {t(tk(granted ? "m3.marketing.since" : "m3.marketing.revokedSince"))}{" "}
              {new Intl.DateTimeFormat(intlTag, { dateStyle: "medium" }).format(new Date(since))}
            </span>
          ) : null}
        </span>
        <Switch
          checked={granted}
          disabled={!q.data || m.isPending}
          onCheckedChange={(v) => m.mutate(v)}
          aria-label={t(tk("m3.marketing.title"))}
        />
      </label>
      <p className="mt-3 border-t border-border/60 pt-3 text-xs text-muted-foreground">
        {t("pf2.privacy.emailNote")}
      </p>
      {m.isError ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t(tk("m3.marketing.error"))}
        </p>
      ) : null}
    </section>
  );
}
