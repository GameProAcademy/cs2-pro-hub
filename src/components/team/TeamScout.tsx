/**
 * CS2 PRO TIMES — Player Finder (T6). Lists LFT players with a public profile, the fit
 * (cs2.team-candidate-fit.v1 — a match of declared preferences, not a skill rating) and the
 * individual CS2 PRO Score exactly as pro-score-v1 reports it. Shortlist (private to the team),
 * invite by public ID and tryouts. Requires `invite` or `manage_applications` (tryouts: the latter).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { useState } from "react";

import { DayChips, PeriodChips, RoleChips } from "@/components/team/FinderChips";
import { useT, type TranslationKey } from "@/i18n";
import type { FitPart } from "@/lib/team/candidateFit";
import {
  COMPETITIVE_GOALS,
  TEAM_LANGUAGES,
  TEAM_REGIONS,
  type TeamErrorCode,
} from "@/lib/team/teamCore";
import { CS2_MAPS, FINDER_ROLES, PERIODS } from "@/lib/team/teamFinder.functions";
import { inviteByPublicId } from "@/lib/team/teamInvites.functions";
import {
  listScoutPlayers,
  listTeamTryouts,
  scheduleTryout,
  setTryoutResult,
  toggleFavorite,
  updateTryout,
  type ScoutFilters,
  type ScoutPlayer,
  type TeamTryoutRow,
} from "@/lib/team/teamScout.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn = "min-h-9 rounded-md border px-3 text-sm font-semibold disabled:opacity-50";

type F = Omit<ScoutFilters, "teamId">;
const START: F = {
  role: null,
  region: null,
  language: null,
  map: null,
  day: null,
  period: null,
  scoreMin: null,
  scoreMax: null,
  goal: null,
  slot: "any",
  favoritesOnly: false,
  sort: "fit",
};

function ErrorLine({ code }: { code: TeamErrorCode | null }) {
  const t = useT();
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(`team.err.${code}` as TranslationKey)}
    </p>
  );
}

const MARK = { yes: "✓", partial: "~", no: "✗", unknown: "–" } as const;

/** Factual reason line for one criterion (never an inference about skill). */
export function useFitReason() {
  const t = useT();
  const role = (r: string) =>
    t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey));
  return (part: FitPart): string => {
    const r = part.reason;
    if (!r) return t("team.scout.unknown");
    const v = r.values;
    switch (r.code) {
      case "role_main":
      case "role_secondary":
        return t(`team.scout.why.${r.code}` as TranslationKey).replace(
          "{x}",
          v.map(role).join(", "),
        );
      case "level_in":
      case "level_near":
      case "level_out":
        return t(`team.scout.why.${r.code}` as TranslationKey).replace("{x}", `${v[0]}–${v[1]}`);
      case "availability":
        return t("team.scout.why.availability").replace("{x}", v[0] ?? "0");
      case "language_common":
      case "maps_common":
        return t(`team.scout.why.${r.code}` as TranslationKey).replace("{x}", v.join(", ") || "—");
      default:
        return t(`team.scout.why.${r.code}` as TranslationKey);
    }
  };
}

