/**
 * CS2 PRO TIMES — T1b activation flow (`/team/activate`): explanation → request → admin decision →
 * team creation with consent. Every state comes from `getMyTeamState`; every write is an RPC.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { CheckCircle2, Clock, Crown, Shield, Users, XCircle } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useT, type TranslationKey } from "@/i18n";
import {
  COACH_MODES,
  COMPETITIVE_GOALS,
  SPORT_ROLES,
  TEAM_CONSENT_VERSION,
  TEAM_LANGUAGES,
  TEAM_REGIONS,
  slugPreview,
  type SportRole,
  type TeamErrorCode,
} from "@/lib/team/teamCore";
import {
  cancelTeamActivationRequest,
  createTeamFromRequest,
  getMyTeamState,
  requestTeamActivation,
  updateTeamActivationRequest,
  type ActivationRequestView,
  type MyTeamState,
} from "@/lib/team/teamCore.functions";
import { cn } from "@/lib/utils";

export const MY_TEAM_STATE_KEY = ["team", "my-state"] as const;

const field =
  "h-10 w-full rounded-md border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/50";

function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-xl border border-border bg-card p-5 shadow-sm",
        className,
      )}
    >
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-side-t via-primary to-side-ct"
      />
      {children}
    </section>
  );
}

function ErrorLine({ code }: { code: TeamErrorCode | null }) {
  const t = useT();
  if (!code) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {t(`team.err.${code}` as TranslationKey)}
    </p>
  );
}

interface RequestDraft {
  teamName: string;
  teamTag: string;
  description: string;
  region: string;
  country: string;
  languages: string[];
  competitiveGoal: string;
}

function draftFrom(r: ActivationRequestView | null): RequestDraft {
  return {
    teamName: r?.teamName ?? "",
    teamTag: r?.teamTag ?? "",
    description: r?.description ?? "",
    region: r?.region ?? "",
    country: r?.country ?? "",
    languages: r?.languages ?? [],
    competitiveGoal: r?.competitiveGoal ?? "",
  };
}

function RequestForm({ existing }: { existing: ActivationRequestView | null }) {
  const t = useT();
  const qc = useQueryClient();
  const [d, setD] = useState<RequestDraft>(() => draftFrom(existing));
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const editing = existing?.status === "changes_requested" || existing?.status === "pending";
  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        teamName: d.teamName.trim(),
        teamTag: d.teamTag.trim() || null,
        description: d.description.trim(),
        region: (d.region || null) as (typeof TEAM_REGIONS)[number] | null,
        country: d.country.trim().toUpperCase() || null,
        languages: d.languages as (typeof TEAM_LANGUAGES)[number][],
        competitiveGoal: (d.competitiveGoal || null) as (typeof COMPETITIVE_GOALS)[number] | null,
      };
      return editing && existing
        ? updateTeamActivationRequest({ data: { ...payload, requestId: existing.id } })
        : requestTeamActivation({ data: payload });
    },
    onSuccess: (res) => {
      if (!res.ok) return setError(res.error);
      setError(null);
      void qc.invalidateQueries({ queryKey: MY_TEAM_STATE_KEY });
    },
    onError: () => setError("TEAM_UNKNOWN"),
  });
  const valid = d.teamName.trim().length >= 3 && d.teamName.trim().length <= 32;
  return (
    <form
      className="space-y-4"
      data-team-request-form
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.name")}</span>
          <input
            className={field}
            value={d.teamName}
            maxLength={32}
            onChange={(e) => setD({ ...d, teamName: e.target.value })}
            data-field="teamName"
            required
          />
          {d.teamName.trim().length >= 3 ? (
            <span className="block text-xs text-muted-foreground">
              {t("team.act.slugPreview")} /t/{slugPreview(d.teamName)}
            </span>
          ) : null}
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.tag")}</span>
          <input
            className={cn(field, "uppercase")}
            value={d.teamTag}
            maxLength={5}
            onChange={(e) => setD({ ...d, teamTag: e.target.value.replace(/[^A-Za-z0-9]/g, "") })}
          />
        </label>
      </div>
      <label className="block space-y-1 text-sm">
        <span className="font-medium text-foreground">{t("team.act.f.description")}</span>
        <textarea
          className={cn(field, "h-24 py-2")}
          value={d.description}
          maxLength={1000}
          onChange={(e) => setD({ ...d, description: e.target.value })}
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.region")}</span>
          <select
            className={field}
            value={d.region}
            onChange={(e) => setD({ ...d, region: e.target.value })}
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
          <input
            className={cn(field, "uppercase")}
            value={d.country}
            maxLength={2}
            placeholder="BR"
            onChange={(e) => setD({ ...d, country: e.target.value.replace(/[^A-Za-z]/g, "") })}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.goal")}</span>
          <select
            className={field}
            value={d.competitiveGoal}
            onChange={(e) => setD({ ...d, competitiveGoal: e.target.value })}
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
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium text-foreground">{t("team.act.f.languages")}</legend>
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
                  "min-h-9 rounded-md border px-3 text-xs font-semibold uppercase tracking-wide",
                  on
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {l}
              </button>
            );
          })}
        </div>
      </fieldset>
      <ErrorLine code={error} />
      <button
        type="submit"
        disabled={!valid || save.isPending}
        data-team-request-submit
        className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        <Shield className="size-4" aria-hidden />
        {editing ? t("team.act.resubmit") : t("team.act.submit")}
      </button>
    </form>
  );
}

function CreateForm({ request }: { request: ActivationRequestView }) {
  const t = useT();
  const qc = useQueryClient();
  const [name, setName] = useState(request.teamName);
  const [tag, setTag] = useState(request.teamTag ?? "");
  const [coachMode, setCoachMode] = useState<(typeof COACH_MODES)[number]>("none");
  const [roles, setRoles] = useState<SportRole[]>([]);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<TeamErrorCode | null>(null);
  const create = useMutation({
    mutationFn: () =>
      createTeamFromRequest({
        data: {
          requestId: request.id,
          name: name.trim(),
          tag: tag.trim() || null,
          coachMode,
          sportRoles: roles,
          consentVersion: TEAM_CONSENT_VERSION,
        },
      }),
    onSuccess: (res) => {
      if (!res.ok) return setError(res.error);
      void qc.invalidateQueries({ queryKey: MY_TEAM_STATE_KEY });
    },
    onError: () => setError("TEAM_UNKNOWN"),
  });
  return (
    <form
      className="space-y-4"
      data-team-create-form
      onSubmit={(e) => {
        e.preventDefault();
        if (consent) create.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
        <label className="space-y-1 text-sm">
          <span className="font-medium text-foreground">{t("team.act.f.name")}</span>
          <input
            className={field}
            value={name}
            maxLength={32}
            onChange={(e) => setName(e.target.value)}
          />
          <span className="block text-xs text-muted-foreground">
            {t("team.act.slugPreview")} /t/{slugPreview(name)} · {t("team.act.slugImmutable")}
          </span>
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
      </div>
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium text-foreground">{t("team.act.f.coachMode")}</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {COACH_MODES.map((m) => (
            <label
              key={m}
              className={cn(
                "flex min-h-14 cursor-pointer items-start gap-2 rounded-lg border p-3",
                coachMode === m ? "border-primary bg-primary/10" : "border-border",
              )}
            >
              <input
                type="radio"
                name="coachMode"
                className="mt-1"
                checked={coachMode === m}
                onChange={() => setCoachMode(m)}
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
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium text-foreground">{t("team.act.f.myRoles")}</legend>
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
                  "min-h-9 rounded-md border px-3 text-xs font-semibold uppercase tracking-wide disabled:opacity-40",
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
        <p className="text-xs text-muted-foreground">{t("team.act.rolesHint")}</p>
      </fieldset>
      <div className="rounded-lg border border-border bg-muted/30 p-3 text-sm">
        <p className="font-semibold text-foreground">{t("team.consent.title")}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
          <li>{t("team.consent.item1")}</li>
          <li>{t("team.consent.item2")}</li>
          <li>{t("team.consent.item3")}</li>
          <li>{t("team.consent.item4")}</li>
        </ul>
        <label className="mt-3 flex items-start gap-2 text-foreground">
          <input
            type="checkbox"
            className="mt-1"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            data-team-consent
          />
          <span>{t("team.consent.accept")}</span>
        </label>
      </div>
      <ErrorLine code={error} />
      <button
        type="submit"
        disabled={!consent || create.isPending || name.trim().length < 3}
        data-team-create-submit
        className="inline-flex min-h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
      >
        <Crown className="size-4" aria-hidden />
        {t("team.act.create")}
      </button>
    </form>
  );
}

function StatusBadge({ status }: { status: ActivationRequestView["status"] }) {
  const t = useT();
  const Icon =
    status === "approved" || status === "consumed"
      ? CheckCircle2
      : status === "rejected" || status === "cancelled"
        ? XCircle
        : Clock;
  return (
    <span
      data-request-status={status}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-wide",
        status === "approved" || status === "consumed"
          ? "border-primary/50 text-primary"
          : status === "rejected"
            ? "border-destructive/50 text-destructive"
            : "border-border text-muted-foreground",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {t(`team.req.status.${status}` as TranslationKey)}
    </span>
  );
}

function Explainer() {
  const t = useT();
  const items: Array<[string, TranslationKey, TranslationKey]> = [
    ["1", "team.act.how.1.title", "team.act.how.1.body"],
    ["2", "team.act.how.2.title", "team.act.how.2.body"],
    ["3", "team.act.how.3.title", "team.act.how.3.body"],
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-3">
      {items.map(([n, title, body]) => (
        <li key={n} className="rounded-lg border border-border bg-background/60 p-4">
          <span className="font-display text-2xl font-bold text-primary">{n}</span>
          <p className="mt-1 font-semibold text-foreground">{t(title)}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t(body)}</p>
        </li>
      ))}
    </ol>
  );
}

export function TeamActivation() {
  const t = useT();
  const qc = useQueryClient();
  const state = useQuery({ queryKey: MY_TEAM_STATE_KEY, queryFn: () => getMyTeamState() });
  const cancel = useMutation({
    mutationFn: (requestId: string) => cancelTeamActivationRequest({ data: { requestId } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: MY_TEAM_STATE_KEY }),
  });
  if (state.isLoading) {
    return <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />;
  }
  if (state.isError || !state.data) {
    return (
      <Panel>
        <p role="alert" className="text-sm text-destructive">
          {t("team.err.TEAM_UNKNOWN")}
        </p>
      </Panel>
    );
  }
  const s: MyTeamState = state.data;
  if (s.team) {
    return (
      <Panel>
        <div className="flex flex-wrap items-center gap-3" data-team-active>
          <Users className="size-6 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-display text-xl font-bold uppercase tracking-wide text-foreground">
              {s.team.name}
              {s.team.tag ? (
                <span className="ml-2 text-muted-foreground">[{s.team.tag}]</span>
              ) : null}
            </p>
            <p className="text-sm text-muted-foreground">
              {t(`team.adminRole.${s.team.myRole}` as TranslationKey)} ·{" "}
              {t(`team.status.${s.team.status}` as TranslationKey)} · /t/{s.team.slug}
            </p>
          </div>
          <Link
            to="/team"
            className="inline-flex min-h-10 items-center rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground"
          >
            {t("team.act.openTeam")}
          </Link>
        </div>
      </Panel>
    );
  }
  if (!s.hasPlayerProfile) {
    return (
      <Panel>
        <p className="text-sm text-foreground">{t("team.act.needProfile")}</p>
        <Link to="/profile" className="mt-3 inline-block text-sm font-semibold text-primary">
          {t("team.act.goProfile")}
        </Link>
      </Panel>
    );
  }
  const r = s.request;
  const open =
    r && (r.status === "pending" || r.status === "changes_requested" || r.status === "approved");
  return (
    <div className="space-y-6">
      <Panel>
        <h2 className="font-display text-lg font-semibold uppercase tracking-wide text-foreground">
          {t("team.act.howTitle")}
        </h2>
        <div className="mt-4">
          <Explainer />
        </div>
      </Panel>
      {r ? (
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-[0.14em] text-muted-foreground">
                {t("team.act.myRequest")}
              </p>
              <p className="font-display text-lg font-semibold text-foreground">{r.teamName}</p>
            </div>
            <StatusBadge status={r.status} />
          </div>
          {r.decisionReason ? (
            <p className="mt-3 rounded-md border border-border bg-muted/30 p-3 text-sm text-foreground">
              <span className="font-semibold">{t("team.act.reason")}:</span> {r.decisionReason}
            </p>
          ) : null}
          {r.status === "pending" ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("team.act.pendingHint")}</p>
          ) : null}
          {open ? (
            <button
              type="button"
              className="mt-3 min-h-9 text-sm text-destructive hover:underline"
              onClick={() => cancel.mutate(r.id)}
              disabled={cancel.isPending}
            >
              {t("team.act.cancel")}
            </button>
          ) : null}
        </Panel>
      ) : null}
      {r?.status === "approved" ? (
        <Panel>
          <h2 className="mb-4 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
            {t("team.act.createTitle")}
          </h2>
          <CreateForm request={r} />
        </Panel>
      ) : r?.status === "pending" || r?.status === "changes_requested" ? (
        <Panel>
          <h2 className="mb-4 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
            {t("team.act.editTitle")}
          </h2>
          <RequestForm existing={r} key={r.id + r.status} />
        </Panel>
      ) : (
        <Panel>
          <h2 className="mb-4 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
            {t("team.act.requestTitle")}
          </h2>
          <RequestForm existing={null} />
        </Panel>
      )}
    </div>
  );
}
