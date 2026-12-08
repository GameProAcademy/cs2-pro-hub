/**
 * UX-1.8 / R-11: the screen the player has open, sent with a Coach question. Only allow-listed
 * values leave the browser: the area and page, a match uuid and a Match Room tab, and (VGL 7.0.1)
 * the map of /maps, the round in focus and a saved moment the player asked about. The server
 * re-validates every one of them against the caller's own data and never echoes anything else.
 */
import { areaOf } from "@/config/navigation";
import type { CoachScreen, CoachScreenPage } from "@/lib/coach/coachContext";
import { COACH_SCREEN_TABS } from "@/lib/coach/coachContext";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Route → page (VGL 7.0.1). A Match Room is "match"; its replay tab stays "match" + tab. */
const PAGES: ReadonlyArray<[RegExp, CoachScreenPage]> = [
  [/^\/dashboard\/?$/, "dashboard"],
  [/^\/matches\/[0-9a-f-]{36}\/?$/, "match"],
  [/^\/(matches|rounds|deaths|duels|utility)\/?$/, "matches"],
  [/^\/replay\/?$/, "replay"],
  [/^\/moments\/?$/, "moments"],
  [/^\/maps\/?$/, "maps"],
  [/^\/analysis\/?$/, "xray"],
  [/^\/player-dna\/?$/, "player-dna"],
  [/^\/performance\/?$/, "performance"],
  [/^\/evolution\/?$/, "evolution"],
  [/^\/arsenal\/?$/, "arsenal"],
  [/^\/training\/?$/, "training"],
  [/^\/goals\/?$/, "goals"],
  [/^\/coach\/?$/, "coach"],
];

export function coachPageOf(pathname: string): CoachScreenPage | null {
  return PAGES.find(([re]) => re.test(pathname))?.[1] ?? null;
}

/** Focus a contextual action can add (e.g. "Analisar este momento"); merged by the chat. */
export interface CoachFocusHint {
  matchId?: string | undefined;
  round?: number | undefined;
  momentId?: string | undefined;
  map?: string | undefined;
}

export function coachScreenFrom(
  pathname: string,
  search: Record<string, unknown>,
  hint: CoachFocusHint | null = null,
): CoachScreen | null {
  const area = areaOf(pathname);
  // CS2 PRO TIMES: team pages give no screen context to the individual AI Coach (its prompt and
  // contract stay unchanged; the Team Coach is a separate module).
  if (!area || area.id === "team") return null;
  const page = coachPageOf(pathname);
  const room = /^\/matches\/([0-9a-f-]{36})\/?$/.exec(pathname);
  const fromSearch = typeof search["matchId"] === "string" ? search["matchId"] : null;
  const candidate = hint?.matchId ?? room?.[1] ?? fromSearch;
  const matchId = candidate && UUID.test(candidate) ? candidate : null;
  const rawTab = room ? (search["tab"] ?? "summary") : null;
  const tab =
    matchId &&
    typeof rawTab === "string" &&
    (COACH_SCREEN_TABS as readonly string[]).includes(rawTab)
      ? (rawTab as CoachScreen["tab"])
      : null;
  const rawMap = hint?.map ?? (page === "maps" ? search["map"] : null);
  const map = typeof rawMap === "string" && /^[a-z0-9_]{2,32}$/.test(rawMap) ? rawMap : null;
  const rawRound = hint?.round ?? search["round"];
  const round =
    matchId && typeof rawRound === "number" && Number.isInteger(rawRound) && rawRound >= 1
      ? rawRound
      : null;
  const momentId = hint?.momentId && UUID.test(hint.momentId) ? hint.momentId : null;
  return { area: area.id, matchId, tab, page, map, round, momentId };
}
