import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  canOpenTeamPath,
  LOADING_SECTIONS,
  PLAYER_ONLY_PATHS,
  teamSections,
  type TeamNavInput,
} from "@/lib/team/teamNav";

const read = (p: string) => readFileSync(p, "utf8");
const ALL = {
  staff: true,
  invite: true,
  manageApplications: true,
  publishListing: true,
  editBoard: true,
};
const member = (status: "active" | "suspended" = "active"): TeamNavInput => ({
  team: { status, myRole: "player", perms: ALL },
  request: null,
});
const player: TeamNavInput = { team: null, request: null };

describe("Missão 3 · F13 — members cannot see or open /teams and 'Criar equipe'", () => {
  it("menu: members have no /teams or /team/activate, players keep both", () => {
    for (const s of [member("active"), member("suspended")]) {
      for (const p of PLAYER_ONLY_PATHS) {
        expect(teamSections(s)).not.toContain(p);
        expect(canOpenTeamPath(s, p)).toBe(false);
      }
    }
    for (const p of PLAYER_ONLY_PATHS) expect(canOpenTeamPath(player, p)).toBe(true);
    expect(LOADING_SECTIONS).toEqual(["/team"]);
  });
  it("direct access redirects to the dashboard with an explanation", () => {
    const gate = read("src/components/team/PlayerOnlyGate.tsx");
    expect(gate).toContain(
      '<NavigateOnce to="/team" search={{ notice: "already-member" }} replace />',
    );
    expect(read("src/routes/_authenticated/teams.index.tsx")).toContain("<PlayerOnlyGate>");
    expect(read("src/routes/_authenticated/team.activate.tsx")).toContain("<PlayerOnlyGate>");
    expect(read("src/routes/_authenticated/team.index.tsx")).toContain(
      'data-team-notice="already-member"',
    );
  });
  it("server: finder empty for members; apply/create already raise TEAM_ALREADY_MEMBER", () => {
    const fns = read("src/lib/team/teamFinder.functions.ts");
    const list = fns.slice(
      fns.indexOf("export const listFinderTeams"),
      fns.indexOf("export const applyToTeam"),
    );
    expect(list).toMatch(/rpc\("my_active_team"\);\s*if \(myTeam\) return \[\];/);
    expect(read("supabase/migrations/20261208160000_team_t5_finder.sql")).toContain(
      "IF public.my_active_team() IS NOT NULL THEN RAISE EXCEPTION 'TEAM_ALREADY_MEMBER'",
    );
  });
  it("leaving invalidates every Times query (menu and pages update)", () => {
    expect(read("src/components/team/TeamSettings.tsx")).toContain(
      'void qc.invalidateQueries({ queryKey: ["team"] });',
    );
  });
});

describe("Missão 3 · F9 — LFT card has the real public-profile switch", () => {
  it("one shared switch bound to the same query key as /profile", () => {
    const toggle = read("src/components/profile/PublicProfileToggle.tsx");
    expect(toggle).toContain("<Switch");
    expect(toggle).toContain("setMyPublicProfile");
    expect(toggle).toContain('queryKey: ["team", "my-lft"]');
    expect(read("src/components/profile/PublicProfileCard.tsx")).toContain(
      "usePublicProfileSetting()",
    );
    const lft = read("src/components/team/LftEditor.tsx");
    expect(lft).toContain("<PublicProfileToggle />");
    expect(lft).not.toContain("team.act.goProfile");
  });
});
