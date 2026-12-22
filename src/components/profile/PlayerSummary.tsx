/**
 * Profile Experience 2.0 — "Resumo do jogador" and "Objetivo principal" on the overview. Shows only
 * what is stored; a missing value says so. No progress bar on the goal: nothing real measures it.
 */
import { Link } from "@tanstack/react-router";
import { ArrowRight, Pencil } from "lucide-react";
import type { ReactNode } from "react";

import { GameIcon, type GameIconName } from "@/components/common/GameIcon";
import { ChartCard } from "@/components/common/ChartCard";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { PlayerProfilePayload } from "@/lib/profile.functions";
import { GOAL_ICON, ROLE_ICON } from "@/lib/profile/profileIcons";
import {
  experienceLabelKey,
  goalLabelKey,
  levelLabelKey,
  platformLabelKey,
  roleLabelKey,
} from "@/lib/profile/taxonomy";
import type { VerificationResult } from "@/lib/profile/verification";
import { cn } from "@/lib/utils";

function Fact({
  icon,
  label,
  children,
  strong = false,
  id,
}: {
  icon: GameIconName;
  label: string;
  children: ReactNode;
  strong?: boolean;
  id: string;
}) {
  const t = useT();
  return (
    <div className="min-w-0 bg-card/70 p-3 sm:p-4" data-summary-fact={id}>
      <dt className="flex items-start gap-2 text-xs leading-snug text-muted-foreground">
        <GameIcon name={icon} className={cn("size-4 shrink-0", strong && "text-primary")} />
        {label}
      </dt>
      <dd className="mt-1.5 break-words font-display text-base font-semibold leading-snug text-foreground sm:text-lg">
        {children || (
          <span className="font-sans text-sm font-normal text-muted-foreground">
            {t("pf2.summary.empty")}
          </span>
        )}
      </dd>
    </div>
  );
}

export function PlayerSummary({
  profile,
  team,
  verification,
}: {
  profile: PlayerProfilePayload;
  team: string | null;
  verification: VerificationResult;
}) {
  const t = useT();
  const main = profile.primaryRoleCode;
  const roles = profile.roleCodes.map((c) => t(roleLabelKey(c))).join(", ");
  return (
    <ChartCard
      icon="target"
      title={t("pf2.summary.title")}
      showDemoTag={false}
      actions={
        <Button asChild size="sm" variant="outline" className="min-h-9">
          <Link to="/profile" search={{ tab: "competitive" }} data-profile-edit>
            <Pencil className="size-3.5" aria-hidden />
            <span className="max-[430px]:sr-only">{t("pf2.summary.edit")}</span>
          </Link>
        </Button>
      }
    >
      <dl
        className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border xl:grid-cols-3"
        data-player-summary
      >
        <Fact id="platform" icon="crosshair" label={t("profile.field.mainPlatform")}>
          {profile.mainPlatform ? t(platformLabelKey(profile.mainPlatform)) : null}
        </Fact>
        <Fact id="level" icon="trend" label={t("pf2.summary.level")}>
          {profile.currentLevel ? t(levelLabelKey(profile.currentLevel)) : null}
        </Fact>
        <Fact id="experience" icon="clock" label={t("profile.field.experienceCode")}>
          {profile.experience ? t(experienceLabelKey(profile.experience)) : null}
        </Fact>
        <Fact
          id="role"
          icon={main ? (ROLE_ICON[main] ?? "rifle") : "rifle"}
          label={t(main ? "pf2.summary.mainRole" : "pf2.summary.roles")}
          strong={Boolean(main)}
        >
          {main ? t(roleLabelKey(main)) : roles}
        </Fact>
        <Fact id="team" icon="shield" label={t("profile.field.team")}>
          {team ?? t("pf2.summary.noTeam")}
        </Fact>
        <Fact
          id="verification"
          icon="target"
          label={t("pf2.summary.verification")}
          strong={verification.verifiedBadge}
        >
          {verification.verifiedBadge
            ? t("verification.badge")
            : `${t("verification.notVerified")} · ${verification.percent}%`}
        </Fact>
      </dl>
    </ChartCard>
  );
}

export function PrimaryGoalCard({ goalCodes }: { goalCodes: readonly string[] }) {
  const t = useT();
  const [main, ...others] = goalCodes;
  return (
    <section
      className="surface-panel vgl-grid relative isolate overflow-hidden rounded-lg border border-border p-5"
      aria-labelledby="primary-goal-title"
      data-primary-goal={main ?? "none"}
    >
      <span aria-hidden className="absolute left-0 top-0 h-full w-1 bg-primary" />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex size-14 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
          <GameIcon name={main ? (GOAL_ICON[main] ?? "target") : "target"} className="size-7" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="primary-goal-title" className="text-sm font-medium text-muted-foreground">
            {t("pf2.goal.title")}
          </h2>
          <p className="mt-0.5 break-words font-display text-xl font-semibold text-foreground sm:text-2xl">
            {main ? t(goalLabelKey(main)) : t("pf2.goal.empty")}
          </p>
          {main ? null : (
            <p className="mt-1 text-sm text-muted-foreground">{t("pf2.goal.emptyHint")}</p>
          )}
          {others.length ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">{t("pf2.goal.secondary")}</span>
              <ul className="flex flex-wrap gap-2">
                {others.map((g) => (
                  <li
                    key={g}
                    className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background/50 px-2 py-1 text-xs text-foreground"
                  >
                    <GameIcon
                      name={GOAL_ICON[g] ?? "target"}
                      className="size-3.5 text-muted-foreground"
                    />
                    {t(goalLabelKey(g))}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <Button asChild variant={main ? "outline" : "default"} className="min-h-11 shrink-0">
          {main ? (
            <Link to="/goals">
              {t("pf2.goal.open")}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          ) : (
            <Link to="/profile" search={{ tab: "competitive" }}>
              {t("pf2.goal.choose")}
            </Link>
          )}
        </Button>
      </div>
    </section>
  );
}
