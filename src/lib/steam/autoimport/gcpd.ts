/**
 * STEAM AUTO-IMPORT — reader of the player's own "Personal Game Data" match pages
 * (`steamcommunity.com/my/gcpd/730?tab=matchhistorypremier|competitive|wingman&ajax=1`).
 *
 * The pages are fetched in the PLAYER'S browser by the companion extension with the player's own
 * Steam session (the session never leaves the browser). This module only parses the returned HTML
 * and builds the allow-listed URLs; it never fetches anything itself.
 *
 * Structure (same one the open-source Leetify GCPD uploader relied on): each match is a
 * `td.val_left` cell holding `table.csgo_scoreboard_inner_left`; row 1 = mode + map, row 2 =
 * "YYYY-MM-DD HH:MM:SS GMT", and — while Valve keeps it — an anchor to
 * `http(s)://replayN.valve.net/730/<matchid>_<n>.dem.bz2`. Anything that does not match these
 * shapes is reported as unparsed, never guessed.
 */

export const GCPD_TABS = [
  "matchhistorypremier",
  "matchhistorycompetitive",
  "matchhistorywingman",
] as const;
export type GcpdTab = (typeof GCPD_TABS)[number];

export const REPLAY_URL_RE =
  /^https?:\/\/replay(\d{1,4})\.valve\.net\/730\/(\d{1,24})_(\d{1,12})\.dem\.bz2$/;
const TIME_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/;
const MAP_SAFE_RE = /^[A-Za-z0-9_ ]{1,40}$/;

export interface GcpdMatch {
  valveMatchId: string;
  replayUrl: string | null;
  matchStartedAt: string | null;
  mapName: string | null;
  tab: GcpdTab;
}

export interface GcpdPage {
  matches: GcpdMatch[];
  /** Cells that did not look like a match (structure changed / not a scoreboard). */
  unparsed: number;
  /** Match cells listed WITHOUT a replay link (expired / not recorded): past the replay window. */
  withoutReplay: number;
  continueToken: string | null;
  /** Steam's "continue_text": usually the date of the next page ("YYYY-MM-DD"). */
  continueText: string | null;
}

export function gcpdUrl(tab: GcpdTab, continueToken?: string | null): string {
  const u = new URL("https://steamcommunity.com/my/gcpd/730");
  u.searchParams.set("ajax", "1");
  u.searchParams.set("tab", tab);
  if (continueToken) u.searchParams.set("continue_token", continueToken);
  return u.toString();
}

/** Valve match id from a replay URL (leading zeros removed), or null. */
export function matchIdFromReplayUrl(url: string): string | null {
  const m = REPLAY_URL_RE.exec(url.trim());
  if (!m) return null;
  try {
    return BigInt(m[2]!).toString();
  } catch {
    return null;
  }
}

function parseTime(text: string | null | undefined): string | null {
  const m = TIME_RE.exec((text ?? "").trim());
  if (!m) return null;
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`;
  return Number.isFinite(Date.parse(iso)) ? iso : null;
}

/** "Premier Mirage" → "Mirage"; "Competitive Dust II" → "Dust II"; unknown shapes → null. */
export function mapFromModeLine(text: string | null | undefined): string | null {
  const line = (text ?? "").replace(/\s+/g, " ").trim();
  if (!line) return null;
  const stripped = line.replace(/^(Premier|Competitive|Wingman|Ranked|Unranked)\s+/i, "").trim();
  return MAP_SAFE_RE.test(stripped) ? stripped : null;
}

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function textOf(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parses the `html` of one ajax answer. String-based on purpose (no DOM): it runs the same in a
 * page, a worker or Node tests, and it only ever reads three facts from each scoreboard.
 */
export function parseGcpdHtml(
  html: string,
  tab: GcpdTab,
): Omit<GcpdPage, "continueToken" | "continueText"> {
  const cells = (html.match(/<td[^>]*class="[^"]*\bval_left\b[^"]*"/g) ?? []).length;
  const tables =
    html.match(
      /<table[^>]*class="[^"]*\bcsgo_scoreboard_inner_left\b[^"]*"[^>]*>[\s\S]*?<\/table>/g,
    ) ?? [];
  const matches: GcpdMatch[] = [];
  let withoutReplay = 0;
  let unparsed = Math.max(0, cells - tables.length);
  for (const table of tables) {
    const rows = (table.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []).map(textOf);
    const hrefs = [...table.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map((m) =>
      decodeEntities(m[1]!).trim(),
    );
    const replayUrl = hrefs.find((h) => REPLAY_URL_RE.test(h)) ?? null;
    const matchStartedAt = parseTime(rows[1]);
    const mapName = mapFromModeLine(rows[0]);
    const valveMatchId = replayUrl ? matchIdFromReplayUrl(replayUrl) : null;
    if (!valveMatchId) {
      // Without a replay link Steam shows no match id: the match cannot be identified here, so it
      // is not invented (its existence is still known through the History API).
      if (replayUrl) unparsed += 1;
      else if (matchStartedAt) withoutReplay += 1;
      else unparsed += 1;
      continue;
    }
    matches.push({ valveMatchId, replayUrl, matchStartedAt, mapName, tab });
  }
  return { matches, unparsed, withoutReplay };
}

export function isGcpdAjaxBody(
  value: unknown,
): value is { success?: boolean; html: string; continue_token?: string; continue_text?: string } {
  return Boolean(value) && typeof (value as { html?: unknown }).html === "string";
}

/** SteamID64 of the logged-in browser session, from a redirect URL or the `?xml=1` profile. */
export function steamIdFromProfileUrl(url: string): string | null {
  const m = /^https:\/\/steamcommunity\.com\/profiles\/(7656119\d{10})(?:[/?#]|$)/.exec(url);
  return m ? m[1]! : null;
}

export function steamIdFromProfileXml(xml: string): string | null {
  const m = /<steamID64>\s*(7656119\d{10})\s*<\/steamID64>/.exec(xml);
  return m ? m[1]! : null;
}

/** Steam redirected to its login page: the browser session is missing or expired. */
export function isSteamLoginUrl(url: string): boolean {
  return /^https:\/\/(steamcommunity\.com\/login|login\.steampowered\.com|store\.steampowered\.com\/login)/.test(
    url,
  );
}
