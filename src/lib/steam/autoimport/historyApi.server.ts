/**
 * STEAM AUTO-IMPORT — client of `ICSGOPlayers_730/GetNextMatchSharingCode/v1` (SERVER ONLY).
 *
 * Contract (Valve Developer Community, "Counter-Strike: Global Offensive Access Match History",
 * still the documented mechanism for CS2):
 *   GET https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1
 *       ?key=<Steam Web API key>&steamid=<SteamID64>&steamidkey=<Game Authentication Code>
 *       &knowncode=<Match Sharing Code>
 *   200 + result.nextcode = the share code of the user's NEXT match.
 *   202 + nextcode "n/a"  = the known code is the LAST match in the user's history (end of chain).
 *   Other statuses are classified conservatively below; the exact mapping of 403/412 is confirmed
 *   only by the real-account proof (docs/steam-auto-import/PHASE1_HISTORY_API.md).
 *
 * Three different values, never confused:
 *   - Steam Web API key      → server env STEAM_WEB_API_KEY (developer credential, never from users).
 *   - Game Authentication Code (steamidkey) → per-user SECRET; accepted only as a function argument,
 *                              never logged, never returned, never part of an error message.
 *   - Match Sharing Code (knowncode / nextcode) → match identifier and cursor, not a secret.
 *
 * Nothing here persists anything; callers decide when a discovered code is stored and only then
 * advance their cursor.
 */
import { isShareCode } from "./shareCode";

export const GET_NEXT_MATCH_SHARING_CODE_URL =
  "https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1";

/** "AAAA-AAAAA-AAAA" (Valve's documented shape of the Game Authentication Code). */
export const AUTH_CODE_RE = /^[A-Za-z0-9]{4}-[A-Za-z0-9]{5}-[A-Za-z0-9]{4}$/;
export const STEAM_ID64_RE = /^7656119\d{10}$/;

export type HistoryErrorReason =
  /** The Game Authentication Code is not accepted for this SteamID (wrong, revoked, other account). */
  | "authorization_invalid"
  /** The known code is not accepted (not this user's, too old — Valve: at most one month — or invalid). */
  | "invalid_cursor"
  | "rate_limited"
  /** The CS2 INSIGHTS developer key is missing/rejected: an operator problem, never the user's. */
  | "config_error"
  /** Timeout, network failure, 5xx or an unreadable body. */
  | "provider_error";

export type HistoryStep =
  | { kind: "next"; httpStatus: number; nextCode: string }
  | { kind: "end_of_chain"; httpStatus: number }
  | {
      kind: "error";
      reason: HistoryErrorReason;
      httpStatus: number | null;
      /** Seconds from Retry-After, when Valve sent one. */
      retryAfterSec: number | null;
    };

