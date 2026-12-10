/**
 * Missão 3 (F4) — Sender panel (admin master): provider state (not_configured without the
 * SENDER_API_TOKEN secret), the five language groups, consent counts and the sync queue.
 * Only counts are shown — never subscriber e-mails.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Mail } from "lucide-react";

import { AdminPanel, KpiTile } from "@/components/admin/AdminKit";
import { Button } from "@/components/ui/button";
import { useT, type TranslationKey } from "@/i18n";
import { adminMarketingAction, adminMarketingStatus } from "@/lib/marketing/marketing.functions";
import { MARKETING_GROUP_TITLES, MARKETING_LOCALES } from "@/lib/marketing/provider";

const tk = (k: string) => k as TranslationKey;

export function MarketingPanel() {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "marketing"], queryFn: () => adminMarketingStatus() });
  const act = useMutation({
    mutationFn: (action: "ensure_groups" | "sync_now") =>
      adminMarketingAction({ data: { action } }),
    onSettled: () => void qc.invalidateQueries({ queryKey: ["admin", "marketing"] }),
  });
  const d = q.data;
  const configured = d?.state === "ok";
  return (
    <AdminPanel title={t(tk("m3.marketing.admin.title"))} icon={Mail} data-marketing-panel>
      <p className="text-sm" data-marketing-state={d?.state ?? "loading"}>
        {d
          ? configured
            ? t(tk("m3.marketing.admin.ok"))
            : d.state === "invalid_token"
              ? t(tk("m3.marketing.admin.invalidToken"))
              : d.state === "unreachable"
                ? t(tk("m3.marketing.admin.unreachable"))
                : t(tk("m3.marketing.admin.notConfigured"))
          : "…"}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <KpiTile
          icon={Mail}
          tone="success"
          label={t(tk("m3.marketing.admin.granted"))}
          value={d?.overview.granted ?? "—"}
        />
        <KpiTile
          icon={Mail}
          label={t(tk("m3.marketing.admin.revoked"))}
          value={d?.overview.revoked ?? "—"}
        />
        <KpiTile
          icon={Mail}
          tone={d && d.overview.pending > 0 ? "warning" : "neutral"}
          label={t(tk("m3.marketing.admin.pending"))}
          value={d?.overview.pending ?? "—"}
        />
        <KpiTile
          icon={Mail}
          tone={d && d.overview.failed > 0 ? "destructive" : "neutral"}
          label={t(tk("m3.marketing.admin.failed"))}
          value={d?.overview.failed ?? "—"}
        />
      </div>
      <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2" data-marketing-groups>
        {MARKETING_LOCALES.map((l) => (
          <li key={l} className="flex justify-between gap-2 rounded border border-border px-2 py-1">
            <span>{MARKETING_GROUP_TITLES[l]}</span>
            <span className="font-mono text-xs text-muted-foreground">
              {d?.overview.byLocale[l] ?? 0}
              {d?.groups
                ? d.groups[l]
                  ? " · ✓"
                  : ` · ${t(tk("m3.marketing.admin.groupMissing"))}`
                : ""}
            </span>
          </li>
        ))}
      </ul>
      {configured ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={act.isPending}
            onClick={() => act.mutate("ensure_groups")}
          >
            {t(tk("m3.marketing.admin.ensureGroups"))}
          </Button>
          <Button size="sm" disabled={act.isPending} onClick={() => act.mutate("sync_now")}>
            {t(tk("m3.marketing.admin.syncNow"))}
          </Button>
        </div>
      ) : null}
    </AdminPanel>
  );
}
