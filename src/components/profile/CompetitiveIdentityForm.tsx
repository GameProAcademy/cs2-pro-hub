/**
 * Profile Experience 2.0 — everything the player declares, in four groups and ONE explicit save.
 * The draft lives in the page (useProfileDraft), so changing area keeps it. The save bar stays in
 * reach and always says the real state: saved, unsaved, saving or failed.
 */
import { Link, useBlocker } from "@tanstack/react-router";
import { CircleAlert, CircleCheck, Loader2, PencilLine } from "lucide-react";
import type { ReactNode } from "react";

import { ChartCard } from "@/components/common/ChartCard";
import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { CodeTileSelect } from "@/components/profile/CodeTileSelect";
import { CountrySelect } from "@/components/profile/CountrySelect";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ProfileDraftState } from "@/hooks/useProfileDraft";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import {
  makePrimaryGoal,
  PROFILE_LIMITS,
  toggleGoal,
  toggleRole,
  type ProfileDraft,
} from "@/lib/profile/profileDraft";
import { GOAL_ICON, ROLE_ICON } from "@/lib/profile/profileIcons";
import { cn } from "@/lib/utils";
import {
  EXPERIENCE_CODES,
  GOAL_CODES,
  LEVEL_CODES,
  PLATFORM_CODES,
  TEAM_ROLE_CODES,
  experienceLabelKey,
  goalLabelKey,
  levelLabelKey,
  platformLabelKey,
  roleLabelKey,
} from "@/lib/profile/taxonomy";

function Group({
  icon,
  title,
  description,
  id,
  children,
}: {
  icon: GameIconName;
  title: string;
  description: string;
  id: string;
  children: ReactNode;
}) {
  return (
    <div data-profile-group={id}>
      <ChartCard icon={icon} title={title} subtitle={description} showDemoTag={false}>
        {children}
      </ChartCard>
    </div>
  );
}

