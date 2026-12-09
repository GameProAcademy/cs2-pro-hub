/**
 * Missão 3 (F4) — the player's own marketing e-mail consent (revocable at any time). The text
 * shown is the versioned consent text; turning it on or off records a new event server-side.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";

import { Switch } from "@/components/ui/switch";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { getMyMarketingConsent, setMyMarketingConsent } from "@/lib/marketing/marketing.functions";

const KEY = ["marketing", "consent"] as const;
const tk = (k: string) => k as TranslationKey;

export function MarketingConsentCard() {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: () => getMyMarketingConsent() });
  const m = useMutation({
    mutationFn: (granted: boolean) => setMyMarketingConsent({ data: { granted } }),
    onSuccess: (next) => qc.setQueryData(KEY, next),
  });
  const granted = m.isPending ? m.variables === true : q.data?.granted === true;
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
      {m.isError ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t(tk("m3.marketing.error"))}
        </p>
      ) : null}
    </section>
  );
}
