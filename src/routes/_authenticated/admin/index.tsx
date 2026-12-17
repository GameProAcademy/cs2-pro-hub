import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PARSER_RUNTIME_HEALTH } from "@/lib/pipeline/parserRuntimeStatus";
import { Link, createFileRoute } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  Mail,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useMemo } from "react";

import {
  AdminPanel,
  AdminSkeleton,
  HealthPill,
  KpiTile,
  StatusDot,
  worstHealth,
  type Health,
} from "@/components/admin/AdminKit";
import { AdminShell } from "@/components/admin/AdminShell";
import {
  AdminAlertSettingsCard,
  CommandCenterTeams,
  PendingActionsBanner,
} from "@/components/admin/CommandCenterTeams";
import type { AdminPath } from "@/components/admin/adminNav";
import { PageHeader } from "@/components/common/PageHeader";
import { EmptyState, ErrorState } from "@/components/common/States";
import { Button } from "@/components/ui/button";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { getAdminOverview, listAuditLogs } from "@/lib/admin.functions";
import {
  getAdminParserWorkerStatus,
  getAdminPipelineOverview,
  type AdminDemoJob,
} from "@/lib/pipeline-admin.functions";
import { getSupportEmailStatus } from "@/lib/support/emailAdmin.functions";
import { cn } from "@/lib/utils";

/**
 * VGL Admin 1.0 — Command Center.
 *
 * Every number comes from an existing, server-authorised read (no new query, no write):
 *  - users: `getAdminOverview` (profiles counts + last logins);
 *  - operations: `getAdminPipelineOverview` (demo_jobs counts + the latest 50 jobs);
 *  - parser worker: `getAdminParserWorkerStatus` (database evidence: polls, queue, heartbeats);
 *  - support e-mail: `getSupportEmailStatus`;
 *  - admin activity: `listAuditLogs` (first page).
 * A source that fails or is still loading is shown as "unknown", never as healthy.
 * The success rate uses only finished jobs (processed / (processed + failed)).
 */
