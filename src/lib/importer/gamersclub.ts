/**
 * MATCH IMPORTER — Gamers Club adapter (page side).
 *
 * Observed on gamersclub.com.br on 2026-12-02 with a real logged-in session (evidence in
 * docs/match-importer/GAMERSCLUB_INVESTIGATION.md):
 *   GET /api/v1/user/me                          → { id, nick, steamid, … }  (logged-in account)
 *   GET /api/box/init/{playerId}                 → { lastMatches: [{ id, map, type: "lobby", … }] }
 *   GET /players/get_playerLobbyResults/{YYYY-MM}/{page} → { lista, pagination, selectDates }
 *   GET /lobby/match/{matchId}/1                 → { data: "dd/mm/yyyy hh:mm", demoAvailable,
 *                                                    jogos: { map_name, demo: "<file>.dem", … } }
 *   GET /lobby/demoDownload/{matchId}            → { success, demo: "https://demos.gamersclub.com.br/<token>.dem" }
 *   the demo host serves a plain CS2 .dem (PBDEMS2), NOT readable by pages (no CORS): only the
 *   extension's service worker can fetch it. Demos appear within 48 h and stay 7 days.
 *
 * Every request goes through the CS2 INSIGHTS Match Importer extension with the player's own session; this
 * module only builds the allow-listed URLs, parses answers and orchestrates. Fields such as e-mail in
 * `/api/v1/user/me` are never read beyond id/steamid and never leave the page.
 */
import { CompanionError, type Companion } from "@/lib/steam/autoimport/companion";

import { DemoFileError, prepareDemoBytes, type PrepareOptions } from "./demoFile";

export const GC_ORIGIN = "https://gamersclub.com.br";
export const GC_DEMO_URL_RE =
  /^https:\/\/demos\.gamersclub\.com\.br\/[A-Za-z0-9._-]{8,200}\.dem(\.(bz2|gz))?$/;
const ID_RE = /^\d{1,12}$/;

export const gcUrls = {
  me: () => `${GC_ORIGIN}/api/v1/user/me`,
  boxInit: (playerId: string) => `${GC_ORIGIN}/api/box/init/${assertId(playerId)}`,
  lobbyResults: (month: string, page: number) => {
    if (!/^\d{4}-\d{2}$/.test(month) || !Number.isInteger(page) || page < 1 || page > 20) {
      throw new Error("BAD_GC_URL");
    }
    return `${GC_ORIGIN}/players/get_playerLobbyResults/${month}/${page}`;
  },
  match: (matchId: string) => `${GC_ORIGIN}/lobby/match/${assertId(matchId)}/1`,
  demoDownload: (matchId: string) => `${GC_ORIGIN}/lobby/demoDownload/${assertId(matchId)}`,
};

function assertId(id: string): string {
  if (!ID_RE.test(id)) throw new Error("BAD_GC_URL");
  return id;
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Logged-in Gamers Club account: only its id and SteamID64 are read (never e-mail/name). */
export function parseGcMe(text: string): { gcPlayerId: string; steamId64: string | null } | null {
  const me = json(text) as { id?: unknown; steamid?: unknown } | null;
  if (!me || (typeof me.id !== "number" && typeof me.id !== "string")) return null;
  const gcPlayerId = String(me.id);
  if (!ID_RE.test(gcPlayerId)) return null;
  const steam =
    typeof me.steamid === "string" && /^7656119\d{10}$/.test(me.steamid) ? me.steamid : null;
  return { gcPlayerId, steamId64: steam };
}

/** Match ids from `/api/box/init/{id}` → lastMatches[].id (lobby matches only). */
export function parseBoxInitMatchIds(text: string): string[] {
  const j = json(text) as { lastMatches?: Array<{ id?: unknown; type?: unknown }> } | null;
  const out: string[] = [];
  for (const m of j?.lastMatches ?? []) {
    const id = String(m?.id ?? "");
    if (ID_RE.test(id) && (m?.type === undefined || m.type === "lobby")) out.push(id);
  }
  return out;
}

const LIST_ID_KEYS = /^(id|idlobby_game|idlobby|id_lobby_game|match_?id|idmatch|id_partida)$/i;

/**
 * Match ids from `/players/get_playerLobbyResults` `lista`. Item shape could not be observed (the
 * owner's account has no matches), so ids are taken only from id-like keys or `/lobby/match/<id>`
 * links inside `lista`, and only in the observed id range (7–9 digits).
 */
export function parseLobbyResultsMatchIds(text: string): { ids: string[]; pagesTotal: number } {
  const j = json(text) as { lista?: unknown; pagination?: { pages_total?: unknown } } | null;
  const ids = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (depth > 4 || node === null || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const n of node) visit(n, depth + 1);
      return;
    }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (LIST_ID_KEYS.test(k) && /^\d{7,9}$/.test(String(v))) ids.add(String(v));
      if (typeof v === "string") {
        for (const m of v.matchAll(/\/lobby\/match\/(\d{7,9})/g)) ids.add(m[1]!);
      }
      visit(v, depth + 1);
    }
  };
  visit(j?.lista, 0);
  const pagesTotal = Number(j?.pagination?.pages_total ?? 0);
  return { ids: [...ids], pagesTotal: Number.isFinite(pagesTotal) ? pagesTotal : 0 };
}

