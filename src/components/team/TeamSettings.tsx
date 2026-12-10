/**
 * CS2 PRO TIMES — T3 settings. Every member: own preferences (public association, demo
 * distribution opt-out) and leaving. Owner only: official name/TAG, coach mode, team profile and
 * contacts, roster (roles, starters/subs, coach, permissions, remove, transfer) and dissolution.
 * Confirmations are inline (no blocking browser dialogs).
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";

import { CountryFlag } from "@/components/common/CountryFlag";
import { CountrySelect } from "@/components/team/CountrySelect";
import { TeamG3Explainer } from "@/components/team/TeamDashboard";
import { useI18n, useT, type TranslationKey } from "@/i18n";
import { languageOption, regionOfCountry, type TeamRegion } from "@/lib/team/teamRegions";
import {
  COACH_MODES,
  COMPETITIVE_GOALS,
  SPORT_ROLES,
  TEAM_LANGUAGES,
  TEAM_PERMISSIONS,
  TEAM_REGIONS,
  type SportRole,
  type TeamErrorCode,
} from "@/lib/team/teamCore";
import type { MyTeamView, TeamMemberView } from "@/lib/team/teamCore.functions";
import {
  archiveTeam,
  CONTACT_FIELDS,
  leaveTeam,
  removeMember,
  renameTeam,
  setCoachMode,
  setMemberPermissions,
  setMemberRoles,
  setMyTeamPreferences,
  transferOwnership,
  updateTeamProfile,
  validContact,
  type ContactField,
} from "@/lib/team/teamManage.functions";
import { setMyUploadAsTeam } from "@/lib/team/teamMatches.functions";
import { cn } from "@/lib/utils";
import {
  MEDIA_LIMITS,
  removeTeamMedia,
  setTeamPublication,
  uploadTeamMedia,
} from "@/lib/team/teamPublic.functions";

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";
const btn =
  "inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const ghost =
  "inline-flex min-h-9 items-center rounded-md border border-border px-3 text-sm font-semibold text-foreground disabled:opacity-50";

function Section({
  title,
  children,
  danger,
}: {
  title: string;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <section
      className={cn(
        "space-y-4 rounded-xl border bg-card p-5",
        danger ? "border-destructive/50" : "border-border",
      )}
    >
      <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

type Result = { ok: true } | { ok: false; error: TeamErrorCode };

function useTeamAction<A>(fn: (a: A) => Promise<Result | { ok: true; data: unknown }>) {
  const qc = useQueryClient();
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const m = useMutation({
    mutationFn: fn,
    onSuccess: (r) => {
      if (!r.ok) {
        setError(r.error);
        setSaved(false);
        return;
      }
      setError(null);
      setSaved(true);
      void qc.invalidateQueries({ queryKey: ["team"] });
    },
    onError: () => setError("TEAM_UNKNOWN"),
  });
  return { m, error, saved };
}

function Feedback({ error, saved }: { error: TeamErrorCode | null; saved: boolean }) {
  const t = useT();
  if (error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {t(`team.err.${error}` as TranslationKey)}
      </p>
    );
  return saved ? (
    <p role="status" className="text-sm text-primary">
      {t("team.set.saved")}
    </p>
  ) : null;
}

function UploadAsTeamPref({ initial }: { initial: boolean }) {
  const t = useT();
  const pref = useTeamAction((on: boolean) => setMyUploadAsTeam({ data: { on } }));
  return (
    <label className="flex items-start gap-3 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        defaultChecked={initial}
        onChange={(e) => pref.m.mutate(e.target.checked)}
        data-pref-upload-as-team
      />
      <span>
        <span className="block font-semibold text-foreground">{t("team.set.uploadAsTeam")}</span>
        <span className="block text-muted-foreground">{t("team.set.uploadAsTeamHint")}</span>
      </span>
    </label>
  );
}

function MyPreferences({ team }: { team: MyTeamView }) {
  const t = useT();
  const navigate = useNavigate();
  const prefs = useTeamAction((v: { showPublicly: boolean | null; fanoutOptOut: boolean | null }) =>
    setMyTeamPreferences({ data: v }),
  );
  const [confirmLeave, setConfirmLeave] = useState(false);
  const leave = useTeamAction(() => leaveTeam());
  return (
    <Section title={t("team.set.mine")}>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          defaultChecked={team.me.showPublicly}
          onChange={(e) => prefs.m.mutate({ showPublicly: e.target.checked, fanoutOptOut: null })}
          data-pref-show-publicly
        />
        <span>
          <span className="block font-semibold text-foreground">{t("team.set.showPublicly")}</span>
          <span className="block text-muted-foreground">{t("team.set.showPubliclyHint")}</span>
        </span>
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          defaultChecked={!team.me.fanoutOptOut}
          onChange={(e) => prefs.m.mutate({ showPublicly: null, fanoutOptOut: !e.target.checked })}
          data-pref-fanout
        />
        <span>
          <span className="block font-semibold text-foreground">{t("team.set.fanout")}</span>
          <span className="block text-muted-foreground">{t("team.set.fanoutHint")}</span>
        </span>
      </label>
      {team.me.canUploadDemo ? <UploadAsTeamPref initial={team.me.uploadAsTeam} /> : null}
      <TeamG3Explainer compact />
      <Feedback error={prefs.error} saved={prefs.saved} />
      {team.myRole !== "owner" ? (
        <div className="border-t border-border pt-4">
          {confirmLeave ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-foreground">{t("team.set.leaveConfirm")}</span>
              <button
                type="button"
                className="min-h-9 rounded-md bg-destructive px-3 text-sm font-semibold text-destructive-foreground"
                onClick={() =>
                  leave.m.mutate(undefined as never, {
                    onSuccess: (r) => {
                      if (r.ok) void navigate({ to: "/team" });
                    },
                  })
                }
                data-team-leave-confirm
              >
                {t("team.set.leave")}
              </button>
              <button type="button" className={ghost} onClick={() => setConfirmLeave(false)}>
                {t("team.set.cancel")}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="min-h-9 text-sm text-destructive hover:underline"
              onClick={() => setConfirmLeave(true)}
            >
              {t("team.set.leave")}
            </button>
          )}
          <Feedback error={leave.error} saved={false} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t("team.set.ownerCannotLeave")}</p>
      )}
    </Section>
  );
}

function Identity({ team }: { team: MyTeamView }) {
  const t = useT();
  const [name, setName] = useState(team.name);
  const [tag, setTag] = useState(team.tag ?? "");
  const rename = useTeamAction(() =>
    renameTeam({ data: { teamId: team.id, name: name.trim(), tag: tag.trim() || null } }),
  );
  const coach = useTeamAction((mode: (typeof COACH_MODES)[number]) =>
    setCoachMode({ data: { teamId: team.id, coachMode: mode } }),
  );
  return (
    <Section title={t("team.set.identity")}>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px_auto] sm:items-end">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.name")}</span>
          <input
            className={field}
            value={name}
            maxLength={32}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.tag")}</span>
          <input
            className={cn(field, "uppercase")}
            value={tag}
            maxLength={5}
            onChange={(e) => setTag(e.target.value.replace(/[^A-Za-z0-9]/g, ""))}
          />
        </label>
        <button
          type="button"
          className={btn}
          disabled={rename.m.isPending || name.trim().length < 3}
          onClick={() => rename.m.mutate(undefined as never)}
          data-team-rename
        >
          {t("team.set.save")}
        </button>
      </div>
      <p className="text-xs text-muted-foreground">
        /t/{team.slug} · {t("team.act.slugImmutable")}
      </p>
      <Feedback error={rename.error} saved={rename.saved} />
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium text-foreground">{t("team.act.f.coachMode")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {COACH_MODES.map((m) => (
            <label
              key={m}
              className={cn(
                "flex min-h-14 cursor-pointer items-start gap-2 rounded-lg border p-3",
                team.coachMode === m ? "border-primary bg-primary/10" : "border-border",
              )}
            >
              <input
                type="radio"
                name="coachMode"
                className="mt-1"
                defaultChecked={team.coachMode === m}
                onChange={() => coach.m.mutate(m)}
              />
              <span>
                <span className="block font-semibold text-foreground">
                  {t(`team.coachMode.${m}` as TranslationKey)}
                </span>
                <span className="block text-xs text-muted-foreground">
                  {t(`team.coachMode.${m}.hint` as TranslationKey)}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <Feedback error={coach.error} saved={coach.saved} />
    </Section>
  );
}

function TeamProfileForm({ team }: { team: MyTeamView }) {
  const t = useT();
  const { intlTag } = useI18n();
  const p = team.profile;
  const [d, setD] = useState({
    description: p.description,
    history: p.history,
    goals: p.goals,
    region: p.region ?? "",
    country: p.country ?? "",
    languages: p.languages,
    teamType: p.teamType ?? "",
    contact: { ...p.contact } as Record<string, string>,
  });
  const invalid = (Object.keys(CONTACT_FIELDS) as ContactField[]).filter(
    (k) => !validContact(k, d.contact[k] ?? ""),
  );
  const save = useTeamAction(() =>
    updateTeamProfile({
      data: {
        teamId: team.id,
        description: d.description,
        history: d.history,
        goals: d.goals,
        region: (d.region || null) as (typeof TEAM_REGIONS)[number] | null,
        country: d.country || null,
        languages: d.languages as (typeof TEAM_LANGUAGES)[number][],
        teamType: (d.teamType || null) as (typeof COMPETITIVE_GOALS)[number] | null,
        contact: d.contact,
      },
    }),
  );
  const area = (key: "description" | "history" | "goals", max: number) => (
    <label className="block space-y-1 text-sm">
      <span className="font-medium text-foreground">
        {t(`team.set.f.${key}` as TranslationKey)}
      </span>
      <textarea
        className={cn(field, "h-20 py-2")}
        value={d[key]}
        maxLength={max}
        onChange={(e) => setD({ ...d, [key]: e.target.value })}
      />
    </label>
  );
  return (
    <Section title={t("team.set.profile")}>
      {area("description", 1000)}
      {area("history", 2000)}
      {area("goals", 1000)}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.region")}</span>
          <select
            className={field}
            value={d.region}
            onChange={(e) => {
              const region = e.target.value;
              // a country outside the new region is cleared (never silently kept)
              const keep =
                !region || !d.country || regionOfCountry(d.country) === (region as TeamRegion);
              setD({ ...d, region, country: keep ? d.country : "" });
            }}
          >
            <option value="">—</option>
            {TEAM_REGIONS.map((r) => (
              <option key={r} value={r}>
                {t(`team.region.${r}` as TranslationKey)}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.country")}</span>
          <CountrySelect
            className={field}
            region={(d.region || null) as TeamRegion | null}
            value={d.country}
            onChange={(country) => setD({ ...d, country })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.goal")}</span>
          <select
            className={field}
            value={d.teamType}
            onChange={(e) => setD({ ...d, teamType: e.target.value })}
          >
            <option value="">—</option>
            {COMPETITIVE_GOALS.map((g) => (
              <option key={g} value={g}>
                {t(`team.goal.${g}` as TranslationKey)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        {TEAM_LANGUAGES.map((l) => {
          const on = d.languages.includes(l);
          return (
            <button
              key={l}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setD({
                  ...d,
                  languages: on ? d.languages.filter((x) => x !== l) : [...d.languages, l],
                })
              }
              className={cn(
                "min-h-9 rounded-md border px-3 text-sm font-medium",
                on
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border text-muted-foreground",
              )}
              aria-label={languageOption(l, intlTag).name}
              data-team-language={l}
            >
              <span aria-hidden className="mr-1.5">
                <CountryFlag code={languageOption(l, intlTag).flagCountry} />
              </span>
              {languageOption(l, intlTag).name}
            </button>
          );
        })}
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">{t("team.set.contact")}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {(Object.keys(CONTACT_FIELDS) as ContactField[]).map((k) => (
            <label key={k} className="space-y-1 text-sm">
              <span className="text-muted-foreground">
                {t(`team.set.contact.${k}` as TranslationKey)}
              </span>
              <input
                className={cn(field, invalid.includes(k) && "border-destructive")}
                value={d.contact[k] ?? ""}
                placeholder={k === "email" ? "team@example.com" : "https://"}
                maxLength={300}
                onChange={(e) => setD({ ...d, contact: { ...d.contact, [k]: e.target.value } })}
                aria-invalid={invalid.includes(k)}
                data-contact-field={k}
              />
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">{t("team.set.contactHint")}</p>
      </fieldset>
      <button
        type="button"
        className={btn}
        disabled={save.m.isPending || invalid.length > 0}
        onClick={() => save.m.mutate(undefined as never)}
        data-team-profile-save
      >
        {t("team.set.save")}
      </button>
      <Feedback error={save.error} saved={save.saved} />
    </Section>
  );
}

function PublicationSection({ team }: { team: MyTeamView }) {
  const t = useT();
  const pub = useTeamAction((isPublic: boolean) =>
    setTeamPublication({ data: { teamId: team.id, isPublic } }),
  );
  const media = useTeamAction(async (v: { kind: "logo" | "banner"; file: File }) => {
    if (v.file.size > MEDIA_LIMITS[v.kind])
      return { ok: false as const, error: "TEAM_BAD_MEDIA" as const };
    const buf = new Uint8Array(await v.file.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000)
      bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return uploadTeamMedia({ data: { teamId: team.id, kind: v.kind, data: btoa(bin) } });
  });
  const clearBanner = useTeamAction(() =>
    removeTeamMedia({ data: { teamId: team.id, kind: "banner" } }),
  );
  return (
    <Section title={t("team.set.public")}>
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          defaultChecked={team.isPublic}
          disabled={team.publishBlocked}
          onChange={(e) => pub.m.mutate(e.target.checked)}
          data-team-publish
        />
        <span>
          <span className="block font-semibold text-foreground">{t("team.set.publish")}</span>
          <span className="block text-muted-foreground">
            {team.publishBlocked ? t("team.err.TEAM_PUBLISH_BLOCKED") : t("team.set.publishHint")}
          </span>
        </span>
      </label>
      <a
        href={`/t/${team.slug}`}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm font-semibold text-primary"
      >
        gamepro.network/t/{team.slug}
      </a>
      <Feedback error={pub.error} saved={pub.saved} />
      <div className="grid gap-3 sm:grid-cols-2">
        {(["logo", "banner"] as const).map((kind) => (
          <label key={kind} className="space-y-1 text-sm">
            <span className="font-medium text-foreground">
              {t(`team.set.media.${kind}` as TranslationKey)}
            </span>
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="block w-full text-sm text-muted-foreground file:mr-3 file:min-h-9 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:text-foreground"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) media.m.mutate({ kind, file });
              }}
              data-team-media={kind}
            />
            <span className="block text-xs text-muted-foreground">
              {t(`team.set.media.${kind}Hint` as TranslationKey)}
            </span>
            {kind === "banner" ? (
              team.bannerUrl ? (
                <button
                  type="button"
                  className="mt-1 inline-flex min-h-9 items-center rounded-md border border-border px-3 text-xs font-semibold text-foreground hover:border-destructive hover:text-destructive"
                  onClick={(e) => {
                    e.preventDefault();
                    clearBanner.m.mutate(undefined);
                  }}
                  disabled={clearBanner.m.isPending}
                  data-team-banner-remove
                >
                  {t("m3.tp.removeBanner" as TranslationKey)}
                </button>
              ) : (
                <span className="block text-xs text-muted-foreground" data-team-banner-auto>
                  {t("m3.tp.bannerAuto" as TranslationKey)}
                </span>
              )
            ) : null}
          </label>
        ))}
      </div>
      <Feedback error={media.error ?? clearBanner.error} saved={media.saved || clearBanner.saved} />
    </Section>
  );
}

function MemberEditor({ team, m }: { team: MyTeamView; m: TeamMemberView }) {
  const t = useT();
  const [roster, setRoster] = useState(m.rosterType);
  const [isCoach, setIsCoach] = useState(m.isCoach);
  const [roles, setRoles] = useState<SportRole[]>(m.sportRoles);
  const [perms, setPerms] = useState<Record<string, boolean>>(m.permissions);
  const [confirm, setConfirm] = useState<"remove" | "transfer" | null>(null);
  const saveRoles = useTeamAction(() =>
    setMemberRoles({
      data: { memberId: m.memberId, rosterType: roster, isCoach, sportRoles: roles, slot: m.slot },
    }),
  );
  const savePerms = useTeamAction(() =>
    setMemberPermissions({ data: { memberId: m.memberId, permissions: perms as never } }),
  );
  const remove = useTeamAction(() => removeMember({ data: { memberId: m.memberId } }));
  const transfer = useTeamAction(() =>
    transferOwnership({ data: { teamId: team.id, toMemberId: m.memberId } }),
  );
  const isOwner = m.adminRole === "owner";
  return (
    <li className="space-y-3 rounded-lg border border-border p-4" data-member-editor={m.memberId}>
      <p className="font-semibold text-foreground">
        {m.nickname ?? t("team.member.unnamed")}{" "}
        <span className="text-sm font-normal text-muted-foreground">
          · {t(`team.adminRole.${m.adminRole}` as TranslationKey)}
        </span>
      </p>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        {m.adminRole !== "coach" ? (
          <select
            className={cn(field, "w-auto")}
            value={roster}
            onChange={(e) => setRoster(e.target.value as typeof roster)}
            aria-label={t("team.set.rosterType")}
          >
            <option value="starter">{t("team.roster.starters")}</option>
            <option value="substitute">{t("team.roster.subs")}</option>
          </select>
        ) : null}
        {team.coachMode === "player" && m.adminRole !== "coach" ? (
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              checked={isCoach}
              onChange={(e) => setIsCoach(e.target.checked)}
            />
            {t("team.coach")}
          </label>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {SPORT_ROLES.map((r) => {
          const on = roles.includes(r);
          return (
            <button
              key={r}
              type="button"
              aria-pressed={on}
              disabled={!on && roles.length >= 4}
              onClick={() => setRoles(on ? roles.filter((x) => x !== r) : [...roles, r])}
              className={cn(
                "min-h-9 rounded-md border px-3 text-xs font-semibold uppercase disabled:opacity-40",
                on
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border text-muted-foreground",
              )}
            >
              {t(`team.role.${r}` as TranslationKey)}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        className={ghost}
        disabled={saveRoles.m.isPending}
        onClick={() => saveRoles.m.mutate(undefined as never)}
      >
        {t("team.set.saveRoles")}
      </button>
      <Feedback error={saveRoles.error} saved={saveRoles.saved} />
      {!isOwner ? (
        <>
          <fieldset className="space-y-1 border-t border-border pt-3 text-sm">
            <legend className="font-medium text-foreground">{t("team.set.permissions")}</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {TEAM_PERMISSIONS.map((p) => (
                <label key={p} className="flex min-h-9 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={perms[p] === true}
                    onChange={(e) => setPerms({ ...perms, [p]: e.target.checked })}
                  />
                  {t(`team.perm.${p}` as TranslationKey)}
                </label>
              ))}
            </div>
            <button
              type="button"
              className={ghost}
              disabled={savePerms.m.isPending}
              onClick={() => savePerms.m.mutate(undefined as never)}
            >
              {t("team.set.savePermissions")}
            </button>
            <Feedback error={savePerms.error} saved={savePerms.saved} />
          </fieldset>
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
            {confirm ? (
              <>
                <span className="text-sm text-foreground">
                  {t(confirm === "remove" ? "team.set.removeConfirm" : "team.set.transferConfirm")}
                </span>
                <button
                  type="button"
                  className="min-h-9 rounded-md bg-destructive px-3 text-sm font-semibold text-destructive-foreground"
                  onClick={() =>
                    confirm === "remove"
                      ? remove.m.mutate(undefined as never)
                      : transfer.m.mutate(undefined as never)
                  }
                >
                  {t("team.set.confirm")}
                </button>
                <button type="button" className={ghost} onClick={() => setConfirm(null)}>
                  {t("team.set.cancel")}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="min-h-9 text-sm text-destructive hover:underline"
                  onClick={() => setConfirm("remove")}
                >
                  {t("team.set.remove")}
                </button>
                {m.adminRole === "player" ? (
                  <button
                    type="button"
                    className="min-h-9 text-sm text-primary hover:underline"
                    onClick={() => setConfirm("transfer")}
                  >
                    {t("team.set.transfer")}
                  </button>
                ) : null}
              </>
            )}
          </div>
          <Feedback error={remove.error ?? transfer.error} saved={false} />
        </>
      ) : null}
    </li>
  );
}

function DangerZone({ team }: { team: MyTeamView }) {
  const t = useT();
  const navigate = useNavigate();
  const [typed, setTyped] = useState("");
  const archive = useTeamAction(() =>
    archiveTeam({ data: { teamId: team.id, confirmName: typed } }),
  );
  return (
    <Section title={t("team.set.danger")} danger>
      <p className="text-sm text-muted-foreground">{t("team.set.archiveHint")}</p>
      <div className="flex flex-wrap gap-2">
        <input
          className={cn(field, "max-w-xs")}
          value={typed}
          placeholder={team.name}
          onChange={(e) => setTyped(e.target.value)}
          aria-label={t("team.set.archiveType")}
        />
        <button
          type="button"
          disabled={typed.trim() !== team.name || archive.m.isPending}
          className="min-h-10 rounded-md bg-destructive px-4 text-sm font-semibold text-destructive-foreground disabled:opacity-50"
          onClick={() =>
            archive.m.mutate(undefined as never, {
              onSuccess: (r) => {
                if (r.ok) void navigate({ to: "/team" });
              },
            })
          }
        >
          {t("team.set.archive")}
        </button>
      </div>
      <Feedback error={archive.error} saved={false} />
    </Section>
  );
}

export function TeamSettings({ team }: { team: MyTeamView }) {
  const t = useT();
  const owner = team.myRole === "owner" && team.status === "active";
  return (
    <div className="space-y-6" data-team-settings>
      <MyPreferences team={team} />
      {owner ? (
        <>
          <Identity team={team} />
          <PublicationSection team={team} />
          <TeamProfileForm team={team} />
          <Section title={t("team.set.members")}>
            <ul className="space-y-3">
              {team.members.map((m) => (
                <MemberEditor key={m.memberId} team={team} m={m} />
              ))}
            </ul>
          </Section>
          <DangerZone team={team} />
        </>
      ) : team.myRole === "owner" ? (
        <p className="text-sm text-muted-foreground">{t("team.home.suspended")}</p>
      ) : null}
    </div>
  );
}
