/**
 * Mission 2 — the latest reports of the existing reports system (demo "Reportar problema" and
 * platform "Relatar um bug"), for the administrator. Read-only; the list comes from
 * `listSupportReports` (admin check on the server).
 */
import { useQuery } from "@tanstack/react-query";

import { AdminPanel } from "@/components/admin/AdminKit";
import { useI18n, useT } from "@/i18n";
import { formatDate } from "@/lib/format";
import { listSupportReports } from "@/lib/support/support.functions";

export function SupportReportsPanel() {
  const t = useT();
  const { intlTag } = useI18n();
  const q = useQuery({
    queryKey: ["admin", "support-reports"],
    queryFn: () => listSupportReports(),
  });
  return (
    <AdminPanel title={t("sup.admin.title")}>
      {q.isPending ? (
        <p className="text-sm text-muted-foreground">…</p>
      ) : q.isError ? (
        <p className="text-sm text-destructive">{t("sup.bug.errGeneric")}</p>
      ) : !q.data.length ? (
        <p className="text-sm text-muted-foreground">{t("sup.admin.empty")}</p>
      ) : (
        <ul className="space-y-2" data-admin-reports>
          {q.data.map((r) => (
            <li
              key={r.protocol}
              className="rounded-lg border border-border bg-background/40 p-3"
              data-admin-report={r.protocol}
            >
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono font-semibold text-foreground">{r.protocol}</span>
                <span className="rounded border border-border px-1.5 py-0.5 uppercase tracking-wider text-muted-foreground">
                  {r.kind === "platform" ? t("sup.admin.platform") : t("sup.admin.demo")}
                </span>
                <span className="text-muted-foreground">{r.category}</span>
                <span className="ml-auto text-muted-foreground">
                  {formatDate(r.createdAt, intlTag)}
                </span>
              </div>
              <p className="mt-1 font-mono text-xs text-muted-foreground">
                {r.userId.slice(0, 8)} · {r.locale} · {r.page ?? "—"} · e-mail: {r.emailStatus}
              </p>
              {r.details ? (
                <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-sm text-foreground">
                  {r.details}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </AdminPanel>
  );
}
