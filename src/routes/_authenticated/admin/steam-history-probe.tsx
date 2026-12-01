import { useMutation } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { AdminShell } from "@/components/admin/AdminShell";
import { PageHeader } from "@/components/common/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n";
import {
  PROBE_MAX_PAGES,
  probeSteamMatchHistory,
  type SteamHistoryProbeReport,
} from "@/lib/steamHistoryProbe.functions";

export const Route = createFileRoute("/_authenticated/admin/steam-history-probe")({
  head: () => ({
    meta: [{ title: "Steam Match History — Administração CS2 PRO AI COACH" }],
  }),
  component: SteamHistoryProbePage,
});

/**
 * Phase 1 proof (Steam Auto-Import). The authentication code stays in component state only until
 * the request is sent and is cleared right after; it is never written to storage, URL or logs.
 */
function SteamHistoryProbePage() {
  const t = useT();
  const { adminSession } = Route.useRouteContext();
  const [authCode, setAuthCode] = useState("");
  const [knownCode, setKnownCode] = useState("");
  const [pages, setPages] = useState(3);
  const run = useMutation({
    mutationFn: (input: { authCode: string; knownCode: string; maxPages: number }) =>
      probeSteamMatchHistory({ data: input }),
    onSettled: () => setAuthCode(""),
  });
  const report: SteamHistoryProbeReport | undefined = run.data;
  return (
    <AdminShell session={adminSession}>
      <PageHeader
        eyebrow={t("admin.area")}
        title={t("steamprobe.title")}
        description={t("steamprobe.subtitle")}
      />
      <form
        className="max-w-xl space-y-4"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate({ authCode, knownCode: knownCode.trim(), maxPages: pages });
        }}
      >
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{t("steamprobe.authCode")}</span>
          <Input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={authCode}
            onChange={(e) => setAuthCode(e.target.value)}
            placeholder="AAAA-AAAAA-AAAA"
            data-steam-auth-code
          />
          <span className="block text-xs text-muted-foreground">{t("steamprobe.authHelp")}</span>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{t("steamprobe.knownCode")}</span>
          <Input
            autoComplete="off"
            spellCheck={false}
            value={knownCode}
            onChange={(e) => setKnownCode(e.target.value)}
            placeholder="CSGO-xxxxx-xxxxx-xxxxx-xxxxx-xxxxx"
          />
          <span className="block text-xs text-muted-foreground">{t("steamprobe.knownHelp")}</span>
        </label>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-foreground">{t("steamprobe.pages")}</span>
          <Input
            type="number"
            min={1}
            max={PROBE_MAX_PAGES}
            value={pages}
            onChange={(e) => setPages(Number(e.target.value))}
            className="max-w-24"
          />
        </label>
        <Button type="submit" disabled={run.isPending || !authCode || !knownCode}>
          {run.isPending ? t("steamprobe.running") : t("steamprobe.run")}
        </Button>
      </form>
      {report ? (
        <section className="mt-6 max-w-3xl space-y-2" data-steam-probe-report>
          <h2 className="font-display text-sm uppercase tracking-wider text-primary">
            {t("steamprobe.result")}
          </h2>
          {report.blocked ? (
            <p role="alert" className="text-sm text-destructive">
              {t("steamprobe.blocked").replace("{reason}", report.blocked)}
            </p>
          ) : null}
          <pre className="overflow-x-auto rounded-md border border-border bg-elevated/40 p-3 text-xs text-foreground">
            {JSON.stringify(report, null, 2)}
          </pre>
        </section>
      ) : null}
      {run.isError ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {t("steamprobe.blocked").replace("{reason}", "REQUEST_FAILED")}
        </p>
      ) : null}
    </AdminShell>
  );
}
