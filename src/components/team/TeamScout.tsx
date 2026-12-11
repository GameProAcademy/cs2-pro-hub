/**
 * CS2 PRO TIMES — Player Finder (T6). Lists LFT players with a public profile, the fit
 * (cs2.team-candidate-fit.v1 — a match of declared preferences, not a skill rating) and the
 * individual CS2 PRO Score exactly as pro-score-v1 reports it. Shortlist (private to the team),
 * invite by public ID and tryouts. Requires `invite` or `manage_applications` (tryouts: the latter).
 */
import { compareFull, toggleCompare } from "@/lib/team/scoutCompare";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Star } from "lucide-react";
import { useState, type ReactNode } from "react";

import { CountryFlag } from "@/components/common/CountryFlag";
import { UserAvatar } from "@/components/common/UserAvatar";
import { DayChips, PeriodChips, RoleChips } from "@/components/team/FinderChips";
import { LanguageName } from "@/components/team/LanguageName";
import { SCOUT_START, ScoutFilterBar, type ScoutUiFilters } from "@/components/team/ScoutFilters";
import { useT, type TranslationKey } from "@/i18n";
import { mapDisplayName } from "@/lib/cs2/maps";
import type { FitPart } from "@/lib/team/candidateFit";
import { COMPETITIVE_GOALS, type TeamErrorCode } from "@/lib/team/teamCore";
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

/**
 * "Por que combina" — the fit breakdown (cs2.team-candidate-fit.v1), collapsible, full width.
 */