export interface GcMatchFacts {
  gcMatchId: string;
  demoAvailable: boolean;
  mapName: string | null;
  playedAt: string | null;
}

/** "29/11/2026 18:01" is Brasília time (UTC-3, no DST since 2019). */
export function parseGcDate(text: unknown): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:00-03:00`;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

export function parseGcMatch(gcMatchId: string, text: string): GcMatchFacts | null {
  const j = json(text) as {
    success?: unknown;
    data?: unknown;
    demoAvailable?: unknown;
    jogos?: { map_name?: unknown };
  } | null;
  if (!j || j.success === false) return null;
  const map = typeof j.jogos?.map_name === "string" ? j.jogos.map_name : null;
  return {
    gcMatchId,
    demoAvailable: j.demoAvailable === true,
    mapName: map && /^[A-Za-z0-9_ ]{1,40}$/.test(map) ? map : null,
    playedAt: parseGcDate(j.data),
  };
}

/** `/lobby/demoDownload/{id}` → the demo URL, only if it is on the observed demo host. */
export function parseGcDemoDownload(text: string): string | null {
  const j = json(text) as { success?: unknown; demo?: unknown } | null;
  if (!j || j.success !== true || typeof j.demo !== "string") return null;
  return GC_DEMO_URL_RE.test(j.demo) ? j.demo : null;
}

function isLoginRedirect(finalUrl: string): boolean {
  return /\/(login|auth|entrar)(\/|\?|$)/i.test(new URL(finalUrl, GC_ORIGIN).pathname);
}

export type GcScanError = "GC_LOGIN_REQUIRED" | "GC_PAGE_UNREADABLE";

export interface GcScan {
  gcPlayerId: string;
  steamId64: string | null;
  matches: GcMatchFacts[];
}

export const GC_MAX_MATCHES_PER_SCAN = 20;

function months(now: Date): string[] {
  const cur = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const prev = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  return [cur, `${prev.getUTCFullYear()}-${String(prev.getUTCMonth() + 1).padStart(2, "0")}`];
}

/** Reads the logged-in player's recent matches (current + previous month: demos live 7 days). */
export async function scanGamersClub(
  companion: Companion,
  now: Date = new Date(),
): Promise<GcScan | { error: GcScanError }> {
  const meRes = await companion.fetchText(gcUrls.me());
  if (meRes.status === 401 || meRes.status === 403 || isLoginRedirect(meRes.finalUrl)) {
    return { error: "GC_LOGIN_REQUIRED" };
  }
  const me = parseGcMe(meRes.text);
  if (!me) return { error: "GC_LOGIN_REQUIRED" };

  const ids: string[] = [];
  const add = (list: string[]) => {
    for (const id of list) if (!ids.includes(id)) ids.push(id);
  };
  const box = await companion.fetchText(gcUrls.boxInit(me.gcPlayerId));
  add(parseBoxInitMatchIds(box.text));
  for (const month of months(now)) {
    for (let page = 1; page <= 3; page += 1) {
      const res = await companion.fetchText(gcUrls.lobbyResults(month, page));
      const parsed = parseLobbyResultsMatchIds(res.text);
      add(parsed.ids);
      if (page >= parsed.pagesTotal) break;
    }
  }

  const matches: GcMatchFacts[] = [];
  for (const id of ids.slice(0, GC_MAX_MATCHES_PER_SCAN)) {
    const res = await companion.fetchText(gcUrls.match(id));
    const facts = parseGcMatch(id, res.text);
    if (facts) matches.push(facts);
  }
  return { ...me, matches };
}

/* ------------------------------------------------------------------ acquisition */

export type GcAcquireEvent =
  | { kind: "scan_done"; found: number }
  | { kind: "download"; gcMatchId: string; received: number; total: number }
  | { kind: "prepare"; gcMatchId: string; fraction: number }
  | { kind: "upload"; gcMatchId: string; percent: number }
  | { kind: "submitted"; gcMatchId: string; jobId: string; duplicate: boolean }
  | { kind: "failed"; gcMatchId: string; code: string };

type ServerResult<T> = ({ ok: true } & T) | { ok: false; reason: string };

export interface GcAcquireDeps {
  companion: Companion;
  report(input: {
    gcPlayerId: string;
    gcSteamId64: string | null;
    matches: Array<{
      gcMatchId: string;
      demoAvailable: boolean;
      mapName: string | null;
      playedAt: string | null;
    }>;
  }): Promise<ServerResult<{ acquire: string[] }>>;
  bunzip: PrepareOptions["bunzip"];
  submit(
    file: File,
    onProgress: (percent: number) => void,
  ): Promise<{ jobId: string | null; duplicate: boolean }>;
  link(input: { gcMatchId: string; jobId: string }): Promise<ServerResult<object>>;
  fail(input: { gcMatchId: string; code: string }): Promise<unknown>;
  onEvent?: (event: GcAcquireEvent) => void;
  maxDownloads?: number;
  now?: Date;
  /** Match Importer 1.3.0: only the matches the player selected (still filtered by the server). */
  only?: readonly string[];
  /** Stops before the next download / upload (a committed upload is never undone). */
  signal?: AbortSignal;
}

export interface GcCandidate {
  gcMatchId: string;
  mapName: string | null;
  playedAt: string | null;
}

/** Scan + server report, no download: the player's importable Gamers Club demos right now. */
export async function discoverGamersClubDemos(
  deps: Pick<GcAcquireDeps, "companion" | "report" | "now">,
): Promise<{ ok: false; code: string } | { ok: true; found: number; candidates: GcCandidate[] }> {
  let scan: Awaited<ReturnType<typeof scanGamersClub>>;
  try {
    scan = await scanGamersClub(deps.companion, deps.now);
  } catch (error) {
    return { ok: false, code: codeOf(error) };
  }
  if ("error" in scan) return { ok: false, code: scan.error };
  const report = await deps.report({
    gcPlayerId: scan.gcPlayerId,
    gcSteamId64: scan.steamId64,
    matches: scan.matches,
  });
  if (!report.ok) return { ok: false, code: report.reason };
  const allowed = new Set(report.acquire);
  return {
    ok: true,
    found: scan.matches.length,
    candidates: scan.matches
      .filter((m) => m.demoAvailable && allowed.has(m.gcMatchId))
      .map((m) => ({ gcMatchId: m.gcMatchId, mapName: m.mapName, playedAt: m.playedAt })),
  };
}

export type GcAcquireSummary =
  | { ok: false; code: string }
  | { ok: true; found: number; attempted: number; submitted: number; failed: number };

function codeOf(error: unknown): string {
  if (error instanceof CompanionError || error instanceof DemoFileError) {
    return error.code.replace(/[^A-Z0-9_]/g, "_").slice(0, 64) || "IMPORT_ERROR";
  }
  const c = (error as { code?: unknown })?.code;
  return typeof c === "string" && /^[A-Z0-9_]{2,64}$/.test(c) ? c : "IMPORT_ERROR";
}

export async function acquireGamersClubDemos(deps: GcAcquireDeps): Promise<GcAcquireSummary> {
  let scan: Awaited<ReturnType<typeof scanGamersClub>>;
  try {
    scan = await scanGamersClub(deps.companion, deps.now);
  } catch (error) {
    return { ok: false, code: codeOf(error) };
  }
  if ("error" in scan) return { ok: false, code: scan.error };
  deps.onEvent?.({ kind: "scan_done", found: scan.matches.length });

  const report = await deps.report({
    gcPlayerId: scan.gcPlayerId,
    gcSteamId64: scan.steamId64,
    matches: scan.matches,
  });
  if (!report.ok) return { ok: false, code: report.reason };

  const picked = deps.only ? new Set(deps.only) : null;
  const queue = report.acquire
    .filter(
      (id) =>
        scan.matches.some((m) => m.gcMatchId === id && m.demoAvailable) &&
        (!picked || picked.has(id)),
    )
    .slice(0, deps.maxDownloads ?? 3);
  let submitted = 0;
  let failed = 0;
  for (const gcMatchId of queue) {
    if (deps.signal?.aborted) break;
    try {
      const dl = await deps.companion.fetchText(gcUrls.demoDownload(gcMatchId));
      const url = parseGcDemoDownload(dl.text);
      if (!url)
        throw Object.assign(new Error("GC_DEMO_UNAVAILABLE"), { code: "GC_DEMO_UNAVAILABLE" });
      const bytes = await deps.companion.fetchFile(url, ({ received, total }) =>
        deps.onEvent?.({ kind: "download", gcMatchId, received, total }),
      );
      const { chunks } = await prepareDemoBytes(bytes, {
        bunzip: deps.bunzip,
        onProgress: (fraction) => deps.onEvent?.({ kind: "prepare", gcMatchId, fraction }),
      });
      const file = new File(chunks as BlobPart[], `gamersclub_${gcMatchId}.dem`, {
        type: "application/octet-stream",
      });
      const result = await deps.submit(file, (percent) =>
        deps.onEvent?.({ kind: "upload", gcMatchId, percent }),
      );
      if (!result.jobId) throw Object.assign(new Error("NO_JOB"), { code: "NO_JOB" });
      const linked = await deps.link({ gcMatchId, jobId: result.jobId });
      if (!linked.ok) throw Object.assign(new Error(linked.reason), { code: linked.reason });
      submitted += 1;
      deps.onEvent?.({
        kind: "submitted",
        gcMatchId,
        jobId: result.jobId,
        duplicate: result.duplicate,
      });
    } catch (error) {
      failed += 1;
      const code = codeOf(error);
      deps.onEvent?.({ kind: "failed", gcMatchId, code });
      await deps.fail({ gcMatchId, code }).catch(() => undefined);
    }
  }
  return { ok: true, found: scan.matches.length, attempted: queue.length, submitted, failed };
}
