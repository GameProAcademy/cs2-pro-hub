/**
 * CS2 PRO TIMES — "Meu time" on /profile. The official association comes from team_members (never
 * from the free-text field); the player chooses whether it shows on his public profile.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Shield } from "lucide-react";

import { LftEditor } from "@/components/team/LftEditor";

import { useT, type TranslationKey } from "@/i18n";
import { getMyTeam } from "@/lib/team/teamCore.functions";
import { setMyTeamPreferences } from "@/lib/team/teamManage.functions";

export function ProfileTeamCard() {
  const t = useT();
  const qc = useQueryClient();
  const team = useQuery({ queryKey: ["team", "mine"], queryFn: () => getMyTeam() });
  const pref = useMutation({
    mutationFn: (showPublicly: boolean) =>
      setMyTeamPreferences({ data: { showPublicly, fanoutOptOut: null } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["team"] }),
  });
  if (team.isLoading) return null;
  const d = team.data;
  return (
    <section className="rounded-xl border border-border bg-card p-5" data-profile-team-card>
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold uppercase tracking-wide text-foreground">
        <Shield className="size-5 text-primary" aria-hidden />
        {t("team.profile.title")}
      </h2>
      {d ? (
        <div className="mt-3 space-y-3 text-sm">
          <p className="font-display text-xl font-bold uppercase text-foreground">
            {d.name}
            {d.tag ? <span className="ml-2 text-muted-foreground">[{d.tag}]</span> : null}
          </p>
          <p className="text-muted-foreground">
            {t(`team.adminRole.${d.myRole}` as TranslationKey)} ·{" "}
            {t(`team.status.${d.status}` as TranslationKey)}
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
      ) : (
        <div className="mt-3 space-y-2 text-sm">
          <p className="text-muted-foreground">{t("team.home.noTeamBody")}</p>
          <div className="flex flex-wrap gap-3">
            <Link to="/team/activate" className="font-semibold text-primary">
              {t("team.home.activate")}
            </Link>
            <Link to="/team/invites" className="text-muted-foreground hover:text-foreground">
              {t("team.inv.myTitle")}
            </Link>
            <Link to="/teams" className="text-muted-foreground hover:text-foreground">
              {t("team.nav.finder")}
            </Link>
          </div>
          <div className="border-t border-border pt-3" data-profile-lft>
            <p className="mb-2 font-semibold text-foreground">{t("team.lft.panelTitle")}</p>
            <LftEditor />
          </div>
        </div>
      )}
    </section>
  );
}
