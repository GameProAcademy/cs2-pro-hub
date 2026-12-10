/**
 * CS2 PRO TIMES — "Meu time" on /profile. The official association comes from team_members via
 * getMyTeam() (never from the free-text field); the player chooses whether it shows on his public
 * profile. Without a team the card is compact (find a team / create one); the LFT editor lives in
 * its own card (ProfileLftCard) so it never stretches this one.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { GraduationCap, Search, Shield, ShieldPlus } from "lucide-react";

import { LftEditor } from "@/components/team/LftEditor";
import { useT, type TranslationKey } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";
import { setMyTeamPreferences } from "@/lib/team/teamManage.functions";

const tk = (k: string) => k as TranslationKey;
export const MY_TEAM_KEY = ["team", "mine"] as const;

export function ProfileTeamCard() {
  const t = useT();
  const qc = useQueryClient();
  const team = useQuery({ queryKey: MY_TEAM_KEY, queryFn: () => getMyTeam() });
  const pref = useMutation({
    mutationFn: (showPublicly: boolean) =>
      setMyTeamPreferences({ data: { showPublicly, fanoutOptOut: null } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["team"] }),
  });
  const title = (
    <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
      <Shield className="size-5 text-primary" aria-hidden />
      {t("team.profile.title")}
    </h2>
  );
  if (team.isLoading)
    return (
      <section
        className="rounded-xl border border-border bg-card p-5"
        data-profile-team-card="loading"
        aria-busy
      >
        {title}
        <div className="mt-3 h-16 animate-pulse rounded-lg bg-muted/30" />
      </section>
    );
  if (team.isError)
    return (
      <section
        className="rounded-xl border border-border bg-card p-5"
        data-profile-team-card="error"
      >
        {title}
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          {t(tk("m3.tp.cardError"))}
        </p>
        <button
          type="button"
          onClick={() => void team.refetch()}
          className="mt-2 text-sm font-semibold text-primary"
        >
          {t(tk("m3.tp.retry"))}
        </button>
      </section>
    );
  const d = team.data;
  if (d)
    return (
      <section
        className="rounded-xl border border-border bg-card p-5"
        data-profile-team-card="team"
      >
        {title}
        <div className="mt-3 space-y-3 text-sm">
          <p className="font-display text-xl font-bold uppercase text-foreground">
            {d.name}
            {d.tag ? <span className="ml-2 text-muted-foreground">[{d.tag}]</span> : null}
          </p>
          <p className="text-muted-foreground">
            {t(tk(`team.adminRole.${d.myRole}`))} · {t(tk(`team.status.${d.status}`))}
          </p>
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-1"
              defaultChecked={d.me.showPublicly}
              onChange={(e) => pref.mutate(e.target.checked)}
              data-profile-team-public
            />
            <span>
              <span className="block font-semibold text-foreground">
                {t("team.set.showPublicly")}
              </span>
              <span className="block text-muted-foreground">{t("team.profile.publicHint")}</span>
            </span>
          </label>
          <div className="flex flex-wrap gap-3">
            <Link to="/team" className="font-semibold text-primary">
              {t("team.act.openTeam")}
            </Link>
            <Link to="/team/settings" className="text-muted-foreground hover:text-foreground">
              {t("team.nav.settings")}
            </Link>
          </div>
        </div>
      </section>
    );
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-profile-team-card="none">
      {title}
      <p className="mt-3 font-semibold text-foreground">{t(tk("m3.tp.noTeamTitle"))}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t(tk("m3.tp.noTeamBody"))}</p>
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        <Link
          to="/teams"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground hover:brightness-110"
          data-profile-find-team
        >
          <Search className="size-4" aria-hidden />
          {t(tk("m3.tp.findTeam"))}
        </Link>
        <Link
          to="/team/activate"
          className="inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-primary px-3 text-sm font-semibold text-primary hover:bg-primary/10"
          data-profile-create-team
        >
          <ShieldPlus className="size-4" aria-hidden />
          {t(tk("m3.tp.createTeam"))}
        </Link>
      </div>
    </section>
  );
}

/** "Procurando time (LFT)" — its own card on /profile, only for players without a team. */
export function ProfileLftCard() {
  const t = useT();
  const team = useQuery({ queryKey: MY_TEAM_KEY, queryFn: () => getMyTeam() });
  if (team.isLoading || team.isError || team.data) return null;
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-profile-lft>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        <GraduationCap className="size-5 text-primary" aria-hidden />
        {t("team.lft.panelTitle")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("team.lft.panelBody")}</p>
      <div className="mt-4">
        <LftEditor />
      </div>
    </section>
  );
}