export const Route = createFileRoute("/_authenticated/admin/")({
  head: () => ({
    meta: [
      { title: "Command Center — Administração CS2 PRO INSIGHTS" },
      {
        name: "description",
        content: "Painel administrativo do CS2 PRO INSIGHTS: usuários, roles, status e auditoria.",
      },
      { property: "og:title", content: "Administração — CS2 PRO INSIGHTS" },
      {
        property: "og:description",
        content: "Gestão segura de usuários e permissões da plataforma.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminOverviewPage,
});

const DAY = 86_400_000;

const STATUS_KEY: Record<string, TranslationKey> = {
  pending: "pipeline.status.pending",
  processing: "pipeline.status.processing",
  processed: "pipeline.status.processed",
  failed: "pipeline.status.failed",
  cancel_requested: "pipeline.status.cancelRequested",
  cancelled: "pipeline.status.cancelled",
};

function jobHealth(status: string): Health {
  if (status === "processed") return "ok";
  if (status === "failed") return "fail";
  if (status === "processing" || status === "pending") return "warn";
  return "unknown";
}

function AdminOverviewPage() {
  const t = useT();
  const { intlTag } = useI18n();
  const queryClient = useQueryClient();
  const { adminSession } = Route.useRouteContext();
  const statusLabel = (status: string) => (STATUS_KEY[status] ? t(STATUS_KEY[status]) : status);

  const overview = useQuery({ queryKey: ["admin", "overview"], queryFn: () => getAdminOverview() });
  const pipeline = useQuery({
    queryKey: ["admin", "pipeline"],
    queryFn: () => getAdminPipelineOverview(),
    refetchInterval: 30_000,
  });
  const worker = useQuery({
    queryKey: ["admin", "parser-worker"],
    queryFn: () => getAdminParserWorkerStatus(),
    staleTime: 60_000,
    retry: false,
  });
  const email = useQuery({
    queryKey: ["admin", "support-email"],
    queryFn: () => getSupportEmailStatus(),
    staleTime: 60_000,
    retry: false,
  });
  const audit = useQuery({
    queryKey: ["admin", "audit", "recent"],
    queryFn: () => listAuditLogs({ data: { page: 1, pageSize: 6 } }),
  });

  const dateTime = new Intl.DateTimeFormat(intlTag, { dateStyle: "short", timeStyle: "short" });
  const time = new Intl.DateTimeFormat(intlTag, { timeStyle: "medium" });
  const sources = [overview, pipeline, worker, email, audit];
  const updatedAt = Math.max(0, ...sources.map((q) => q.dataUpdatedAt));
  const refreshing = sources.some((q) => q.isFetching);

  // ── Health (evidence-only) ────────────────────────────────────────────────────────────────
  // W6/F3: from database evidence (bridge polls, queue, heartbeats), not an HTTP probe.
  const runtime = worker.data?.runtime ?? null;
  const workerHealth: Health = worker.isError
    ? "fail"
    : !worker.data
      ? "unknown"
      : runtime
        ? PARSER_RUNTIME_HEALTH[runtime.state]
        : "unknown";
  const p = pipeline.data;
  const queueHealth: Health = !p
    ? "unknown"
    : runtime?.state === "queue_stalled"
      ? "fail"
      : p.counts.processing + p.counts.pending > 0
        ? "warn"
        : "ok";
  const emailHealth: Health = !email.data
    ? email.isError
      ? "fail"
      : "unknown"
    : !email.data.configured || email.data.senderAuthorized === false
      ? "fail"
      : email.data.senderAuthorized === null
        ? "unknown"
        : "ok";
  const overall = worstHealth([workerHealth, queueHealth, emailHealth]);

  // ── Operations derived from the real job list ────────────────────────────────────────────
  const ops = useMemo(() => {
    if (!p) return null;
    const finished = p.counts.processed + p.counts.failed;
    const successRate = finished > 0 ? (p.counts.processed / finished) * 100 : null;
    const lastFinished = p.jobs
      .filter((j) => j.finishedAt)
      .sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""))[0];
    const since = Date.now() - DAY;
    const failed24h = p.jobs.filter(
      (j) => j.status === "failed" && new Date(j.finishedAt ?? j.queuedAt).getTime() >= since,
    );
    const recentFailures = p.jobs.filter((j) => j.status === "failed").slice(0, 4);
    return { finished, successRate, lastFinished, failed24h, recentFailures };
  }, [p]);

  // ── Alerts that need action (only from evidence) ──────────────────────────────────────────
  const alerts: Array<{ id: string; tone: "fail" | "warn"; text: string; to: AdminPath }> = [];
  if (runtime && PARSER_RUNTIME_HEALTH[runtime.state] === "fail")
    alerts.push({
      id: "parser",
      tone: "fail",
      text: `${t("adminx.cc.alert.parser")}: ${t(`adminx.parser.state.${runtime.state}`)}`,
      to: "/admin/pipeline",
    });
  if (ops && ops.failed24h.length > 0)
    alerts.push({
      id: "failed24h",
      tone: "warn",
      text: t("adminx.cc.alert.failed24h").replace("{n}", String(ops.failed24h.length)),
      to: "/admin/pipeline",
    });
  if (email.data && (!email.data.configured || email.data.senderAuthorized === false))
    alerts.push({
      id: "email",
      tone: "fail",
      text: t("adminx.cc.alert.email"),
      to: "/admin/support",
    });
  if (overview.data && overview.data.inactiveUsers > 0)
    alerts.push({
      id: "inactive",
      tone: "warn",
      text: t("adminx.cc.alert.inactive").replace("{n}", String(overview.data.inactiveUsers)),
      to: "/admin/users",
    });

  const o = overview.data;

  return (
    <AdminShell session={adminSession}>
      <PageHeader
        eyebrow={t("adminx.cc.eyebrow")}
        title={t("adminx.cc.title")}
        description={t("adminx.cc.subtitle")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-muted-foreground" data-cc-updated>
              {updatedAt
                ? `${t("adminx.cc.updated")} ${time.format(new Date(updatedAt))}`
                : t("common.loading")}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="gap-2"
              disabled={refreshing}
              onClick={() => void queryClient.invalidateQueries({ queryKey: ["admin"] })}
            >
              <RefreshCw
                className={cn("size-3.5", refreshing && "animate-spin motion-reduce:animate-none")}
                aria-hidden
              />
              {t("adminx.cc.refresh")}
            </Button>
          </div>
        }
      />

      {/* 1. Platform status */}
      <section
        className="surface-panel vgl-grid relative isolate overflow-hidden rounded-xl border border-border p-4 sm:p-5"
        aria-labelledby="cc-status"
        data-cc-status={overall}
      >
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 -z-10",
            overall === "ok"
              ? "bg-[radial-gradient(50%_120%_at_0%_0%,color-mix(in_oklch,var(--success)_12%,transparent),transparent_70%)]"
              : overall === "fail"
                ? "bg-[radial-gradient(50%_120%_at_0%_0%,color-mix(in_oklch,var(--destructive)_14%,transparent),transparent_70%)]"
                : "bg-[radial-gradient(50%_120%_at_0%_0%,color-mix(in_oklch,var(--warning)_10%,transparent),transparent_70%)]",
          )}
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="cc-status"
              className="font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground"
            >
              {t("adminx.cc.status.title")}
            </h2>
            <p className="mt-1 font-display text-2xl font-semibold uppercase tracking-wide text-foreground">
              {t(`adminx.cc.status.${overall}`)}
            </p>
          </div>
          <HealthPill health={overall} label={t(`adminx.health.${overall}`)} />
        </div>
        <ul className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <StatusRow
            icon={Cpu}
            label={t("adminx.cc.status.worker")}
            health={workerHealth}
            loading={worker.isLoading}
            detail={
              worker.data
                ? runtime
                  ? [
                      t(`adminx.parser.state.${runtime.state}`),
                      runtime.lastPollAgeSec !== null
                        ? t("adminx.parser.lastPoll").replace("{s}", String(runtime.lastPollAgeSec))
                        : t("adminx.parser.neverPolled"),
                      runtime.revisionMatches === false ? t("adminx.parser.revisionDiffers") : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : t("adminx.cc.unreachable")
                : worker.isError
                  ? t("adminx.cc.unreachable")
                  : null
            }
            to="/admin/demo-e2e"
          />
          <StatusRow
            icon={Activity}
            label={t("adminx.cc.status.queue")}
            health={queueHealth}
            loading={pipeline.isLoading}
            pulse={!!p && p.counts.processing > 0}
            detail={
              p
                ? `${t("pipeline.status.pending")}: ${p.counts.pending} · ${t("pipeline.status.processing")}: ${p.counts.processing}`
                : pipeline.isError
                  ? t("adminx.cc.unreachable")
                  : null
            }
            to="/admin/pipeline"
          />
          <StatusRow
            icon={Mail}
            label={t("adminx.cc.status.email")}
            health={emailHealth}
            loading={email.isLoading}
            detail={
              email.data
                ? email.data.senderAuthorized
                  ? (email.data.senderAddress ?? "—")
                  : (email.data.checkReason ?? t("adminx.cc.notVerified"))
                : email.isError
                  ? t("adminx.cc.unreachable")
                  : null
            }
            to="/admin/support"
          />
        </ul>
      </section>

      {/* Missão 3 (F3): pending actions (only when something waits) */}
      <PendingActionsBanner />

      {/* 2. Key indicators */}
      <section aria-labelledby="cc-users" className="space-y-3">
        <SectionHeading id="cc-users" icon={Users} label={t("adminx.group.users")} />
        {overview.isError ? (
          <ErrorState
            title={t("common.errorTitle")}
            description={t("admin.error.generic")}
            onRetry={() => void overview.refetch()}
          />
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            <KpiLink search={{}} loading={!o}>
              <KpiTile
                icon={Users}
                label={t("admin.metric.totalUsers")}
                value={o?.totalUsers ?? "—"}
              />
            </KpiLink>
            <KpiLink search={{ status: "active", role: "player" }} loading={!o}>
              <KpiTile
                icon={UserCheck}
                tone="success"
                label={t("admin.metric.activePlayers")}
                value={o?.activePlayers ?? "—"}
              />
            </KpiLink>
            <KpiLink search={{ status: "inactive" }} loading={!o}>
              <KpiTile
                icon={UserX}
                tone={o && o.inactiveUsers > 0 ? "warning" : "neutral"}
                label={t("admin.metric.inactiveUsers")}
                value={o?.inactiveUsers ?? "—"}
              />
            </KpiLink>
            <KpiLink search={{ since: 7 }} loading={!o}>
              <KpiTile
                icon={UserPlus}
                tone="context"
                label={t("admin.metric.newUsers")}
                value={o?.newUsers ?? "—"}
              />
            </KpiLink>
            <KpiLink search={{ role: "admin_master" }} loading={!o}>
              <KpiTile
                icon={ShieldCheck}
                label={t("admin.metric.admins")}
                value={o?.admins ?? "—"}
              />
            </KpiLink>
          </div>
        )}
      </section>

      {/* Missão 3 (F3): teams and administrator e-mail alerts */}
      <CommandCenterTeams />
      <AdminAlertSettingsCard />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        {/* 3. Operations */}
        <div className="space-y-6">
          <section aria-labelledby="cc-ops" className="space-y-3">
            <SectionHeading
              id="cc-ops"
              icon={Cpu}
              label={t("adminx.group.operations")}
              action={
                <Link
                  to="/admin/pipeline"
                  className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                >
                  {t("adminx.cc.openPipeline")}
                  <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              }
            />
            {pipeline.isError ? (
              <ErrorState
                title={t("common.errorTitle")}
                description={t("admin.error.generic")}
                onRetry={() => void pipeline.refetch()}
              />
            ) : (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <KpiTile
                  icon={CheckCircle2}
                  tone="success"
                  label={t("pipeline.status.processed")}
                  value={p?.counts.processed ?? "—"}
                />
                <KpiTile
                  icon={Activity}
                  tone={p && p.counts.processing + p.counts.pending > 0 ? "warning" : "neutral"}
                  label={t("adminx.cc.inFlight")}
                  value={p ? p.counts.processing + p.counts.pending : "—"}
                  hint={
                    p
                      ? `${p.counts.pending} ${t("pipeline.status.pending").toLowerCase()} · ${p.counts.processing} ${t("pipeline.status.processing").toLowerCase()}`
                      : null
                  }
                />
                <KpiTile
                  icon={XCircle}
                  tone={p && p.counts.failed > 0 ? "destructive" : "neutral"}
                  label={t("pipeline.status.failed")}
                  value={p?.counts.failed ?? "—"}
                  hint={
                    ops ? t("adminx.cc.last24h").replace("{n}", String(ops.failed24h.length)) : null
                  }
                />
                <KpiTile
                  icon={Clock}
                  tone="primary"
                  label={t("adminx.cc.successRate")}
                  value={
                    ops?.successRate != null
                      ? `${new Intl.NumberFormat(intlTag, { maximumFractionDigits: 1 }).format(ops.successRate)}%`
                      : "—"
                  }
                  hint={
                    ops ? t("adminx.cc.successBase").replace("{n}", String(ops.finished)) : null
                  }
                />
              </div>
            )}
          </section>

          <AdminPanel
            title={t("adminx.cc.recentJobs")}
            icon={Activity}
            actions={
              ops?.lastFinished?.finishedAt ? (
                <span className="font-mono text-xs text-muted-foreground">
                  {`${t("adminx.cc.lastProcessed")}: ${dateTime.format(new Date(ops.lastFinished.finishedAt))}`}
                </span>
              ) : null
            }
            bodyClassName="p-0"
            data-cc-jobs
          >
            {pipeline.isLoading ? (
              <div className="space-y-2 p-4">
                {[0, 1, 2, 3].map((i) => (
                  <AdminSkeleton key={i} className="h-10" />
                ))}
              </div>
            ) : !p || p.jobs.length === 0 ? (
              <EmptyState className="m-4" title={t("pipeline.admin.empty")} />
            ) : (
              <>
                <JobRibbon jobs={p.jobs} />
                <ol className="divide-y divide-border/70">
                  {p.jobs.slice(0, 6).map((job) => (
                    <li key={job.id} className="flex items-center gap-3 px-4 py-2.5">
                      <StatusDot
                        health={jobHealth(job.status)}
                        pulse={job.status === "processing"}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-foreground">
                          {job.fileName || job.uploadId}
                        </span>
                        <span className="block truncate font-mono text-xs text-muted-foreground">
                          {`${statusLabel(job.status)} · ${job.stage}${job.errorCode ? ` · ${job.errorCode}` : ""}${job.durationMs != null ? ` · ${Math.round(job.durationMs / 1000)}s` : ""}`}
                        </span>
                      </span>
                      <time
                        className="shrink-0 font-mono text-xs text-muted-foreground"
                        dateTime={job.queuedAt}
                      >
                        {dateTime.format(new Date(job.queuedAt))}
                      </time>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </AdminPanel>
        </div>

        {/* 4. Alerts + activity */}
        <div className="space-y-6">
          <AdminPanel title={t("adminx.cc.alerts")} icon={AlertTriangle} data-cc-alerts>
            {!p || !o || worker.isLoading || email.isLoading ? (
              <div className="space-y-2">
                <AdminSkeleton className="h-9" />
                <AdminSkeleton className="h-9" />
              </div>
            ) : alerts.length === 0 ? (
              <p
                className="flex items-center gap-2 text-sm text-muted-foreground"
                data-cc-no-alerts
              >
                <CheckCircle2 className="size-4 text-success" aria-hidden />
                {t("adminx.cc.noAlerts")}
              </p>
            ) : (
              <ul className="space-y-2">
                {alerts.map((a) => (
                  <li key={a.id}>
                    <Link
                      to={a.to}
                      className={cn(
                        "flex items-start gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-secondary/50",
                        a.tone === "fail"
                          ? "border-destructive/40 bg-destructive/[0.06]"
                          : "border-warning/40 bg-warning/[0.06]",
                      )}
                      data-cc-alert={a.id}
                    >
                      {a.tone === "fail" ? (
                        <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
                      ) : (
                        <AlertTriangle
                          className="mt-0.5 size-4 shrink-0 text-warning"
                          aria-hidden
                        />
                      )}
                      <span className="flex-1 text-foreground">{a.text}</span>
                      <ArrowRight
                        className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {ops && ops.recentFailures.length > 0 ? (
              <div className="mt-4 border-t border-border/70 pt-3">
                <p className="mb-2 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
                  {t("adminx.cc.recentFailures")}
                </p>
                <ul className="space-y-1.5">
                  {ops.recentFailures.map((j) => (
                    <li key={j.id} className="flex items-center gap-2 text-xs">
                      <StatusDot health="fail" />
                      <span className="min-w-0 flex-1 truncate text-foreground">
                        {j.fileName || j.uploadId}
                      </span>
                      <span className="shrink-0 font-mono text-destructive">
                        {j.errorCode ?? "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </AdminPanel>

          <AdminPanel
            title={t("admin.overview.lastLogins")}
            icon={Clock}
            bodyClassName="p-0"
            actions={
              <Link
                to="/admin/users"
                search={{ sort: "last_login_at" }}
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                {t("adminx.cc.seeAll")}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            }
          >
            {!o ? (
              <div className="space-y-2 p-4">
                <AdminSkeleton className="h-8" />
                <AdminSkeleton className="h-8" />
              </div>
            ) : o.lastLogins.length === 0 ? (
              <EmptyState className="m-4" title={t("common.emptyTitle")} />
            ) : (
              <ul className="divide-y divide-border/70">
                {o.lastLogins.map((user) => (
                  <li key={user.id}>
                    <Link
                      to="/admin/users/$userId"
                      params={{ userId: user.id }}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-secondary/40"
                    >
                      <span className="truncate text-sm font-medium text-foreground">
                        {user.display_name || user.nickname || user.email}
                      </span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {user.last_login_at
                          ? dateTime.format(new Date(user.last_login_at))
                          : t("admin.value.never")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </AdminPanel>

          <AdminPanel
            title={t("adminx.cc.adminEvents")}
            icon={ScrollText}
            bodyClassName="p-0"
            actions={
              <Link
                to="/admin/audit"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
              >
                {t("adminx.cc.seeAll")}
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            }
            data-cc-audit
          >
            {audit.isLoading ? (
              <div className="space-y-2 p-4">
                <AdminSkeleton className="h-8" />
                <AdminSkeleton className="h-8" />
              </div>
            ) : audit.isError || !audit.data ? (
              <p className="p-4 text-sm text-destructive" role="alert">
                {t("admin.error.generic")}
              </p>
            ) : audit.data.rows.length === 0 ? (
              <EmptyState className="m-4" title={t("common.emptyTitle")} />
            ) : (
              <ol className="relative space-y-0 py-2">
                {audit.data.rows.map((row) => (
                  <li key={row.id} className="relative flex gap-3 px-4 py-2">
                    <span
                      aria-hidden
                      className="relative mt-1.5 flex size-2 shrink-0 rounded-full bg-primary/70 ring-4 ring-primary/10"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-xs uppercase tracking-wider text-foreground">
                        {row.action}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {`${audit.data.names[row.admin_user_id ?? ""] ?? "—"} → ${audit.data.names[row.target_user_id ?? ""] ?? "—"}`}
                      </span>
                    </span>
                    <time
                      className="shrink-0 font-mono text-xs text-muted-foreground"
                      dateTime={row.created_at}
                    >
                      {dateTime.format(new Date(row.created_at))}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </AdminPanel>
        </div>
      </div>
    </AdminShell>
  );
}

function SectionHeading({
  id,
  icon: Icon,
  label,
  action,
}: {
  id: string;
  icon: LucideIcon;
  label: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2
        id={id}
        className="flex items-center gap-2 font-mono text-xs uppercase tracking-[0.2em] text-muted-foreground"
      >
        <Icon className="size-4 text-primary" aria-hidden />
        {label}
      </h2>
      {action}
    </div>
  );
}

function StatusRow({
  icon: Icon,
  label,
  health,
  detail,
  loading,
  pulse,
  to,
}: {
  icon: LucideIcon;
  label: string;
  health: Health;
  detail: string | null;
  loading: boolean;
  pulse?: boolean;
  to: AdminPath;
}) {
  const t = useT();
  return (
    <li>
      <Link
        to={to}
        className="flex h-full items-start gap-3 rounded-lg border border-border bg-background/50 p-3 transition-colors hover:border-border-strong hover:bg-background/70"
        data-cc-health={health}
      >
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-secondary/60">
          <Icon className="size-4 text-muted-foreground" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-sm font-medium text-foreground">
            <StatusDot health={health} pulse={pulse} />
            {label}
          </span>
          {loading ? (
            <AdminSkeleton className="mt-1.5 h-3.5 w-32" />
          ) : (
            <span className="mt-0.5 block truncate font-mono text-xs text-muted-foreground">
              {`${t(`adminx.health.${health}`)}${detail ? ` · ${detail}` : ""}`}
            </span>
          )}
        </span>
      </Link>
    </li>
  );
}

function KpiLink({
  search,
  loading,
  children,
}: {
  search: { status?: "active" | "inactive"; role?: "player" | "admin_master"; since?: 7 };
  loading: boolean;
  children: React.ReactNode;
}) {
  if (loading) return <AdminSkeleton className="h-[6.5rem] rounded-xl" />;
  return (
    <Link
      to="/admin/users"
      search={search}
      className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </Link>
  );
}

/** One cell per recent job, oldest → newest: the shape of the latest 50 runs at a glance. */
function JobRibbon({ jobs }: { jobs: AdminDemoJob[] }) {
  const t = useT();
  const ordered = [...jobs].reverse();
  return (
    <div className="border-b border-border/70 px-4 py-3" data-cc-ribbon={ordered.length}>
      <p className="mb-2 font-mono text-xs uppercase tracking-[0.16em] text-muted-foreground">
        {t("adminx.cc.ribbon").replace("{n}", String(ordered.length))}
      </p>
      <div
        className="flex h-6 items-stretch gap-0.5"
        role="img"
        aria-label={t("adminx.cc.ribbonAria")}
      >
        {ordered.map((job, i) => (
          <span
            key={job.id}
            title={`${job.fileName || job.uploadId} · ${job.status}`}
            className={cn(
              "flex-1 origin-bottom rounded-[2px] motion-safe:animate-[vgl-rise-bar_0.45s_ease-out_both]",
              job.status === "processed"
                ? "bg-success/70"
                : job.status === "failed"
                  ? "bg-destructive/80"
                  : "bg-warning/80",
            )}
            style={{ animationDelay: `${i * 12}ms` }}
          />
        ))}
      </div>
      <p className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-[2px] bg-success/70" />
          {t("pipeline.status.processed")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-[2px] bg-destructive/80" />
          {t("pipeline.status.failed")}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-[2px] bg-warning/80" />
          {t("adminx.cc.inFlight")}
        </span>
      </p>
    </div>
  );
}
