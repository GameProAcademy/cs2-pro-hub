import { describe, expect, it } from "vitest";

import {
  PLAYER_SECTIONS,
  canOpenTeamPath,
  teamNavMode,
  teamRequestBanner,
  teamSections,
  type TeamNavInput,
  type TeamNavPerms,
} from "@/lib/team/teamNav";

const NONE: TeamNavPerms = {
  staff: false,
  invite: false,
  manageApplications: false,
  publishListing: false,
  editBoard: false,
};
const ALL: TeamNavPerms = {
  staff: true,
  invite: true,
  manageApplications: true,
  publishListing: true,
  editBoard: true,
};
const MEMBER_ONLY = [
  "/team/matches",
  "/team/stats",
  "/team/lab",
  "/team/review",
  "/team/coach",
  "/team/opponents",
  "/team/calendar",
  "/team/settings",
];

const player: TeamNavInput = { team: null, request: null };
const withRequest = (status: NonNullable<TeamNavInput["request"]>["status"]): TeamNavInput => ({
  team: null,
  request: { status },
});
const member = (
  perms: TeamNavPerms,
  status: "active" | "suspended" | "archived" | "purged" = "active",
  role: "owner" | "coach" | "player" = "player",
): TeamNavInput => ({ team: { status, myRole: role, perms }, request: { status: "consumed" } });

describe("teamNav — common player (automatic, no team, no request)", () => {
  it("gets the player menu only", () => {
    expect(teamNavMode(player)).toBe("player");
    expect(teamSections(player)).toEqual([...PLAYER_SECTIONS]);
    expect(teamRequestBanner(player)).toBe("none");
  });
  it("cannot open any team-management page", () => {
    for (const p of [...MEMBER_ONLY, "/team/recruit", "/team/scout", "/team/lab/abc"])
      expect(canOpenTeamPath(player, p)).toBe(false);
  });
  it("can open the player pages", () => {
    for (const p of ["/team", "/teams", "/team/invites", "/team/activate"])
      expect(canOpenTeamPath(player, p)).toBe(true);
  });
  it("does not gate pages outside Times", () => {
    expect(canOpenTeamPath(player, "/matches")).toBe(true);
    expect(canOpenTeamPath(player, "/t/some-team")).toBe(true);
  });
});

describe("teamNav — team request lifecycle", () => {
  it("pending: player menu + tracking, no management", () => {
    const s = withRequest("pending");
    expect(teamNavMode(s)).toBe("player");
    expect(teamRequestBanner(s)).toBe("pending");
    expect(teamSections(s)).toEqual([...PLAYER_SECTIONS]);
    expect(canOpenTeamPath(s, "/team/settings")).toBe(false);
  });
  it("changes requested and approved-but-not-created stay in player mode", () => {
    expect(teamRequestBanner(withRequest("changes_requested"))).toBe("changes");
    expect(teamRequestBanner(withRequest("approved"))).toBe("approved");
    expect(teamNavMode(withRequest("approved"))).toBe("player");
    expect(canOpenTeamPath(withRequest("approved"), "/team/lab")).toBe(false);
  });
  it("rejected: player menu + decision, no admin access", () => {
    const s = withRequest("rejected");
    expect(teamRequestBanner(s)).toBe("rejected");
    expect(teamSections(s)).toEqual([...PLAYER_SECTIONS]);
    expect(canOpenTeamPath(s, "/team/recruit")).toBe(false);
  });
  it("cancelled or consumed requests without a team show nothing special", () => {
    expect(teamRequestBanner(withRequest("cancelled"))).toBe("none");
    expect(teamRequestBanner(withRequest("consumed"))).toBe("none");
  });
});

describe("teamNav — approved team (member mode follows permissions)", () => {
  it("owner gets the full menu", () => {
    const s = member(ALL, "active", "owner");
    expect(teamNavMode(s)).toBe("member");
    const sec = teamSections(s);
    for (const p of [...MEMBER_ONLY, "/team/recruit", "/team/scout"]) expect(sec).toContain(p);
    expect(sec).not.toContain("/team/activate");
    expect(sec).not.toContain("/team/invites");
    expect(teamRequestBanner(s)).toBe("none");
  });
  it("plain member: team tools without recruiting/scouting", () => {
    const s = member(NONE);
    const sec = teamSections(s);
    for (const p of MEMBER_ONLY) expect(sec).toContain(p);
    expect(sec).not.toContain("/team/recruit");
    expect(sec).not.toContain("/team/scout");
    expect(canOpenTeamPath(s, "/team/recruit")).toBe(false);
    expect(canOpenTeamPath(s, "/team/lab/board-1")).toBe(true);
  });
  it("delegated permissions open exactly their pages", () => {
    expect(teamSections(member({ ...NONE, invite: true }))).toContain("/team/scout");
    expect(teamSections(member({ ...NONE, invite: true }))).not.toContain("/team/recruit");
    expect(teamSections(member({ ...NONE, publishListing: true }))).toContain("/team/recruit");
    const apps = teamSections(member({ ...NONE, manageApplications: true }));
    expect(apps).toContain("/team/recruit");
    expect(apps).toContain("/team/scout");
  });
  it("suspended team keeps member tools but no recruiting/scouting", () => {
    const s = member(ALL, "suspended", "owner");
    expect(teamNavMode(s)).toBe("member");
    expect(teamSections(s)).not.toContain("/team/recruit");
    expect(teamSections(s)).not.toContain("/team/scout");
  });
});

describe("teamNav — dissolution and removal", () => {
  it("archived or purged team returns the user to the player menu", () => {
    for (const st of ["archived", "purged"] as const) {
      const s = member(ALL, st, "owner");
      expect(teamNavMode(s)).toBe("player");
      expect(teamSections(s)).toEqual([...PLAYER_SECTIONS]);
      expect(canOpenTeamPath(s, "/team/settings")).toBe(false);
      expect(canOpenTeamPath(s, "/team/activate")).toBe(true);
    }
  });
  it("after dissolution the membership row is gone: same as a common player", () => {
    expect(teamSections({ team: null, request: { status: "consumed" } })).toEqual([
      ...PLAYER_SECTIONS,
    ]);
  });
});