function FitBadge({ p }: { p: ScoutPlayer }) {
  const t = useT();
  const why = useFitReason();
  const good = p.fit.parts.filter((x) => x.mark === "yes" || x.mark === "partial");
  return (
    <details className="group min-w-40">
      <summary
        className="cursor-pointer list-none rounded-md border border-primary/40 bg-primary/10 px-3 py-1 text-center"
        data-fit={p.fit.fit ?? "na"}
      >
        <span className="block text-xs uppercase tracking-wide text-muted-foreground">
          {t("team.scout.fit")}
        </span>
        <span className="text-lg font-bold text-foreground">
          {p.fit.fit === null ? "—" : `${p.fit.fit}%`}
        </span>
      </summary>
      <ul className="mt-2 space-y-1 text-xs" data-fit-parts>
        {p.fit.parts.map((part) => (
          <li key={part.component} className="flex gap-2" data-mark={part.mark}>
            <span aria-hidden className="w-3 font-bold text-foreground">
              {MARK[part.mark]}
            </span>
            <span className="text-muted-foreground">
              <span className="font-semibold text-foreground">
                {t(`team.scout.part.${part.component}` as TranslationKey)}
              </span>{" "}
              {part.points === null ? "" : `${part.points}/${part.max} · `}
              {why(part)}
            </span>
          </li>
        ))}
        <li className="pt-1 text-muted-foreground">{t("team.scout.fitNote")}</li>
      </ul>
      {good.length ? (
        <p className="mt-1 text-xs text-foreground" data-fit-why>
          {t("team.scout.recommendedBecause")} {good.map(why).join("; ")}
        </p>
      ) : null}
    </details>
  );
}

function PlayerCard({
  p,
  teamId,
  canTryout,
  compared,
  onCompare,
  compareFull,
}: {
  p: ScoutPlayer;
  teamId: string;
  canTryout: boolean;
  compared: boolean;
  onCompare: () => void;
  compareFull: boolean;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [when, setWhen] = useState("");
  const [showTryout, setShowTryout] = useState(false);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["team", "scout"] });
  const fav = useMutation({
    mutationFn: () =>
      toggleFavorite({ data: { teamId, publicId: p.publicId, on: !p.favorite, note: null } }),
    onSuccess: (r) => (r.ok ? (setError(null), refresh()) : setError(r.error)),
  });
  const invite = useMutation({
    mutationFn: () =>
      inviteByPublicId({
        data: {
          teamId,
          publicId: p.publicId,
          role: p.primaryRole === "coach" ? "coach" : "player",
        },
      }),
    onSuccess: (r) =>
      r.ok ? (setError(null), setDone(t("team.scout.invited"))) : setError(r.error),
  });
  const tryout = useMutation({
    mutationFn: () =>
      scheduleTryout({
        data: {
          teamId,
          publicId: p.publicId,
          applicationId: null,
          at: new Date(when).toISOString(),
          notes: "",
          role: p.primaryRole as ScoutFilters["role"],
        },
      }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      setShowTryout(false);
      setDone(t("team.scout.tryoutScheduled"));
      void qc.invalidateQueries({ queryKey: ["team", "tryouts"] });
    },
  });
  const roles = [p.primaryRole, ...p.secondaryRoles].filter((r): r is string => !!r);
  return (
    <li className="space-y-3 rounded-xl border border-border bg-card p-4" data-scout-player>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <a
            href={`/p/${p.publicId}`}
            className="text-base font-semibold text-foreground hover:text-primary"
          >
            {p.nickname || `${t("team.member.unnamed")} ${p.publicId}`}
          </a>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">
            {t(`team.lft.status.${p.status}` as TranslationKey)}
            {p.region ? ` · ${t(`team.region.${p.region}` as TranslationKey)}` : ""}
            {p.country ? ` · ${p.country}` : ""}
          </p>
          {p.title ? <p className="mt-1 text-sm text-foreground">{p.title}</p> : null}
        </div>
        <div className="rounded-md border border-border px-3 py-1 text-center">
          <span className="block text-xs uppercase tracking-wide text-muted-foreground">
            CS2 PRO Score
          </span>
          <span className="text-lg font-bold text-foreground" data-pro-score>
            {p.proScore === null ? "—" : p.proScore.toFixed(1)}
          </span>
        </div>
        <FitBadge p={p} />
        <button
          type="button"
          aria-pressed={p.favorite}
          aria-label={t(p.favorite ? "team.scout.unfavorite" : "team.scout.favorite")}
          className={cn(btn, "border-border", p.favorite && "border-primary text-primary")}
          onClick={() => fav.mutate()}
          disabled={fav.isPending}
        >
          <Star className={cn("h-4 w-4", p.favorite && "fill-current")} />
        </button>
      </div>
      {roles.length ? (
        <RoleChips roles={roles} selected={p.primaryRole ? [p.primaryRole] : []} />
      ) : null}
      <div className="flex flex-wrap gap-4">
        <DayChips days={p.days} />
        <PeriodChips periods={p.periods} />
      </div>
      <p className="text-xs text-muted-foreground">
        {[p.languages.join(", "), p.maps.join(", ")].filter(Boolean).join(" · ")}
        {p.wantsStarter ? ` · ${t("team.lft.wantsStarter")}` : ""}
        {p.wantsSubstitute ? ` · ${t("team.lft.wantsSubstitute")}` : ""}
      </p>
      {p.bio ? <p className="whitespace-pre-line text-sm text-foreground">{p.bio}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={cn(btn, "border-primary bg-primary text-primary-foreground")}
          onClick={() => invite.mutate()}
          disabled={invite.isPending}
        >
          {t("team.scout.invite")}
        </button>
        <label className="flex min-h-9 items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={compared}
            disabled={!compared && compareFull}
            onChange={onCompare}
          />
          {t("team.scout.compare")}
        </label>
        {canTryout ? (
          <button
            type="button"
            className={cn(btn, "border-border")}
            onClick={() => setShowTryout((v) => !v)}
          >
            {t("team.scout.tryout")}
          </button>
        ) : null}
      </div>
      {showTryout ? (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs text-muted-foreground">
            {t("team.scout.tryoutWhen")}
            <input
              type="datetime-local"
              className={field}
              value={when}
              onChange={(e) => setWhen(e.target.value)}
            />
          </label>
          <button
            type="button"
            className={cn(btn, "border-primary text-primary")}
            disabled={!when || tryout.isPending}
            onClick={() => tryout.mutate()}
          >
            {t("team.scout.tryoutConfirm")}
          </button>
        </div>
      ) : null}
      {done ? <p className="text-sm text-primary">{done}</p> : null}
      <ErrorLine code={error} />
    </li>
  );
}

