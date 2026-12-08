/**
 * CS2 PRO TIMES — roster board: five starter slots (broadcast line-up style), substitutes and the
 * coach. Empty slots are shown as open places, never filled with placeholders.
 */
import { Crown, GraduationCap, UserRound } from "lucide-react";

import { useT, type TranslationKey } from "@/i18n";
import type { MyTeamView, TeamMemberView } from "@/lib/team/teamCore.functions";
import { cn } from "@/lib/utils";

function MemberCard({ m }: { m: TeamMemberView }) {
  const t = useT();
  return (
    <li
      data-member-slot={m.rosterType}
      className={cn(
        "relative flex min-h-36 flex-col items-center justify-center gap-2 rounded-xl border bg-card p-3 text-center",
        m.isMe ? "border-primary/60" : "border-border",
      )}
    >
      {m.adminRole === "owner" ? (
        <Crown
          className="absolute right-2 top-2 size-4 text-primary"
          aria-label={t("team.adminRole.owner")}
        />
      ) : null}
      <span className="flex size-12 items-center justify-center rounded-full border border-border bg-background">
        {m.adminRole === "coach" || m.isCoach ? (
          <GraduationCap className="size-6 text-primary" aria-hidden />
        ) : (
          <UserRound className="size-6 text-muted-foreground" aria-hidden />
        )}
      </span>
      <span className="max-w-full truncate font-semibold text-foreground">
        {m.nickname ?? t("team.member.unnamed")}
      </span>
      <span className="text-xs uppercase tracking-wide text-muted-foreground">
        {t(`team.adminRole.${m.adminRole}` as TranslationKey)}
        {m.isCoach ? ` · ${t("team.coach")}` : ""}
      </span>
      {m.sportRoles.length ? (
        <span className="flex flex-wrap justify-center gap-1">
          {m.sportRoles.map((r) => (
            <span
              key={r}
              className="rounded border border-border px-1.5 py-0.5 text-xs font-semibold uppercase text-foreground"
            >
              {t(`team.role.${r}` as TranslationKey)}
            </span>
          ))}
        </span>
      ) : null}
    </li>
  );
}

function EmptySlot({ label }: { label: string }) {
  return (
    <li className="flex min-h-36 items-center justify-center rounded-xl border border-dashed border-border/70 p-3 text-center text-sm text-muted-foreground">
      {label}
    </li>
  );
}

export function TeamRoster({ team }: { team: MyTeamView }) {
  const t = useT();
  const starters = team.members.filter((m) => m.rosterType === "starter");
  const subs = team.members.filter((m) => m.rosterType === "substitute");
  const staff = team.members.filter((m) => m.rosterType === "staff");
  return (
    <div className="space-y-6" data-team-roster>
      <section>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
          {t("team.roster.starters")} · {starters.length}/5
        </h2>
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {starters.map((m) => (
            <MemberCard key={m.memberId} m={m} />
          ))}
          {Array.from({ length: Math.max(0, 5 - starters.length) }, (_, i) => (
            <EmptySlot key={`s${i}`} label={t("team.roster.openSlot")} />
          ))}
        </ul>
      </section>
      <div className="grid gap-6 md:grid-cols-2">
        <section>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {t("team.roster.subs")} · {subs.length}/2
          </h2>
          <ul className="grid grid-cols-2 gap-3">
            {subs.map((m) => (
              <MemberCard key={m.memberId} m={m} />
            ))}
            {Array.from({ length: Math.max(0, 2 - subs.length) }, (_, i) => (
              <EmptySlot key={`b${i}`} label={t("team.roster.openSlot")} />
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {t("team.coach")}
          </h2>
          <ul className="grid grid-cols-2 gap-3">
            {staff.map((m) => (
              <MemberCard key={m.memberId} m={m} />
            ))}
            {team.coachMode === "dedicated" && staff.length === 0 ? (
              <EmptySlot label={t("team.roster.openCoach")} />
            ) : null}
            {team.coachMode === "none" ? <EmptySlot label={t("team.coachMode.none")} /> : null}
            {team.coachMode === "player" ? (
              <EmptySlot
                label={
                  team.members.find((m) => m.isCoach)?.nickname ?? t("team.roster.coachFromPlayers")
                }
              />
            ) : null}
          </ul>
        </section>
      </div>
    </div>
  );
}
