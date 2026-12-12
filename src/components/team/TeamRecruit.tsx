/**
 * CS2 PRO TIMES — team recruitment (T5): the listing (openings, roles, level range, schedule,
 * instructions, recruiting on/off) and the applications inbox. Owner or delegated permissions
 * (`publish_listing`, `manage_applications`); the RPCs enforce the same rules.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { DayChips, PeriodChips, RoleChips, toggle } from "@/components/team/FinderChips";
import { HudCard, HudPhoto } from "@/components/team/HudCard";
import { LanguageName } from "@/components/team/LanguageName";
import { useT, type TranslationKey } from "@/i18n";
import { TEAM_LANGUAGES, type TeamErrorCode } from "@/lib/team/teamCore";
import {
  CS2_MAPS,
  decideApplication,
  getTeamRecruitment,
  listTeamApplications,
  saveTeamRecruitment,
  type FinderRole,
  type Listing,
  type TeamApplicationRow,
} from "@/lib/team/teamFinder.functions";
import { cn } from "@/lib/utils";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

const EMPTY_LISTING: Listing = {
  roles: [],
  starterSlots: 0,
  substituteSlots: 0,
  coachSlot: false,
  scoreMin: null,
  scoreMax: null,
  languages: [],
  maps: [],
  days: [],
  periods: [],
  requirements: "",
  instructions: "",
};

function ListingEditor({
  teamId,
  recruiting,
  blocked,
  listing,
}: {
  teamId: string;
  recruiting: boolean;
  blocked: boolean;
  listing: Listing | null;
}) {
  const t = useT();
  const qc = useQueryClient();
  const [l, setL] = useState<Listing>(listing ?? EMPTY_LISTING);
  const [on, setOn] = useState(recruiting);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const save = useMutation({
    mutationFn: () => saveTeamRecruitment({ data: { teamId, recruiting: on, listing: l } }),
    onSuccess: (r) => {
      if (!r.ok) {
        setError(r.error);
        setSaved(false);
        return;
      }
      setError(null);
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ["team", "recruitment", teamId] });
    },
  });
  const num = (v: string, max: number) => (v === "" ? null : Math.max(0, Math.min(max, Number(v))));
  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-listing-editor>
      <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        {t("team.rec.listing")}
      </h2>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={on}
          disabled={blocked}
          onChange={(e) => setOn(e.target.checked)}
          data-recruiting-toggle
        />
        <span>
          <span className="block font-semibold text-foreground">{t("team.rec.recruiting")}</span>
          <span className="block text-muted-foreground">
            {blocked ? t("team.err.TEAM_RECRUITING_BLOCKED") : t("team.rec.recruitingHint")}
          </span>
        </span>
      </label>
      <div className="space-y-1 text-sm">
        <span className="font-medium text-foreground">{t("team.finder.rolesWanted")}</span>
        <RoleChips
          selected={l.roles}
          onToggle={(r) => setL((l) => ({ ...l, roles: toggle(l.roles, r as FinderRole) }))}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.roster.starters")}</span>
          <input
            type="number"
            min={0}
            max={5}
            className={field}
            value={l.starterSlots}
            onChange={(e) => setL({ ...l, starterSlots: num(e.target.value, 5) ?? 0 })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.roster.subs")}</span>
          <input
            type="number"
            min={0}
            max={2}
            className={field}
            value={l.substituteSlots}
            onChange={(e) => setL({ ...l, substituteSlots: num(e.target.value, 2) ?? 0 })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.rec.scoreMin")}</span>
          <input
            type="number"
            min={0}
            max={100}
            className={field}
            value={l.scoreMin ?? ""}
            onChange={(e) => setL({ ...l, scoreMin: num(e.target.value, 100) })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.rec.scoreMax")}</span>
          <input
            type="number"
            min={0}
            max={100}
            className={field}
            value={l.scoreMax ?? ""}
            onChange={(e) => setL({ ...l, scoreMax: num(e.target.value, 100) })}
          />
        </label>
      </div>
      <label className="flex min-h-9 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={l.coachSlot}
          onChange={(e) => setL({ ...l, coachSlot: e.target.checked })}
        />
        {t("team.rec.coachSlot")}
      </label>
      <div className="space-y-1 text-sm">
        <span className="font-medium text-foreground">{t("team.lft.days")}</span>
        <DayChips
          days={l.days}
          onToggle={(d) => setL((l) => ({ ...l, days: toggle(l.days, d) }))}
        />
        <PeriodChips
          periods={l.periods}
          onToggle={(p) =>
            setL((l) => ({ ...l, periods: toggle(l.periods, p as Listing["periods"][number]) }))
          }
        />
      </div>
      <div className="flex flex-wrap gap-1">
        {CS2_MAPS.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={l.maps.includes(m)}
            onClick={() => setL((l) => ({ ...l, maps: toggle(l.maps, m) }))}
            className={cn(
              "min-h-9 rounded border px-2 text-xs font-semibold uppercase",
              l.maps.includes(m)
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border text-muted-foreground",
            )}
          >
            {m}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        {TEAM_LANGUAGES.map((x) => (
          <button
            key={x}
            type="button"
            aria-pressed={l.languages.includes(x)}
            onClick={() => setL((l) => ({ ...l, languages: toggle(l.languages, x) }))}
            className={cn(
              "min-h-9 rounded border px-2.5 text-sm font-medium",
              l.languages.includes(x)
                ? "border-primary bg-primary/15 text-foreground"
                : "border-border text-muted-foreground",
            )}
            data-team-language={x}
          >
            <LanguageName code={x} />
          </button>
        ))}
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-foreground">{t("team.rec.requirements")}</span>
        <textarea
          className={cn(field, "h-20 py-2")}
          value={l.requirements}
          maxLength={1000}
          onChange={(e) => setL({ ...l, requirements: e.target.value })}
        />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-foreground">{t("team.finder.instructions")}</span>
        <textarea
          className={cn(field, "h-24 py-2")}
          value={l.instructions}
          maxLength={1000}
          onChange={(e) => setL({ ...l, instructions: e.target.value })}
        />
      </label>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t(`team.err.${error}` as TranslationKey)}
        </p>
      ) : saved ? (
        <p role="status" className="text-sm text-primary">
          {t("team.set.saved")}
        </p>
      ) : null}
      <button
        type="button"
        className="min-h-10 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        disabled={save.isPending}
        onClick={() => save.mutate()}
        data-listing-save
      >
        {t("team.set.save")}
      </button>
    </section>
  );
}

function ApplicationCard({ a }: { a: TeamApplicationRow }) {
  const t = useT();
  const qc = useQueryClient();
  const [note, setNote] = useState("");
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const decide = useMutation({
    mutationFn: (status: "viewed" | "in_review" | "tryout_invited" | "rejected" | "accepted") =>
      decideApplication({ data: { applicationId: a.id, status, note: note.trim() || null } }),
    onSuccess: (r) => {
      if (!r.ok) return setError(r.error);
      setError(null);
      void qc.invalidateQueries({ queryKey: ["team", "applications"] });
    },
  });
  const open = ["sent", "viewed", "in_review", "tryout_invited"].includes(a.status);
  const nick = a.applicant.nickname || t("team.member.unnamed");
  const btn = "min-h-9 rounded-md border px-3 text-sm font-semibold disabled:opacity-50";
  return (
    <HudCard edge={open ? 0.8 : 0.3} attrs={{ "data-application": a.status }}>
      <div className="space-y-3 p-4 pl-5">
        {/* UX 1.1: photo and nick always beside each other (playerIdentity.server.ts). */}
        <div className="flex items-start gap-3 pr-6">
          <HudPhoto src={a.applicant.avatarUrl} name={nick} size={56} />
          <div className="min-w-0 flex-1 space-y-1.5">
            {a.applicant.publicId ? (
              <a
                href={`/p/${a.applicant.publicId}`}
                className="break-words font-display text-lg font-bold uppercase leading-tight tracking-wide text-foreground hover:text-primary"
                data-application-nick
              >
                {nick}
              </a>
            ) : (
              <span
                className="block break-words font-display text-lg font-bold uppercase leading-tight tracking-wide text-foreground"
                data-application-nick
              >
                {nick}
              </span>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <RoleChips roles={[a.role]} selected={[a.role]} />
              <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold uppercase">
                {t(`team.app.status.${a.status}` as TranslationKey)}
              </span>
            </div>
          </div>
        </div>
        <p className="whitespace-pre-line text-sm text-foreground">{a.message}</p>
        {a.experience ? <p className="text-sm text-muted-foreground">{a.experience}</p> : null}
        <div className="flex flex-wrap gap-4">
          <DayChips days={a.days} />
          <PeriodChips periods={a.periods} />
        </div>
        {open ? (
          <>
            <input
              className={field}
              placeholder={t("team.rec.notePlaceholder")}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              {a.status === "sent" ? (
                <button
                  type="button"
                  className={cn(btn, "border-border")}
                  onClick={() => decide.mutate("viewed")}
                >
                  {t("team.rec.markViewed")}
                </button>
              ) : null}
              <button
                type="button"
                className={cn(btn, "border-border")}
                onClick={() => decide.mutate("in_review")}
              >
                {t("team.rec.inReview")}
              </button>
              <button
                type="button"
                className={cn(btn, "border-border")}
                onClick={() => decide.mutate("tryout_invited")}
              >
                {t("team.rec.tryout")}
              </button>
              <button
                type="button"
                className={cn(btn, "border-primary/60 text-primary")}
                onClick={() => decide.mutate("accepted")}
                data-application-accept
              >
                {t("team.rec.accept")}
              </button>
              <button
                type="button"
                className={cn(btn, "border-destructive/60 text-destructive")}
                onClick={() => decide.mutate("rejected")}
              >
                {t("team.rec.reject")}
              </button>
            </div>
          </>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {t(`team.err.${error}` as TranslationKey)}
          </p>
        ) : null}
      </div>
    </HudCard>
  );
}