function TryoutRow({ r }: { r: TeamTryoutRow }) {
  const t = useT();
  const qc = useQueryClient();
  const [notes, setNotes] = useState(r.notes);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const upd = useMutation({
    mutationFn: (status: "scheduled" | "done" | "cancelled" | "no_show") =>
      updateTryout({ data: { tryoutId: r.id, status, notes } }),
    onSuccess: (x) =>
      x.ok
        ? (setError(null), void qc.invalidateQueries({ queryKey: ["team", "tryouts"] }))
        : setError(x.error),
  });
  const result = useMutation({
    mutationFn: (res: "approved" | "rejected") =>
      setTryoutResult({ data: { tryoutId: r.id, result: res, notes } }),
    onSuccess: (x) =>
      x.ok
        ? (setError(null), void qc.invalidateQueries({ queryKey: ["team", "tryouts"] }))
        : setError(x.error),
  });
  return (
    <li className="space-y-2 rounded-lg border border-border p-3" data-tryout={r.status}>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold text-foreground">{r.nickname}</span>
        <span className="text-muted-foreground">{new Date(r.scheduledAt).toLocaleString()}</span>
        {r.role ? <RoleChips roles={[r.role]} selected={[r.role]} /> : null}
        <span
          className="rounded-full border border-primary/50 px-3 py-1 text-xs font-semibold uppercase text-primary"
          data-tryout-result={r.result}
        >
          {t(`team.tryout.result.${r.result}` as TranslationKey)}
        </span>
        <span className="ml-auto rounded-full border border-border px-3 py-1 text-xs font-semibold uppercase">
          {t(`team.tryout.status.${r.status}` as TranslationKey)}
        </span>
      </div>
      <input
        className={field}
        value={notes}
        maxLength={1000}
        placeholder={t("team.tryout.notes")}
        onChange={(e) => setNotes(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        {(["approved", "rejected"] as const).map((res) => (
          <button
            key={res}
            type="button"
            className={cn(
              btn,
              res === "approved" ? "border-primary text-primary" : "border-border",
            )}
            onClick={() => result.mutate(res)}
            disabled={result.isPending || r.result !== "pending"}
          >
            {t(`team.tryout.do.${res}` as TranslationKey)}
          </button>
        ))}
        {(["done", "no_show", "cancelled", "scheduled"] as const).map((s) => (
          <button
            key={s}
            type="button"
            className={cn(btn, "border-border", r.status === s && "border-primary text-primary")}
            onClick={() => upd.mutate(s)}
            disabled={upd.isPending}
          >
            {t(`team.tryout.status.${s}` as TranslationKey)}
          </button>
        ))}
      </div>
      <ErrorLine code={error} />
    </li>
  );
}

function ScoutCompare({ players }: { players: ScoutPlayer[] }) {
  const t = useT();
  const role = (r: string | null) =>
    r ? t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey)) : "—";
  const rows: Array<[string, (p: ScoutPlayer) => string]> = [
    ["CS2 PRO Score", (p) => (p.proScore === null ? "—" : p.proScore.toFixed(1))],
    [t("team.scout.fit"), (p) => (p.fit.fit === null ? "—" : `${p.fit.fit}%`)],
    [t("team.lft.primaryRole"), (p) => role(p.primaryRole)],
    [t("team.lft.secondaryRoles"), (p) => p.secondaryRoles.map(role).join(", ") || "—"],
    [t("team.pub.row.languages"), (p) => p.languages.join(", ") || "—"],
    [t("team.lft.maps"), (p) => p.maps.join(", ") || "—"],
    [
      t("team.lft.days"),
      (p) => p.days.map((d) => t(`team.day.${d}` as TranslationKey)).join(" ") || "—",
    ],
    [
      t("team.finder.period"),
      (p) => p.periods.map((x) => t(`team.period.${x}` as TranslationKey)).join(", ") || "—",
    ],
  ];
  return (
    <section className="space-y-2" data-scout-compare>
      <h2 className="text-lg font-semibold text-foreground">{t("team.scout.compareTitle")}</h2>
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="p-2 text-left text-xs uppercase text-muted-foreground" scope="col" />
              {players.map((p) => (
                <th
                  key={p.publicId}
                  scope="col"
                  className="p-2 text-left font-semibold text-foreground"
                >
                  {p.nickname || `${t("team.member.unnamed")} ${p.publicId}`}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, get]) => (
              <tr key={label} className="border-b border-border/60 last:border-0">
                <th
                  scope="row"
                  className="p-2 text-left text-xs font-semibold uppercase text-muted-foreground"
                >
                  {label}
                </th>
                {players.map((p) => (
                  <td key={p.publicId} className="p-2 text-foreground">
                    {get(p)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function TeamScout({ teamId }: { teamId: string }) {
  const t = useT();
  const [f, setF] = useState<F>(START);
  const [cmp, setCmp] = useState<string[]>([]);
  const q = useQuery({
    queryKey: ["team", "scout", teamId, f],
    queryFn: () => listScoutPlayers({ data: { teamId, ...f } }),
  });
  const tryouts = useQuery({
    queryKey: ["team", "tryouts", teamId],
    queryFn: () => listTeamTryouts({ data: { teamId } }),
    enabled: q.data?.ok === true && q.data.data.canTryout,
  });
  const sel = <K extends keyof F>(k: K, v: string) =>
    setF({ ...f, [k]: v === "" ? null : (v as F[K]) });
  if (q.data && !q.data.ok) return <ErrorLine code={q.data.error} />;
  const page = q.data?.ok ? q.data.data : null;
  return (
    <div className="space-y-6">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" data-scout-filters>
        <select
          className={field}
          value={f.role ?? ""}
          onChange={(e) => sel("role", e.target.value)}
          aria-label={t("team.finder.rolesWanted")}
        >
          <option value="">{t("team.finder.anyRole")}</option>
          {FINDER_ROLES.map((r) => (
            <option key={r} value={r}>
              {t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey))}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.region ?? ""}
          onChange={(e) => sel("region", e.target.value)}
          aria-label={t("team.act.f.region")}
        >
          <option value="">{t("team.finder.anyRegion")}</option>
          {TEAM_REGIONS.map((r) => (
            <option key={r} value={r}>
              {t(`team.region.${r}` as TranslationKey)}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.language ?? ""}
          onChange={(e) => sel("language", e.target.value)}
          aria-label={t("team.pub.row.languages")}
        >
          <option value="">{t("team.finder.anyLanguage")}</option>
          {TEAM_LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.map ?? ""}
          onChange={(e) => sel("map", e.target.value)}
          aria-label={t("team.lft.maps")}
        >
          <option value="">{t("team.finder.anyMap")}</option>
          {CS2_MAPS.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.day ?? ""}
          onChange={(e) =>
            setF({ ...f, day: e.target.value === "" ? null : Number(e.target.value) })
          }
          aria-label={t("team.lft.days")}
        >
          <option value="">{t("team.finder.anyDay")}</option>
          {[0, 1, 2, 3, 4, 5, 6].map((d) => (
            <option key={d} value={d}>
              {t(`team.dayFull.${d}` as TranslationKey)}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.period ?? ""}
          onChange={(e) => sel("period", e.target.value)}
          aria-label={t("team.finder.period")}
        >
          <option value="">{t("team.finder.anyPeriod")}</option>
          {PERIODS.map((p) => (
            <option key={p} value={p}>
              {t(`team.period.${p}` as TranslationKey)}
            </option>
          ))}
        </select>
        <select
          className={field}
          value={f.sort}
          onChange={(e) => setF({ ...f, sort: e.target.value as F["sort"] })}
          aria-label={t("team.scout.sort")}
        >
          {(["fit", "score", "recent"] as const).map((s) => (
            <option key={s} value={s}>
              {t(`team.scout.sort.${s}` as TranslationKey)}
            </option>
          ))}
        </select>
        <label className="flex min-h-10 items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={f.favoritesOnly}
            onChange={(e) => setF({ ...f, favoritesOnly: e.target.checked })}
          />
          {t("team.scout.favoritesOnly")}
        </label>
      </div>
      {page && !page.hasListing ? (
        <p className="rounded-md border border-border bg-muted/30 p-3 text-sm text-muted-foreground">
          {t("team.scout.noListing")}{" "}
          <a href="/team/recruit" className="font-semibold text-primary">
            {t("team.nav.recruit")}
          </a>
        </p>
      ) : null}
      {q.isLoading ? (
        <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />
      ) : page?.players.length ? (
        <ul className="space-y-3" data-scout-list>
          {page.players.map((p) => (
            <PlayerCard
              key={p.publicId}
              p={p}
              teamId={teamId}
              canTryout={page.canTryout}
              compared={cmp.includes(p.publicId)}
              compareFull={cmp.length >= 4}
              onCompare={() =>
                setCmp((c) =>
                  c.includes(p.publicId)
                    ? c.filter((x) => x !== p.publicId)
                    : [...c, p.publicId].slice(0, 4),
                )
              }
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.scout.empty")}</p>
      )}
      {page && cmp.length >= 2 ? (
        <ScoutCompare players={page.players.filter((p) => cmp.includes(p.publicId))} />
      ) : null}
      {page?.canTryout ? (
        <section className="space-y-3" data-tryouts>
          <h2 className="text-lg font-semibold text-foreground">{t("team.tryout.title")}</h2>
          {tryouts.data?.ok && tryouts.data.data.length ? (
            <ul className="space-y-2">
              {tryouts.data.data.map((r) => (
                <TryoutRow key={r.id} r={r} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("team.tryout.empty")}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
