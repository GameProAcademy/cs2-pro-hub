/**
 * Security Program Phase 5 — where the account is signed in: list, current session, end one, end
 * all others, sign out everywhere, and the last sign-in. Only the caller's own sessions (RPCs work
 * on auth.uid() only); no token or IP address ever reaches the browser.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Loader2, MonitorSmartphone } from "lucide-react";
import { useState } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { notifySecurityChange } from "@/lib/security/securityAlerts.functions";
import { listMySessions, mySecurityOverview, revokeMySession } from "@/lib/security/sessions";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

export function SessionsCard() {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const sessions = useQuery({ queryKey: ["security", "sessions"], queryFn: listMySessions });
  const overview = useQuery({ queryKey: ["security", "overview"], queryFn: mySecurityOverview });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["security"] });
  }
  function alert() {
    void notifySecurityChange({ data: { event: "sessions_ended" } }).catch(() => null);
  }

  async function endOne(id: string) {
    if (busy) return;
    setBusy(id);
    setError(null);
    setNotice(null);
    const ok = await revokeMySession(id);
    setBusy(null);
    if (!ok) return setError(t("sessions.error"));
    setNotice(t("sessions.endedOne"));
    alert();
    await refresh();
  }

  async function endOthers() {
    if (busy) return;
    setBusy("others");
    setError(null);
    setNotice(null);
    const { error: e } = await supabase.auth.signOut({ scope: "others" });
    setBusy(null);
    if (e) return setError(t("sessions.error"));
    setNotice(t("sessions.endedOthers"));
    alert();
    await refresh();
  }

  async function endAll() {
    if (busy) return;
    setBusy("all");
    setError(null);
    // The alert is sent while this session is still valid; then every session ends, this one too.
    await notifySecurityChange({ data: { event: "sessions_ended" } }).catch(() => null);
    const { error: e } = await supabase.auth.signOut({ scope: "global" });
    setBusy(null);
    if (e) return setError(t("sessions.error"));
    void navigate({ to: "/login", replace: true });
  }

  const rows = sessions.data ?? [];
  const others = rows.filter((s) => !s.isCurrent).length;

  return (
    <ChartCard title={t("sessions.title")} showDemoTag={false}>
      <p className="text-xs leading-relaxed text-muted-foreground">{t("sessions.subtitle")}</p>
      <p className="mt-2 text-xs text-muted-foreground" data-testid="last-sign-in">
        {t("sessions.lastSignIn")}: {fmt(overview.data?.lastSignInAt ?? null)}
      </p>

      {sessions.isPending ? (
        <Loader2 className="mt-4 size-5 animate-spin text-primary" aria-hidden />
      ) : sessions.isError ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {t("sessions.error")}
        </p>
      ) : (
        <ul className="mt-4 space-y-2" data-testid="session-list">
          {rows.map((s) => (
            <li
              key={s.id}
              className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2 text-sm"
            >
              <span className="flex min-w-0 items-center gap-2">
                <MonitorSmartphone className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="min-w-0">
                  <span className="block truncate">
                    {s.device}
                    {s.isCurrent ? (
                      <span className="ml-2 rounded bg-primary/15 px-1.5 py-0.5 text-xs text-primary">
                        {t("sessions.current")}
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t("sessions.started")} {fmt(s.createdAt)} · {t("sessions.lastActive")}{" "}
                    {fmt(s.lastActiveAt)}
                  </span>
                </span>
              </span>
              {s.isCurrent ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => void endOne(s.id)}
                >
                  {busy === s.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                  {t("sessions.end")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={!!busy || others === 0}
          onClick={() => void endOthers()}
        >
          {t("sessions.endOthers")}
        </Button>
        <Button type="button" variant="destructive" disabled={!!busy} onClick={() => void endAll()}>
          {t("sessions.endAll")}
        </Button>
      </div>

      {error ? (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="mt-3 text-sm text-primary">
          {notice}
        </p>
      ) : null}
    </ChartCard>
  );
}
