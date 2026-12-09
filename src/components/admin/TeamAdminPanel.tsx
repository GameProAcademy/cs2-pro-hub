/**
 * CS2 PRO TIMES — "Gestão de Times" (admin master). Requests (approve / reject / ask for changes)
 * and the team directory (suspend / reactivate / block publication or recruiting) with history.
 * Hiding buttons is cosmetic: every action is re-checked by the RPC (`is_admin_master`).
 */
import { adminTeamFanoutStatus } from "@/lib/team/teamFanoutAdmin.functions";
import { playerLabel } from "@/lib/team/teamCore";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { AdminPanel } from "@/components/admin/AdminKit";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import type { TeamErrorCode } from "@/lib/team/teamCore";
import {
  adminDecideTeamRequest,
  adminListTeamRequests,
  adminListTeams,
  adminSetTeamState,
  adminTeamEvents,
  type AdminRequestRow,
  type AdminTeamRow,
} from "@/lib/team/teamCore.functions";
import { cn } from "@/lib/utils";

const REQ_KEY = ["admin", "team-requests"] as const;
const TEAMS_KEY = ["admin", "teams"] as const;

const input =
  "w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

function fmt(iso: string | null, locale: string) {
  return iso ? new Date(iso).toLocaleString(locale) : "—";
}