function CodeSelect({
  id,
  label,
  hint,
  value,
  codes,
  labelKey,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string | null;
  codes: readonly string[];
  labelKey: (code: string) => TranslationKey;
  onChange: (code: string) => void;
  disabled: boolean;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value ?? ""}
        onValueChange={(next) => {
          // Radix mirrors the value in a hidden native select inside the form and emits "" on
          // mount; an empty code is never valid.
          if (next) onChange(next);
        }}
        disabled={disabled}
      >
        <SelectTrigger id={id} aria-describedby={hint ? `${id}-hint` : undefined}>
          <SelectValue placeholder={t("profile.selectPlaceholder")} />
        </SelectTrigger>
        <SelectContent>
          {codes.map((code) => (
            <SelectItem key={code} value={code}>
              {t(labelKey(code))}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function CompetitiveIdentityForm({
  state,
  email,
  officialTeam,
}: {
  state: ProfileDraftState;
  email: string | null;
  /** The real team (team_members) replaces the free-text field. */
  officialTeam: string | null;
}) {
  const t = useT();
  const { draft, update, saving: busy } = state;
  if (!draft) return null;
  const set = <K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) =>
    update((d) => ({ ...d, [key]: value }));

  return (
    <form
      className="space-y-5"
      aria-label={t("pf2.nav.competitive")}
      onSubmit={(event) => {
        event.preventDefault();
        state.submit();
      }}
      data-profile-form
    >
      <Group
        id="basic"
        icon="dna"
        title={t("pf2.form.basic")}
        description={t("pf2.form.basicDesc")}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="nickname">{t("profile.field.nickname")}</Label>
            <Input
              id="nickname"
              value={draft.nickname}
              maxLength={PROFILE_LIMITS.nickname}
              autoComplete="off"
              onChange={(e) => set("nickname", e.target.value)}
              disabled={busy}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="displayName">{t("profile.field.displayName")}</Label>
            <Input
              id="displayName"
              value={draft.displayName}
              maxLength={PROFILE_LIMITS.displayName}
              autoComplete="name"
              onChange={(e) => set("displayName", e.target.value)}
              disabled={busy}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="country">{t("profile.field.country")}</Label>
            <CountrySelect
              value={draft.country}
              onChange={(code) => set("country", code)}
              disabled={busy}
            />
            {state.countrySuggested ? (
              <p className="text-xs text-muted-foreground" data-country-suggested>
                {t("pf2.form.countrySuggested")}
              </p>
            ) : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="email">{t("profile.field.email")}</Label>
            <Input id="email" value={email ?? ""} readOnly aria-describedby="email-hint" />
            <p id="email-hint" className="text-xs text-muted-foreground">
              {t("pf2.form.emailHint")}
            </p>
          </div>
        </div>
      </Group>

      <Group
        id="competitive"
        icon="trend"
        title={t("pf2.form.competitive")}
        description={t("pf2.form.competitiveDesc")}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <CodeSelect
            id="mainPlatform"
            label={t("profile.field.mainPlatform")}
            value={draft.mainPlatform}
            codes={PLATFORM_CODES}
            labelKey={platformLabelKey}
            onChange={(v) => set("mainPlatform", v)}
            disabled={busy}
          />
          <CodeSelect
            id="experience"
            label={t("profile.field.experienceCode")}
            value={draft.experience}
            codes={EXPERIENCE_CODES}
            labelKey={experienceLabelKey}
            onChange={(v) => set("experience", v)}
            disabled={busy}
          />
          <CodeSelect
            id="currentLevel"
            label={t("profile.field.currentLevel")}
            hint={t("profile.field.currentLevelHint")}
            value={draft.currentLevel}
            codes={LEVEL_CODES}
            labelKey={levelLabelKey}
            onChange={(v) => set("currentLevel", v)}
            disabled={busy}
          />
          {officialTeam ? (
            <div className="space-y-2" data-profile-official-team>
              <p className="text-sm font-medium leading-none">{t("profile.field.team")}</p>
              <p className="flex min-h-9 flex-wrap items-center gap-x-1.5 text-sm text-foreground">
                {officialTeam}
                <span className="text-muted-foreground">· {t("team.profile.officialHint")}</span>
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="team">{t("profile.field.team")}</Label>
              <Input
                id="team"
                value={draft.team}
                maxLength={PROFILE_LIMITS.team}
                autoComplete="off"
                onChange={(e) => set("team", e.target.value)}
                disabled={busy}
              />
            </div>
          )}
        </div>
      </Group>

      <Group id="roles" icon="shield" title={t("pf2.form.roles")} description={t("pf2.role.hint")}>
        <span id="profile-roles-label" className="sr-only">
          {t("pf2.form.roles")}
        </span>
        <CodeTileSelect
          labelledBy="profile-roles-label"
          codes={TEAM_ROLE_CODES}
          selected={draft.roleCodes}
          primary={draft.primaryRole}
          onToggle={(code) => update((d) => toggleRole(d, code))}
          onMakePrimary={(code) => set("primaryRole", code)}
          labelKey={roleLabelKey}
          icons={ROLE_ICON}
          disabled={busy}
          className="grid-cols-1 min-[400px]:grid-cols-2 xl:grid-cols-3"
        />
      </Group>

      <Group id="goals" icon="target" title={t("pf2.form.goals")} description={t("pf2.goal.hint")}>
        <span id="profile-goals-label" className="sr-only">
          {t("pf2.form.goals")}
        </span>
        <CodeTileSelect
          labelledBy="profile-goals-label"
          codes={GOAL_CODES}
          selected={draft.goalCodes}
          primary={draft.goalCodes[0] ?? null}
          onToggle={(code) => update((d) => toggleGoal(d, code))}
          onMakePrimary={(code) => update((d) => makePrimaryGoal(d, code))}
          labelKey={goalLabelKey}
          icons={GOAL_ICON}
          disabled={busy}
          className="sm:grid-cols-2"
        />
        {/* VGL 5.2 (11): each chosen objective becomes an editable objective in /goals. */}
        <Link
          to="/goals"
          className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-primary underline-offset-4 hover:underline"
          data-profile-goals-link
        >
          <GameIcon name="target" className="size-4" />
          {t("vgl52.goals.profileLink")}
        </Link>
      </Group>

      <SaveBar state={state} />
    </form>
  );
}

function SaveBar({ state }: { state: ProfileDraftState }) {
  const t = useT();
  const { dirty, saving, failed, saved, countrySuggested } = state;
  const status = saving ? "saving" : failed ? "error" : dirty ? "dirty" : "clean";
  // Follows the page only while there is something to save; styles.css then hides the other
  // fixed elements that would cover the buttons.
  const floating = status !== "clean" || countrySuggested;
  return (
    <div
      className={cn(
        "flex flex-col gap-3 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between sm:px-4",
        floating
          ? "sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 border-border-strong bg-elevated shadow-[var(--shadow-card)] lg:bottom-4"
          : "border-border bg-card/40",
      )}
      data-save-bar={status}
      {...(floating ? { "data-save-bar-floating": "" } : {})}
    >
      <p
        role={failed && !saving ? "alert" : "status"}
        className="flex min-w-0 items-start gap-2 text-sm"
      >
        {status === "saving" ? (
          <Loader2
            className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none"
            aria-hidden
          />
        ) : status === "error" ? (
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
        ) : status === "dirty" ? (
          <PencilLine className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
        ) : (
          <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        )}
        <span>
          {status === "saving"
            ? t("pf2.form.saving")
            : status === "error"
              ? t("pf2.form.error")
              : status === "dirty"
                ? t("pf2.form.dirty")
                : countrySuggested
                  ? t("pf2.form.countrySuggested")
                  : saved
                    ? t("profile.saved")
                    : t("pf2.form.clean")}
        </span>
      </p>
      <div className="flex flex-wrap gap-2 sm:shrink-0">
        {dirty ? (
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 flex-1 sm:flex-none"
            disabled={saving}
            onClick={state.discard}
            data-profile-discard
          >
            {t("pf2.form.discard")}
          </Button>
        ) : null}
        <Button
          type="submit"
          className="min-h-11 flex-1 sm:flex-none"
          disabled={saving || !(dirty || countrySuggested)}
          data-profile-save
        >
          {t("profile.save")}
        </Button>
      </div>
    </div>
  );
}

/** Asks before leaving /profile with unsaved changes; moving between its areas is free. */
export function LeaveGuard({ dirty }: { dirty: boolean }) {
  const t = useT();
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => dirty && next.pathname !== current.pathname,
    enableBeforeUnload: () => dirty,
    disabled: !dirty,
    withResolver: true,
  });
  return (
    <AlertDialog
      open={blocker.status === "blocked"}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
    >
      <AlertDialogContent data-profile-leave>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("pf2.leave.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("pf2.leave.body")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={() => blocker.reset?.()}>
            {t("pf2.leave.stay")}
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => blocker.proceed?.()}>
            {t("pf2.leave.go")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
