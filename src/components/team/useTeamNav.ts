/**
 * CS2 PRO TIMES — the caller's authorized Times state for the menu, the `/team` shortcuts and
 * the page gates. One query (`getMyTeamState`) shared by all of them; any Times mutation that
 * invalidates the `["team"]` prefix refreshes the menu too.
 */
import { useQuery } from "@tanstack/react-query";

import { navItems, type NavItem } from "@/config/navigation";
import { isSetupAllowedPath } from "@/config/onboarding";
import { ACTIVATION_QUERY_KEY, getActivationState } from "@/lib/onboarding.functions";
import { getMyTeamState, type MyTeamState } from "@/lib/team/teamCore.functions";
import {
  LOADING_SECTIONS,
  teamNavMode,
  teamRequestBanner,
  teamSections,
  type TeamNavInput,
  type TeamNavMode,
  type TeamRequestBanner,
  type TeamSectionPath,
} from "@/lib/team/teamNav";

export const MY_TEAM_STATE_KEY = ["team", "my-state"] as const;

export function toNavInput(s: MyTeamState): TeamNavInput {
  return {
    team: s.team ? { status: s.team.status, myRole: s.team.myRole, perms: s.team.perms } : null,
    request: s.request ? { status: s.request.status } : null,
  };
}

export interface TeamNav {
  loading: boolean;
  state: MyTeamState | null;
  mode: TeamNavMode;
  banner: TeamRequestBanner;
  paths: TeamSectionPath[];
  items: NavItem[];
}

/** Player mode renames `/team` ("Meu time" would be wrong without a team). */
function itemFor(path: TeamSectionPath, mode: TeamNavMode): NavItem | null {
  const base = navItems.find((i) => i.to === path);
  if (!base) return null;
  if (path === "/team" && mode === "player") return { ...base, labelKey: "team.nav.playerHome" };
  return base;
}

export function useTeamNav(enabled = true): TeamNav {
  const q = useQuery({
    queryKey: MY_TEAM_STATE_KEY,
    queryFn: () => getMyTeamState(),
    enabled,
    staleTime: 30_000,
  });
  // Before the CS2 INSIGHTS activation only the Times player pages open (the rest goes to /setup).
  const activation = useQuery({
    queryKey: ACTIVATION_QUERY_KEY,
    queryFn: () => getActivationState(),
    enabled,
    staleTime: 60_000,
  });
  const activated = activation.data?.activated !== false;
  if (!q.data) {
    return {
      loading: q.isLoading || !enabled,
      state: null,
      mode: "player",
      banner: "none",
      paths: LOADING_SECTIONS,
      items: LOADING_SECTIONS.map((p) => itemFor(p, "player")).filter(Boolean) as NavItem[],
    };
  }
  const input = toNavInput(q.data);
  const mode = teamNavMode(input);
  const paths = teamSections(input).filter((p) => activated || isSetupAllowedPath(p));
  return {
    loading: false,
    state: q.data,
    mode,
    banner: teamRequestBanner(input),
    paths,
    items: paths.map((p) => itemFor(p, mode)).filter(Boolean) as NavItem[],
  };
}