function History({ teamId, requestId }: { teamId?: string; requestId?: string }) {
  const t = useT();
  const q = useQuery({
    queryKey: ["admin", "team-events", teamId ?? null, requestId ?? null],
    queryFn: () =>
      adminTeamEvents({
        data: { ...(teamId ? { teamId } : {}), ...(requestId ? { requestId } : {}) },
      }),
  });
  const rows = q.data?.ok ? q.data.data : [];
  if (q.isLoading) return <p className="text-sm text-muted-foreground">…</p>;
  if (!rows.length)
    return <p className="text-sm text-muted-foreground">{t("team.admin.noHistory")}</p>;
  return (
    <ul className="space-y-1 text-sm" data-team-history>
      {rows.map((e, i) => (
        <li key={i} className="flex flex-wrap gap-2">
          <span className="text-muted-foreground">{new Date(e.at).toLocaleString()}</span>
          <span className="font-semibold text-foreground">{e.action}</span>
          <span className="text-muted-foreground">({e.actorKind})</span>
          {e.reason ? <span className="text-foreground">— {e.reason}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function RequestRow({ r }: { r: AdminRequestRow }) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const decide = useMutation({
    mutationFn: (decision: "approve" | "reject" | "changes") =>
      adminDecideTeamRequest({
        data: { requestId: r.id, decision, reason: reason.trim() || null },
      }),
    onSuccess: (res) => {
      if (!res.ok) return setError(res.error);
      setError(null);
      void qc.invalidateQueries({ queryKey: REQ_KEY });
    },
    onError: () => setError("TEAM_UNKNOWN"),
  });
  const open = r.status === "pending";
  return (
    <li className="space-y-3 rounded-lg border border-border p-4" data-team-request={r.id}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold text-foreground">
            {r.teamName}{" "}
            {r.teamTag ? <span className="text-muted-foreground">[{r.teamTag}]</span> : null}
          </p>
          <p className="text-sm text-muted-foreground">
            {r.requester.nickname ?? t("team.member.unnamed")}{" "}
            {r.requester.publicId ? `· ID ${r.requester.publicId}` : ""} ·{" "}
            {fmt(r.createdAt, intlTag)}
          </p>
        </div>
        <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold uppercase">
          {t(`team.req.status.${r.status}` as TranslationKey)}
        </span>
      </div>
      {r.description ? <p className="text-sm text-foreground">{r.description}</p> : null}
      <p className="text-sm text-muted-foreground">
        {[
          r.region ? t(`team.region.${r.region}` as TranslationKey) : null,
          r.country,
          r.languages.join(", ") || null,
          r.competitiveGoal ? t(`team.goal.${r.competitiveGoal}` as TranslationKey) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {open ? (
        <div className="space-y-2">
          <textarea
            className={cn(input, "h-20")}
            placeholder={t("team.admin.reasonPlaceholder")}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            aria-label={t("team.act.reason")}
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`team.err.${error}` as TranslationKey)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={decide.isPending}
              onClick={() => decide.mutate("approve")}
              className="min-h-9 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground"
              data-team-approve
            >
              {t("team.admin.approve")}
            </button>
            <button
              type="button"
              disabled={decide.isPending || !reason.trim()}
              onClick={() => decide.mutate("changes")}
              className="min-h-9 rounded-md border border-border px-3 text-sm font-semibold text-foreground disabled:opacity-50"
            >
              {t("team.admin.askChanges")}
            </button>
            <button
              type="button"
              disabled={decide.isPending || !reason.trim()}
              onClick={() => decide.mutate("reject")}
              className="min-h-9 rounded-md border border-destructive/60 px-3 text-sm font-semibold text-destructive disabled:opacity-50"
              data-team-reject
            >
              {t("team.admin.reject")}
            </button>
          </div>
        </div>
      ) : r.decisionReason ? (
        <p className="text-sm text-muted-foreground">
          {t("team.act.reason")}: {r.decisionReason}
        </p>
      ) : null}
      <button
        type="button"
        className="text-sm text-primary hover:underline"
        onClick={() => setShowHistory((v) => !v)}
      >
        {t("team.admin.history")}
      </button>
      {showHistory ? <History requestId={r.id} /> : null}
    </li>
  );
}

function TeamRow({ team }: { team: AdminTeamRow }) {
  const t = useT();
  const { intlTag } = useI18n();
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [open, setOpen] = useState(false);
  const act = useMutation({
    mutationFn: (
      action:
        | "suspend"
        | "reactivate"
        | "block_publish"
        | "unblock_publish"
        | "block_recruiting"
        | "unblock_recruiting",
    ) => adminSetTeamState({ data: { teamId: team.id, action, reason: reason.trim() } }),
    onSuccess: (res) => {
      if (!res.ok) return setError(res.error);
      setError(null);
      setReason("");
      void qc.invalidateQueries({ queryKey: TEAMS_KEY });
    },
    onError: () => setError("TEAM_UNKNOWN"),
  });
  const btn = "min-h-9 rounded-md border px-3 text-sm font-semibold disabled:opacity-50";
  return (
    <li className="rounded-lg border border-border p-4" data-admin-team={team.slug}>
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-3 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="min-w-0 flex-1">
          <span className="block font-display text-lg font-semibold text-foreground">
            {team.name}{" "}
            {team.tag ? <span className="text-muted-foreground">[{team.tag}]</span> : null}
          </span>
          <span className="block text-sm text-muted-foreground">
            /t/{team.slug} · {playerLabel(team.owner.nickname, team.owner.publicId)} ·{" "}
            {team.members} {t("team.admin.members")}
            {team.hasCoach ? ` · ${t("team.coach")}` : ""}
          </span>
        </span>
        <span
          className={cn(
            "rounded-full border px-3 py-1 text-xs font-semibold uppercase",
            team.status === "suspended"
              ? "border-destructive/60 text-destructive"
              : team.status === "active"
                ? "border-primary/60 text-primary"
                : "border-border text-muted-foreground",
          )}
        >
          {t(`team.status.${team.status}` as TranslationKey)}
        </span>
      </button>
      {open ? (
        <div className="mt-4 space-y-3">
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted-foreground">{t("team.admin.public")}</dt>
              <dd className="text-foreground">{team.isPublic ? t("team.yes") : t("team.no")}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("team.admin.recruiting")}</dt>
              <dd className="text-foreground">{team.recruiting ? t("team.yes") : t("team.no")}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("team.admin.created")}</dt>
              <dd className="text-foreground">{fmt(team.createdAt, intlTag)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t("team.admin.lastActivity")}</dt>
              <dd className="text-foreground">{fmt(team.lastActivityAt, intlTag)}</dd>
            </div>
          </dl>
          {team.purgeAfter && team.status === "archived" ? (
            <p className="text-sm text-muted-foreground" data-purge-after>
              {t("team.admin.purgeAfter")}: {fmt(team.purgeAfter, intlTag)}
            </p>
          ) : null}
          {team.suspendedReason ? (
            <p className="text-sm text-destructive">
              {t("team.act.reason")}: {team.suspendedReason}
            </p>
          ) : null}
          <input
            className={input}
            placeholder={t("team.admin.reasonPlaceholder")}
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            aria-label={t("team.act.reason")}
          />
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`team.err.${error}` as TranslationKey)}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {team.status === "active" ? (
              <button
                type="button"
                disabled={!reason.trim() || act.isPending}
                className={cn(btn, "border-destructive/60 text-destructive")}
                onClick={() => act.mutate("suspend")}
                data-team-suspend
              >
                {t("team.admin.suspend")}
              </button>
            ) : null}
            {team.status === "suspended" ? (
              <button
                type="button"
                disabled={!reason.trim() || act.isPending}
                className={cn(btn, "border-primary/60 text-primary")}
                onClick={() => act.mutate("reactivate")}
                data-team-reactivate
              >
                {t("team.admin.reactivate")}
              </button>
            ) : null}
            <button
              type="button"
              disabled={!reason.trim() || act.isPending}
              className={cn(btn, "border-border text-foreground")}
              onClick={() => act.mutate(team.publishBlocked ? "unblock_publish" : "block_publish")}
            >
              {team.publishBlocked ? t("team.admin.unblockPublish") : t("team.admin.blockPublish")}
            </button>
            <button
              type="button"
              disabled={!reason.trim() || act.isPending}
              className={cn(btn, "border-border text-foreground")}
              onClick={() =>
                act.mutate(team.recruitingBlocked ? "unblock_recruiting" : "block_recruiting")
              }
            >
              {team.recruitingBlocked
                ? t("team.admin.unblockRecruiting")
                : t("team.admin.blockRecruiting")}
            </button>
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              {t("team.admin.history")}
            </p>
            <History teamId={team.id} />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** G3: flag as read by the production server + recent team-demo distributions (counts only). */
function FanoutStatusPanel() {
  const t = useT();
  const { intlTag } = useI18n();
  const q = useQuery({
    queryKey: ["team", "admin", "fanout"],
    queryFn: () => adminTeamFanoutStatus(),
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">…</p>;
  if (!q.data?.ok)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t("team.err.TEAM_FORBIDDEN")}
      </p>
    );
  const s = q.data.data;
  return (
    <AdminPanel title={t("team.admin.fanout.title")}>
      <div className="space-y-3 text-sm" data-fanout-status={s.enabled ? "enabled" : "disabled"}>
        <p className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground">{t("team.admin.fanout.flag")}</span>
          <span
            className={cn(
              "rounded-full border px-2 py-0.5 text-xs font-semibold uppercase",
              s.enabled
                ? "border-primary/50 bg-primary/10 text-foreground"
                : "border-border text-muted-foreground",
            )}
            data-fanout-flag
          >
            {s.enabled ? t("team.admin.fanout.on") : t("team.admin.fanout.off")}
          </span>
        </p>
        <p className="text-muted-foreground">{t("team.admin.fanout.note")}</p>
        <p>
          {t("team.admin.fanout.demos")}: <strong>{s.teamDemos30d}</strong>
        </p>
        {s.recent.length === 0 ? (
          <p className="text-muted-foreground" data-fanout-empty>
            {t("team.admin.fanout.empty")}
          </p>
        ) : (
          <ul className="space-y-2" data-fanout-recent>
            {s.recent.map((r, i) => (
              <li key={i} className="rounded-md border border-border p-2">
                <span className="font-medium text-foreground">{r.teamName}</span>{" "}
                <span className="text-xs text-muted-foreground">
                  {new Intl.DateTimeFormat(intlTag, {
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(new Date(r.at))}
                </span>
                <span className="mt-1 block font-mono text-xs text-foreground">
                  {Object.entries(r.results)
                    .map(([k, n]) => `${k} × ${n}`)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AdminPanel>
  );
}

export function TeamAdminPanel() {
  const t = useT();
  const [tab, setTab] = useState<"requests" | "teams" | "fanout">("requests");
  const [filter, setFilter] = useState<"open" | "all">("open");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<"all" | "active" | "suspended" | "archived" | "purged">(
    "all",
  );
  const requests = useQuery({
    queryKey: [...REQ_KEY, filter],
    queryFn: () => adminListTeamRequests({ data: { status: filter } }),
  });
  const teams = useQuery({
    queryKey: TEAMS_KEY,
    queryFn: () => adminListTeams(),
    enabled: tab === "teams",
  });
  const teamRows = useMemo(() => {
    const rows = teams.data?.ok ? teams.data.data : [];
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (status === "all" || r.status === status) &&
        (!q ||
          r.name.toLowerCase().includes(q) ||
          r.slug.includes(q) ||
          (r.owner.nickname ?? "").toLowerCase().includes(q)),
    );
  }, [teams.data, search, status]);
  const tabBtn = (id: "requests" | "teams" | "fanout", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      onClick={() => setTab(id)}
      className={cn(
        "min-h-10 border-b-2 px-4 text-sm font-semibold uppercase tracking-wide",
        tab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground",
      )}
    >
      {label}
    </button>
  );
  return (
    <div className="space-y-4">
      <div role="tablist" className="flex gap-2 border-b border-border">
        {tabBtn("requests", t("team.admin.tabRequests"))}
        {tabBtn("teams", t("team.admin.tabTeams"))}
        {tabBtn("fanout", t("team.admin.tabFanout"))}
      </div>
      {tab === "fanout" ? <FanoutStatusPanel /> : null}
      {tab === "requests" ? (
        <AdminPanel title={t("team.admin.tabRequests")}>
          <div className="mb-3 flex gap-2">
            {(["open", "all"] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={cn(
                  "min-h-9 rounded-md border px-3 text-sm",
                  filter === f
                    ? "border-primary text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {t(`team.admin.filter.${f}` as TranslationKey)}
              </button>
            ))}
          </div>
          {requests.isLoading ? (
            <p className="text-sm text-muted-foreground">…</p>
          ) : requests.data && !requests.data.ok ? (
            <p role="alert" className="text-sm text-destructive">
              {t(`team.err.${requests.data.error}` as TranslationKey)}
            </p>
          ) : (requests.data?.ok ? requests.data.data : []).length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("team.admin.noRequests")}</p>
          ) : (
            <ul className="space-y-3">
              {(requests.data?.ok ? requests.data.data : []).map((r) => (
                <RequestRow key={r.id} r={r} />
              ))}
            </ul>
          )}
        </AdminPanel>
      ) : (
        <AdminPanel title={t("team.admin.tabTeams")}>
          <div className="mb-3 flex flex-wrap gap-2">
            <input
              className={cn(input, "max-w-xs")}
              placeholder={t("team.admin.search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label={t("team.admin.search")}
            />
            <select
              className={cn(input, "max-w-[12rem]")}
              value={status}
              onChange={(e) => setStatus(e.target.value as typeof status)}
              aria-label={t("team.admin.statusFilter")}
            >
              <option value="all">{t("team.admin.filter.all")}</option>
              <option value="active">{t("team.status.active")}</option>
              <option value="suspended">{t("team.status.suspended")}</option>
              <option value="archived">{t("team.status.archived")}</option>
              <option value="purged">{t("team.status.purged")}</option>
            </select>
          </div>
          {teams.isLoading ? (
            <p className="text-sm text-muted-foreground">…</p>
          ) : teamRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("team.admin.noTeams")}</p>
          ) : (
            <ul className="space-y-3">
              {teamRows.map((r) => (
                <TeamRow key={r.id} team={r} />
              ))}
            </ul>
          )}
        </AdminPanel>
      )}
    </div>
  );
}