export function TeamRecruit({ teamId }: { teamId: string }) {
  const t = useT();
  const rec = useQuery({
    queryKey: ["team", "recruitment", teamId],
    queryFn: () => getTeamRecruitment({ data: { teamId } }),
  });
  const apps = useQuery({
    queryKey: ["team", "applications", teamId],
    queryFn: () => listTeamApplications({ data: { teamId } }),
    enabled: rec.data?.ok === true && rec.data.data.canManage,
  });
  if (rec.isLoading)
    return <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />;
  if (!rec.data?.ok)
    return <p className="text-sm text-muted-foreground">{t("team.err.TEAM_FORBIDDEN")}</p>;
  const r = rec.data.data;
  return (
    <div className="space-y-6" data-team-recruit>
      {r.canEdit ? (
        <ListingEditor
          teamId={teamId}
          recruiting={r.recruiting}
          blocked={r.blocked}
          listing={r.listing}
        />
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.rec.noEdit")}</p>
      )}
      {r.canManage ? (
        <section className="space-y-3">
          <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-foreground">
            {t("team.rec.applications")}
          </h2>
          {apps.data?.ok && apps.data.data.length ? (
            <ul className="grid gap-3 xl:grid-cols-2" data-application-list>
              {apps.data.data.map((a) => (
                <ApplicationCard key={a.id} a={a} />
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t("team.rec.noApplications")}</p>
          )}
        </section>
      ) : null}
    </div>
  );
}
