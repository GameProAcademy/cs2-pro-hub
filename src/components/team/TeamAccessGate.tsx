/**
 * CS2 PRO TIMES — page gate for Times pages. It mirrors the menu (`teamNav.ts`): a user who
 * cannot use a page (no team yet, team dissolved, or missing permission) gets a clear message
 * and a way back to the player area instead of a half-working tool. This is UX only; the
 * server functions and RPCs refuse the same actions on their own.
 */
import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useTeamNav } from "@/components/team/useTeamNav";
import { useT } from "@/i18n";
import { canOpenTeamPath } from "@/lib/team/teamNav";

export function TeamAccessGate({ children }: { children: ReactNode }) {
  const t = useT();
  const pathname = useRouterState({ select: (st) => st.location.pathname });
  const nav = useTeamNav(true);
  if (nav.loading || !nav.state) {
    return <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />;
  }
  const allowed = canOpenTeamPath(
    {
      team: nav.state.team
        ? {
            status: nav.state.team.status,
            myRole: nav.state.team.myRole,
            perms: nav.state.team.perms,
          }
        : null,
      request: nav.state.request ? { status: nav.state.request.status } : null,
    },
    pathname,
  );
  if (allowed) return <>{children}</>;
  return (
    <div
      role="status"
      className="space-y-3 rounded-xl border border-border bg-card p-5 text-sm"
      data-team-gate={nav.mode}
    >
      <p className="font-semibold text-foreground">
        {nav.mode === "player" ? t("team.gate.noTeamTitle") : t("team.gate.noPermTitle")}
      </p>
      <p className="text-muted-foreground">
        {nav.mode === "player" ? t("team.gate.noTeamBody") : t("team.gate.noPermBody")}
      </p>
      <Link to="/team" className="inline-flex font-semibold text-primary">
        {t("team.gate.back")}
      </Link>
    </div>
  );
}