export interface HistoryRequest {
  apiKey: string;
  steamId64: string;
  /** Game Authentication Code — a secret. */
  authCode: string;
  knownCode: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

function retryAfter(res: Response): number | null {
  const raw = res.headers.get("retry-after");
  if (!raw) return null;
  const n = Number(raw);
  if (Number.isFinite(n) && n >= 0) return Math.min(n, 3600);
  const at = Date.parse(raw);
  return Number.isFinite(at)
    ? Math.max(0, Math.min(3600, Math.round((at - Date.now()) / 1000)))
    : null;
}

/** Pure classification of one HTTP answer (exported for tests). */
export function classifyHistoryResponse(
  status: number,
  body: unknown,
  retryAfterSec: number | null = null,
): HistoryStep {
  const nextcode =
    body && typeof body === "object"
      ? (body as { result?: { nextcode?: unknown } }).result?.nextcode
      : undefined;
  if (status === 200 && isShareCode(nextcode))
    return { kind: "next", httpStatus: 200, nextCode: nextcode };
  if (status === 202 || (status === 200 && nextcode === "n/a"))
    return { kind: "end_of_chain", httpStatus: status };
  if (status === 200)
    // 200 without a usable code: never treated as a match nor as the end of the chain.
    return { kind: "error", reason: "provider_error", httpStatus: 200, retryAfterSec: null };
  if (status === 429)
    return { kind: "error", reason: "rate_limited", httpStatus: 429, retryAfterSec };
  if (status === 401)
    return { kind: "error", reason: "config_error", httpStatus: 401, retryAfterSec: null };
  if (status === 403)
    return { kind: "error", reason: "authorization_invalid", httpStatus: 403, retryAfterSec: null };
  if (status === 412 || status === 400)
    return { kind: "error", reason: "invalid_cursor", httpStatus: status, retryAfterSec: null };
  return { kind: "error", reason: "provider_error", httpStatus: status, retryAfterSec };
}

/**
 * One call. Never throws: every failure is a classified step. The URL (which carries the developer
 * key and the user's authentication code) is never logged, returned or put into an Error.
 */
export async function fetchNextShareCode(req: HistoryRequest): Promise<HistoryStep> {
  if (!req.apiKey)
    return { kind: "error", reason: "config_error", httpStatus: null, retryAfterSec: null };
  if (!STEAM_ID64_RE.test(req.steamId64) || !AUTH_CODE_RE.test(req.authCode))
    return {
      kind: "error",
      reason: "authorization_invalid",
      httpStatus: null,
      retryAfterSec: null,
    };
  if (!isShareCode(req.knownCode))
    return { kind: "error", reason: "invalid_cursor", httpStatus: null, retryAfterSec: null };

  const params = new URLSearchParams({
    key: req.apiKey,
    steamid: req.steamId64,
    steamidkey: req.authCode,
    knowncode: req.knownCode,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? 10_000);
  try {
    const res = await (req.fetchImpl ?? fetch)(`${GET_NEXT_MATCH_SHARING_CODE_URL}?${params}`, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: controller.signal,
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return classifyHistoryResponse(res.status, body, retryAfter(res));
  } catch {
    return { kind: "error", reason: "provider_error", httpStatus: null, retryAfterSec: null };
  } finally {
    clearTimeout(timer);
  }
}

export type StopReason =
  | "end_of_chain"
  | "page_limit"
  | "time_budget"
  | "rate_limited"
  | "invalid_cursor"
  | "expired_initial_code"
  | "provider_error"
  | "authorization_invalid"
  | "config_error"
  | "revoked";

export interface WalkResult {
  /** Codes discovered, in chain order; each was handed to `onDiscovered` (persisted) first. */
  discovered: string[];
  /** The last code the caller confirmed persisting: the only value a cursor may advance to. */
  lastConfirmedCode: string;
  stopReason: StopReason;
  /** True when the walk stopped for a budget/limit, not because the chain ended. */
  partial: boolean;
  pages: number;
  httpStatuses: Array<number | null>;
}

export interface WalkOptions extends Omit<HistoryRequest, "knownCode"> {
  startCode: string;
  maxPages: number;
  timeBudgetMs: number;
  /** Persist the code; resolve only after it is durable. A rejection stops the walk safely. */
  onDiscovered: (code: string) => Promise<void>;
  /** Checked before every call (pause / revoke between pages). */
  shouldContinue?: () => Promise<boolean>;
  /** True when the START code is the user's initial code (412 then means "too old / invalid"). */
  startIsInitialCode?: boolean;
  delayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Bounded walk along the chain. The cursor never moves past a code that `onDiscovered` did not
 * confirm, so a crash at any point can be resumed from `lastConfirmedCode` without losing matches
 * (re-reading one code is harmless: discovery is idempotent on the caller's side).
 */
export async function walkHistory(opts: WalkOptions): Promise<WalkResult> {
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const started = now();
  const discovered: string[] = [];
  const httpStatuses: Array<number | null> = [];
  let cursor = opts.startCode;
  let pages = 0;
  const done = (stopReason: StopReason): WalkResult => ({
    discovered,
    lastConfirmedCode: cursor,
    stopReason,
    partial: !["end_of_chain"].includes(stopReason),
    pages,
    httpStatuses,
  });

  for (;;) {
    if (opts.shouldContinue && !(await opts.shouldContinue())) return done("revoked");
    if (pages >= opts.maxPages) return done("page_limit");
    if (now() - started >= opts.timeBudgetMs) return done("time_budget");
    if (pages > 0 && (opts.delayMs ?? 1000) > 0) await sleep(opts.delayMs ?? 1000);

    const step = await fetchNextShareCode({ ...opts, knownCode: cursor });
    pages++;
    httpStatuses.push(step.httpStatus);
    if (step.kind === "end_of_chain") return done("end_of_chain");
    if (step.kind === "error") {
      if (step.reason === "invalid_cursor")
        return done(
          opts.startIsInitialCode && pages === 1 ? "expired_initial_code" : "invalid_cursor",
        );
      return done(step.reason);
    }
    if (step.nextCode === cursor || discovered.includes(step.nextCode))
      // Repeated page: never loop on it.
      return done("provider_error");
    try {
      await opts.onDiscovered(step.nextCode);
    } catch {
      return done("provider_error");
    }
    discovered.push(step.nextCode);
    cursor = step.nextCode;
  }
}
