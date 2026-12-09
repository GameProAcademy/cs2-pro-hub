/**
 * CS2 PRO TIMES — the single place that decides which Times sections a user sees.
 *
 * The input is the AUTHORIZED state read on the server (`getMyTeamState`: the caller's own
 * membership row, its permissions and the latest team request). The menu, the shortcuts on
 * `/team` and the page gates all read this function, so they never disagree. It only hides
 * what the user cannot use: every action is still checked again by the RPCs (RLS + SECURITY
 * DEFINER), so tampering with the browser state never grants access.
 */
import type { TeamStatus } from "@/lib/team/teamCore";

export type TeamRequestStatus =
  "pending" | "approved" | "rejected" | "changes_requested" | "cancelled" | "consumed";

/** Permissions of the caller inside his team (owner has all of them). */
export interface TeamNavPerms {
  staff: boolean;
  invite: boolean;
  manageApplications: boolean;
  publishListing: boolean;
  editBoard: boolean;
}

export interface TeamNavInput {
  team: { status: TeamStatus; myRole: "owner" | "coach" | "player"; perms: TeamNavPerms } | null;
  request: { status: TeamRequestStatus } | null;
}

/**
 * - `player`: no active membership (never had a team, request pending/rejected, team dissolved
 *   or purged). Player tools only.
 * - `member`: member of an active or suspended team; sections follow his permissions.
 */
export type TeamNavMode = "player" | "member";

/** What the player sees about his team request next to the player menu. */
export type TeamRequestBanner = "none" | "pending" | "changes" | "approved" | "rejected";

export const PLAYER_SECTIONS = ["/team", "/teams", "/team/invites", "/team/activate"] as const;

/**
 * Member pages, in menu order. Missão 3 (F13): no "/teams" (Team Finder) and no
 * "/team/activate" (create a team) while the player belongs to a team.
 */
const MEMBER_SECTIONS = [
  "/team",
  "/team/matches",
  "/team/stats",
  "/team/lab",
  "/team/review",
  "/team/coach",
  "/team/opponents",
  "/team/calendar",
  "/team/recruit",
  "/team/scout",
  "/team/settings",
] as const;

export type TeamSectionPath = (typeof PLAYER_SECTIONS)[number] | (typeof MEMBER_SECTIONS)[number];

export function teamNavMode(s: TeamNavInput): TeamNavMode {
  if (s.team && (s.team.status === "active" || s.team.status === "suspended")) return "member";
  return "player";
}

export function teamRequestBanner(s: TeamNavInput): TeamRequestBanner {
  if (teamNavMode(s) === "member" || !s.request) return "none";
  switch (s.request.status) {
    case "pending":
      return "pending";
    case "changes_requested":
      return "changes";
    case "approved":
      return "approved";
    case "rejected":
      return "rejected";
    default:
      return "none";
  }
}

/** Recruiting (listing + applications) is for those who publish or decide applications. */
function canRecruit(t: NonNullable<TeamNavInput["team"]>): boolean {
  return t.status === "active" && (t.perms.publishListing || t.perms.manageApplications);
}

/** The Player Finder is for those who can invite or decide applications (same as the server). */
function canScout(t: NonNullable<TeamNavInput["team"]>): boolean {
  return t.status === "active" && (t.perms.invite || t.perms.manageApplications);
}

export function teamSections(s: TeamNavInput): TeamSectionPath[] {
  const t = s.team;
  if (!t || teamNavMode(s) === "player") return [...PLAYER_SECTIONS];
  return MEMBER_SECTIONS.filter((p) => {
    if (p === "/team/recruit") return canRecruit(t);
    if (p === "/team/scout") return canScout(t);
    return true;
  });
}

/** Sections shown while the state is still loading: only what every user can open. */
export const LOADING_SECTIONS: TeamSectionPath[] = ["/team"];

/** Pages only for players without a team (Team Finder, create a team). */
export const PLAYER_ONLY_PATHS = ["/teams", "/team/activate"] as const;

/** Whether a Times page may be shown for this state (pages outside Times are always allowed). */
export function canOpenTeamPath(s: TeamNavInput, path: string): boolean {
  const all = new Set<string>([...PLAYER_SECTIONS, ...MEMBER_SECTIONS]);
  const base = path.startsWith("/team/lab/") ? "/team/lab" : path;
  if (!all.has(base)) return true;
  return (teamSections(s) as string[]).includes(base);
}
