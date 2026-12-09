/**
 * Missão 3 (Frente 3) — Command Center additions:
 *  - pending-actions banner: rendered ONLY when something is waiting, each item links to the
 *    screen that resolves it;
 *  - team numbers (admin_command_center_teams);
 *  - administrator e-mail alerts: recipient (seeded ia@gamepro.academy) and on/off, audited.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Mail,
  Send,
  Shield,
  ShieldAlert,
  Upload,
  Users,
} from "lucide-react";
import { useState } from "react";

import { AdminPanel, KpiTile } from "@/components/admin/AdminKit";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import {
  getAdminAlertSettings,
  getCommandCenterTeams,
  setAdminAlertSettings,
  type AdminAlertSettings,
} from "@/lib/admin/adminCommandCenter.functions";

const tk = (k: string) => k as TranslationKey;
export const CC_TEAMS_KEY = ["admin", "cc-teams"] as const;

export interface PendingAction {
  id: string;
  count: number;
  label: string;
  to: "/admin/teams" | "/admin/support" | "/admin/pipeline" | "/admin/users";
}

/** Pure: the pending actions to show (never an item with count 0). */
export function pendingActions(
  teams: { pendingRequests: number; problemReports24h: number } | null | undefined,
  label: (key: string, n: number) => string,
): PendingAction[] {
  if (!teams) return [];
  const out: PendingAction[] = [];
  if (teams.pendingRequests > 0)
    out.push({
      id: "team-requests",
      count: teams.pendingRequests,
      label: label("m3.cc.pending.teamRequests", teams.pendingRequests),
      to: "/admin/teams",
    });
  if (teams.problemReports24h > 0)
    out.push({
      id: "problem-reports",
      count: teams.problemReports24h,
      label: label("m3.cc.pending.reports", teams.problemReports24h),
      to: "/admin/support",
    });
  return out;
}

export function PendingActionsBanner() {
  const t = useT();
  const q = useQuery({ queryKey: CC_TEAMS_KEY, queryFn: () => getCommandCenterTeams() });
  const items = pendingActions(q.data, (k, n) => t(tk(k)).replace("{n}", String(n)));
  if (!items.length) return null;
  return (
    <section
      role="status"
      className="rounded-xl border border-warning/50 bg-warning/10 p-4"
      data-cc-pending
    >
      <p className="flex items-center gap-2 font-display text-sm font-semibold uppercase tracking-wide text-foreground">
        <AlertTriangle className="size-4 text-warning" aria-hidden />
        {t(tk("m3.cc.pending.title"))}
      </p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {items.map((a) => (
          <li key={a.id}>
            <Link
              to={a.to}
              className="inline-flex min-h-9 items-center gap-2 rounded-md border border-warning/50 bg-background/60 px-3 text-sm font-semibold text-foreground hover:border-warning"
              data-cc-pending-item={a.id}
            >
              {a.label}
              <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function CommandCenterTeams() {
  const t = useT();
  const { intlTag } = useI18n();
  const q = useQuery({ queryKey: CC_TEAMS_KEY, queryFn: () => getCommandCenterTeams() });
  const d = q.data;
  const v = (n: number | undefined) => (d ? n : "—");
  return (
    <AdminPanel title={t(tk("m3.cc.teams.title"))} icon={Shield} data-cc-teams>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Link to="/admin/teams" className="block">
          <KpiTile
            icon={Shield}
            tone="success"
            label={t(tk("m3.cc.teams.active"))}
            value={v(d?.active)}
          />
        </Link>
        <Link to="/admin/teams" className="block">
          <KpiTile
            icon={BellRing}
            tone={d && d.pendingRequests > 0 ? "warning" : "neutral"}
            label={t(tk("m3.cc.teams.pending"))}
            value={v(d?.pendingRequests)}
            hint={
              d?.oldestPendingAt
                ? new Intl.DateTimeFormat(intlTag, {
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(new Date(d.oldestPendingAt))
                : undefined
            }
          />
        </Link>
        <Link to="/admin/teams" className="block">
          <KpiTile
            icon={ShieldAlert}
            tone={d && d.suspended > 0 ? "destructive" : "neutral"}
            label={t(tk("m3.cc.teams.suspended"))}
            value={v(d?.suspended)}
          />
        </Link>
        <KpiTile icon={Users} label={t(tk("m3.cc.teams.members"))} value={v(d?.members)} />
        <KpiTile
          icon={Upload}
          tone="context"
          label={t(tk("m3.cc.teams.demos7d"))}
          value={v(d?.teamDemos7d)}
        />
        <KpiTile icon={Send} label={t(tk("m3.cc.teams.projected7d"))} value={v(d?.projected7d)} />
      </div>
    </AdminPanel>
  );
}

export function AdminAlertSettingsCard() {
  const t = useT();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "alert-settings"],
    queryFn: () => getAdminAlertSettings(),
  });
  const [draft, setDraft] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (v: { recipient: string; enabled: boolean }) => setAdminAlertSettings({ data: v }),
    onSuccess: (next: AdminAlertSettings) => {
      qc.setQueryData(["admin", "alert-settings"], next);
      setDraft(null);
    },
  });
  const s = q.data;
  const recipient = draft ?? s?.recipient ?? "";
  const valid = /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(recipient.trim());
  return (
    <AdminPanel title={t(tk("m3.cc.alerts.title"))} icon={Mail} data-cc-alerts>
      <p className="text-sm text-muted-foreground">{t(tk("m3.cc.alerts.body"))}</p>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="block flex-1 space-y-1 text-sm">
          <span className="font-medium text-foreground">{t(tk("m3.cc.alerts.recipient"))}</span>
          <input
            type="email"
            className="h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
            value={recipient}
            disabled={!s || save.isPending}
            onChange={(e) => setDraft(e.target.value)}
            aria-invalid={!valid}
            data-cc-alert-recipient
          />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={s?.enabled === true}
            disabled={!s || save.isPending}
            onCheckedChange={(enabled) => save.mutate({ recipient: s!.recipient, enabled })}
            aria-label={t(tk("m3.cc.alerts.enabled"))}
          />
          {t(tk("m3.cc.alerts.enabled"))}
        </label>
        <Button
          disabled={!s || !valid || draft === null || save.isPending}
          onClick={() => save.mutate({ recipient: recipient.trim(), enabled: s!.enabled })}
        >
          {t(tk("m3.cc.alerts.save"))}
        </Button>
      </div>
      {save.isError ? (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {t("admin.error.generic")}
        </p>
      ) : null}
    </AdminPanel>
  );
}