function FitWhy({ p }: { p: ScoutPlayer }) {
  const t = useT();
  const why = useFitReason();
  const good = p.fit.parts.filter((x) => x.mark === "yes" || x.mark === "partial");
  return (
    <details className="group rounded-lg border border-border/70 bg-background/40" data-fit-badge>
      <summary
        className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 px-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground hover:text-foreground"
        data-fit={p.fit.fit ?? "na"}
      >
        <span>
          {t("team.scout.card.why")}
          <span className="ml-2 font-mono text-primary">
            {good.length}/{p.fit.parts.length}
          </span>
        </span>
        <ChevronDown
          className="size-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <ul className="space-y-1 px-3 pb-3 text-xs" data-fit-parts>
        {p.fit.parts.map((part) => (
          <li key={part.component} className="flex gap-2" data-mark={part.mark}>
            <span
              aria-hidden
              className={cn(
                "w-3 font-bold",
                part.mark === "yes"
                  ? "text-primary"
                  : part.mark === "no"
                    ? "text-destructive"
                    : "text-foreground",
              )}
            >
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
        <p className="px-3 pb-3 text-xs text-foreground" data-fit-why>
          {t("team.scout.recommendedBecause")} {good.map(why).join("; ")}
        </p>
      ) : null}
    </details>
  );
}

/** A HUD stat tile (score / affinity). */
function StatTile({
  label,
  value,
  meter,
  accent = false,
  dataAttr,
}: {
  label: string;
  value: string;
  /** 0–100: draws a lime bar under the value. */
  meter?: number | null;
  accent?: boolean;
  dataAttr: Record<string, string>;
}) {
  return (
    <div
      className={cn(
        "relative min-w-0 overflow-hidden rounded-lg border px-3 py-2",
        accent ? "border-primary/50 bg-primary/10" : "border-border bg-background/40",
      )}
      {...dataAttr}
    >
      <span className="block truncate font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "block font-display text-2xl font-bold leading-tight tabular-nums",
          accent ? "text-primary" : "text-foreground",
        )}
      >
        {value}
      </span>
      {meter !== undefined ? (
        <span aria-hidden className="mt-1 block h-1 overflow-hidden rounded-full bg-border">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.max(0, Math.min(100, meter ?? 0))}%` }}
          />
        </span>
      ) : null}
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      {children}
    </div>
  );
}

/**
 * Scout player card — CS2 gamer layout (UX mobile 1.0 follow-up): photo with the main role, nick,
 * status, region and country flag; HUD tiles for CS2 PRO Score and Afinidade (with a meter);
 * roles, availability, maps and languages (flag + name) as labelled sections; the fit breakdown
 * collapsible; touch-size actions. Phones: photo · identity · star, then the two tiles side by
 * side; from `md`: photo · identity · tiles · star in one header row. Data and actions unchanged.
 */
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
  const roleLabel = (r: string) =>
    t(r === "coach" ? "team.coach" : (`team.role.${r}` as TranslationKey));
  const nick = p.nickname || `${t("team.member.unnamed")} ${p.publicId}`;
  const none = <span className="text-sm text-muted-foreground">{t("team.scout.card.none")}</span>;
  return (
    <li
      className="group/card relative overflow-hidden rounded-xl border border-border bg-card bg-[linear-gradient(135deg,color-mix(in_oklch,var(--primary)_7%,transparent),transparent_42%)] transition-colors hover:border-primary/40"
      data-scout-player
    >
      {/* HUD accents: a lime edge whose strength follows the affinity, and a corner bracket. */}
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-1 bg-primary"
        style={{ opacity: p.fit.fit === null ? 0.25 : 0.25 + (p.fit.fit / 100) * 0.75 }}
      />
      <span
        aria-hidden
        className="pointer-events-none absolute right-2 top-2 size-6 rounded-tr-md border-r-2 border-t-2 border-primary/50"
      />
      <div className="space-y-4 p-4 pl-5 md:p-5 md:pl-6">
        <div
          className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 [grid-template-areas:'photo_id_star''stats_stats_stats'] md:grid-cols-[auto_minmax(0,1fr)_minmax(0,20rem)_auto] md:gap-4 md:[grid-template-areas:'photo_id_stats_star']"
          data-scout-card-head
        >
          <div className="relative [grid-area:photo]">
            <UserAvatar
              source={p.avatarUrl ?? null}
              name={nick}
              size={64}
              className="ring-2 ring-primary/40 ring-offset-2 ring-offset-card"
            />
            {p.primaryRole ? (
              <span
                className="absolute -bottom-2 left-1/2 max-w-[5.5rem] -translate-x-1/2 truncate rounded border border-primary/60 bg-card px-1.5 font-mono text-[10px] font-bold uppercase leading-4 tracking-wider text-primary"
                data-scout-role-badge
              >
                {roleLabel(p.primaryRole)}
              </span>
            ) : null}
          </div>
          <div className="min-w-0 [grid-area:id]">
            <a
              href={`/p/${p.publicId}`}
              className="break-words font-display text-lg font-bold uppercase leading-tight tracking-wide text-foreground hover:text-primary md:text-xl"
              data-scout-nick
            >
              {nick}
            </a>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wide text-primary">
                <span aria-hidden className="size-1.5 rounded-full bg-primary" />
                {t(`team.lft.status.${p.status}` as TranslationKey)}
              </span>
              {p.region ? (
                <span className="uppercase tracking-wide">
                  {t(`team.region.${p.region}` as TranslationKey)}
                </span>
              ) : null}
              {p.country ? (
                <span className="inline-flex items-center gap-1">
                  <CountryFlag code={p.country} />
                  <span className="uppercase">{p.country}</span>
                </span>
              ) : null}
            </div>
            {p.title ? (
              <p className="mt-1.5 break-words text-sm text-foreground" data-scout-title>
                {p.title}
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-2 [grid-area:stats]" data-scout-metrics>
            <StatTile
              label="CS2 PRO Score"
              value={p.proScore === null ? "—" : p.proScore.toFixed(1)}
              dataAttr={{ "data-pro-score": p.proScore === null ? "na" : String(p.proScore) }}
            />
            <StatTile
              label={t("team.scout.fit")}
              value={p.fit.fit === null ? "—" : `${p.fit.fit}%`}
              meter={p.fit.fit}
              accent
              dataAttr={{ "data-fit-tile": p.fit.fit === null ? "na" : String(p.fit.fit) }}
            />
          </div>
          <button
            type="button"
            aria-pressed={p.favorite}
            aria-label={t(p.favorite ? "team.scout.unfavorite" : "team.scout.favorite")}
            className={cn(
              "inline-flex size-10 items-center justify-center rounded-md border transition-colors [grid-area:star] disabled:opacity-50",
              p.favorite
                ? "border-primary bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:border-primary/50 hover:text-foreground",
            )}
            onClick={() => fav.mutate()}
            disabled={fav.isPending}
          >
            <Star className={cn("size-4", p.favorite && "fill-current")} />
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-2" data-scout-card-body>
          <Section label={t("team.scout.card.roles")}>
            {roles.length ? (
              <RoleChips roles={roles} selected={p.primaryRole ? [p.primaryRole] : []} />
            ) : (
              none
            )}
          </Section>
          <Section label={t("team.scout.card.availability")}>
            {p.days.length || p.periods.length ? (
              <div className="flex flex-wrap gap-2">
                <DayChips days={p.days} />
                <PeriodChips periods={p.periods} />
              </div>
            ) : (
              none
            )}
          </Section>
          <Section label={t("team.scout.card.maps")}>
            {p.maps.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {p.maps.map((m) => (
                  <li
                    key={m}
                    className="rounded border border-border px-2 py-1 font-mono text-xs font-semibold uppercase tracking-wide text-foreground"
                  >
                    {mapDisplayName(m)}
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Section>
          <Section label={t("team.scout.card.languages")}>
            {p.languages.length ? (
              <ul className="flex flex-wrap gap-x-3 gap-y-1.5 text-sm text-foreground">
                {p.languages.map((l) => (
                  <li key={l}>
                    <LanguageName code={l} />
                  </li>
                ))}
              </ul>
            ) : (
              none
            )}
          </Section>
        </div>

        {p.wantsStarter || p.wantsSubstitute ? (
          <div className="flex flex-wrap gap-2">
            {p.wantsStarter ? (
              <span className="rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-foreground">
                {t("team.lft.wantsStarter")}
              </span>
            ) : null}
            {p.wantsSubstitute ? (
              <span className="rounded-full border border-border px-2.5 py-1 text-xs font-semibold text-foreground">
                {t("team.lft.wantsSubstitute")}
              </span>
            ) : null}
          </div>
        ) : null}
        {p.bio ? (
          <p className="line-clamp-4 whitespace-pre-line text-sm text-muted-foreground">{p.bio}</p>
        ) : null}

        <FitWhy p={p} />

        {/* Touch-size actions; phones: Convidar full width, then Comparar and Marcar tryout. */}
        <div
          className="grid grid-cols-2 gap-2 border-t border-border/70 pt-4 sm:flex sm:flex-wrap sm:items-center"
          data-scout-actions
        >
          <button
            type="button"
            className={cn(
              btn,
              "col-span-2 min-h-10 border-primary bg-primary px-5 text-primary-foreground sm:col-span-1",
            )}
            onClick={() => invite.mutate()}
            disabled={invite.isPending}
          >
            {t("team.scout.invite")}
          </button>
          <button
            type="button"
            aria-pressed={compared}
            disabled={!compared && compareFull}
            onClick={onCompare}
            className={cn(
              btn,
              "min-h-10 inline-flex items-center justify-center gap-2",
              compared ? "border-primary bg-primary/15 text-primary" : "border-border",
              canTryout ? "" : "col-span-2 sm:col-span-1",
            )}
            data-scout-compare
          >
            <span
              aria-hidden
              className={cn(
                "inline-flex size-4 items-center justify-center rounded-sm border",
                compared ? "border-primary bg-primary text-primary-foreground" : "border-border",
              )}
            >
              {compared ? <Check className="size-3" /> : null}
            </span>
            {t("team.scout.compare")}
          </button>
          {canTryout ? (
            <button
              type="button"
              className={cn(btn, "min-h-10 border-border")}
              onClick={() => setShowTryout((v) => !v)}
            >
              {t("team.scout.tryout")}
            </button>
          ) : null}
          <a
            href={`/p/${p.publicId}`}
            className="col-span-2 inline-flex min-h-10 items-center justify-center text-sm font-semibold text-muted-foreground hover:text-primary sm:col-span-1 sm:ml-auto"
          >
            {t("team.scout.card.profile")} →
          </a>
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
              className={cn(btn, "min-h-10 border-primary text-primary")}
              disabled={!when || tryout.isPending}
              onClick={() => tryout.mutate()}
            >
              {t("team.scout.tryoutConfirm")}
            </button>
          </div>
        ) : null}
        {done ? <p className="text-sm text-primary">{done}</p> : null}
        <ErrorLine code={error} />
      </div>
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
  const [f, setF] = useState<ScoutUiFilters>(SCOUT_START);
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
  if (q.data && !q.data.ok) return <ErrorLine code={q.data.error} />;
  const page = q.data?.ok ? q.data.data : null;
  return (
    <div className="space-y-6">
      <ScoutFilterBar f={f} setF={setF} />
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
              compareFull={compareFull(cmp)}
              onCompare={() => setCmp((c) => toggleCompare(c, p.publicId))}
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
