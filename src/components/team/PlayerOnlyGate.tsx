/**
 * Missão 3 (Frente 13) — Team Finder (/teams) and "Criar equipe" (/team/activate) are only for
 * players without a team. A member who opens them directly is sent to the team dashboard, which
 * explains why (`?notice=already-member`). The server refuses the same actions on its own:
 * `listFinderTeams` returns nothing to members and the apply/create RPCs raise
 * TEAM_ALREADY_MEMBER.
 */
import type { ReactNode } from "react";

import { NavigateOnce } from "@/components/common/NavigateOnce";
import { useTeamNav } from "@/components/team/useTeamNav";

export function PlayerOnlyGate({ children }: { children: ReactNode }) {
  const nav = useTeamNav(true);
  if (nav.loading || !nav.state)
    return <div className="h-48 animate-pulse rounded-xl border border-border bg-card" />;
  if (nav.mode === "member")
    return <NavigateOnce to="/team" search={{ notice: "already-member" }} replace />;
  return <>{children}</>;
}
