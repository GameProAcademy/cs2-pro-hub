/**
 * STEAM AUTO-IMPORT — browser-side acquisition (Phase 5).
 *
 *   scan the player's own Steam match pages (companion extension, player's own Steam session)
 *   → report availability to CS2 INSIGHTS (server checks the SteamID against the OpenID-verified one)
 *   → for each match the server allows: download replay → bzip2 decompress (CRC-verified)
 *     → validate the CS2 demo header → submit through the EXISTING upload flow (`submitDemo`:
 *     hash → createDemoUpload → private bucket → enqueueDemoJob)
 *   → link the resulting demo job to the discovered match.
 *
 * Every dependency is injected so the orchestration is testable without a browser or network.
 */
import { CompanionError, type Companion } from "./companion";
import {
  GCPD_TABS,
  gcpdUrl,
  isGcpdAjaxBody,
  isSteamLoginUrl,
  parseGcpdHtml,
  steamIdFromProfileUrl,
  steamIdFromProfileXml,
  type GcpdMatch,
  type GcpdTab,
} from "./gcpd";
import { prepareDemoBytes } from "@/lib/importer/demoFile";

export const MAX_GCPD_PAGES_PER_TAB = 6;
export const MAX_DOWNLOADS_PER_RUN = 3;
const REPLAY_WINDOW_MS = 31 * 24 * 60 * 60 * 1000;

export type ScanErrorCode = "STEAM_LOGIN_REQUIRED" | "STEAM_PAGE_UNREADABLE" | "STEAM_ID_UNKNOWN";

export interface ScanResult {
  steamId64: string;
  matches: GcpdMatch[];
  /** Every tab was read up to the end of Valve's replay window. */
  complete: boolean;
}

export async function scanGcpd(
  companion: Companion,
): Promise<ScanResult | { error: ScanErrorCode }> {
  let steamId64: string | null = null;
  const byId = new Map<string, GcpdMatch>();
  let complete = true;

  for (const tab of GCPD_TABS) {
    let token: string | null = null;
    let tabComplete = false;
    for (let page = 0; page < MAX_GCPD_PAGES_PER_TAB; page += 1) {
      const res = await companion.fetchText(gcpdUrl(tab as GcpdTab, token));
      if (isSteamLoginUrl(res.finalUrl)) return { error: "STEAM_LOGIN_REQUIRED" };
      steamId64 = steamId64 ?? steamIdFromProfileUrl(res.finalUrl);
      let body: unknown;
      try {
        body = JSON.parse(res.text);
      } catch {
        return { error: "STEAM_PAGE_UNREADABLE" };
      }
      if (!isGcpdAjaxBody(body)) return { error: "STEAM_PAGE_UNREADABLE" };
      const parsed = parseGcpdHtml(body.html, tab as GcpdTab);
      for (const m of parsed.matches) if (!byId.has(m.valveMatchId)) byId.set(m.valveMatchId, m);
      const nextText = (body.continue_text ?? "").trim();
      const pastWindow =
        /^\d{4}-\d{2}-\d{2}$/.test(nextText) &&
        Date.parse(nextText) < Date.now() - REPLAY_WINDOW_MS;
      token =
        typeof body.continue_token === "string" && body.continue_token ? body.continue_token : null;
      if (parsed.withoutReplay > 0 || !token || pastWindow) {
        tabComplete = true;
        break;
      }
    }
    complete = complete && tabComplete;
  }

  if (!steamId64) {
    const xml = await companion.fetchText("https://steamcommunity.com/my/?xml=1");
    if (isSteamLoginUrl(xml.finalUrl)) return { error: "STEAM_LOGIN_REQUIRED" };
    steamId64 = steamIdFromProfileXml(xml.text);
  }
  if (!steamId64) return { error: "STEAM_ID_UNKNOWN" };
  return { steamId64, matches: [...byId.values()], complete };
}

export type AcquireEvent =
  | { kind: "scan_started" }
  | { kind: "scan_done"; found: number; complete: boolean }
  | { kind: "download"; valveMatchId: string; received: number; total: number }
  | { kind: "decompress"; valveMatchId: string; fraction: number }
  | { kind: "upload"; valveMatchId: string; percent: number }
  | { kind: "submitted"; valveMatchId: string; jobId: string }
  | { kind: "failed"; valveMatchId: string; code: string };

type ServerResult<T> = ({ ok: true } & T) | { ok: false; reason: string };

export interface AcquireDeps {
  companion: Companion;
  report(input: {
    steamId64: string;
    matches: Array<{
      valveMatchId: string;
      demoAvailable: boolean;
      mapName: string | null;
      matchStartedAt: string | null;
      tab: GcpdTab;
    }>;
    scanComplete: boolean;
  }): Promise<ServerResult<{ acquire: string[] }>>;
  decompress(
    bytes: Uint8Array,
    onProgress: (fraction: number) => void,
    maxOutputBytes?: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array[]>;
  submit(file: File, onProgress: (percent: number) => void): Promise<{ jobId: string | null }>;
  link(input: { valveMatchId: string; jobId: string }): Promise<ServerResult<object>>;
  fail(input: { valveMatchId: string; code: string }): Promise<unknown>;
  onEvent?: (event: AcquireEvent) => void;
  maxDownloads?: number;
  /**
   * Match Importer 1.3.0: the matches the player selected in the extension. Only these are
   * downloaded, and still only when the server listed them in `acquire` (identity checks unchanged).
   */
  only?: readonly string[];
  /** Stops before the next download / upload (an upload already committed is never undone). */
  signal?: AbortSignal;
}

/** One match the player may pick (server-approved, demo available on Valve's side). */
export interface SteamCandidate {
  valveMatchId: string;
  mapName: string | null;
  matchStartedAt: string | null;
}

export type DiscoverSummary =
  { ok: false; code: string } | { ok: true; found: number; candidates: SteamCandidate[] };

/**
 * Scan + server report, no download: what the player can import now. The server decides which
 * matches belong to the verified Steam account and are not imported yet (`acquire`).
 */
export async function discoverSteamDemos(
  deps: Pick<AcquireDeps, "companion" | "report">,
): Promise<DiscoverSummary> {
  let scan: Awaited<ReturnType<typeof scanGcpd>>;
  try {
    scan = await scanGcpd(deps.companion);
  } catch (error) {
    return { ok: false, code: errorCode(error) };
  }
  if ("error" in scan) return { ok: false, code: scan.error };
  const report = await deps.report({
    steamId64: scan.steamId64,
    matches: scan.matches.map((m) => ({
      valveMatchId: m.valveMatchId,
      demoAvailable: Boolean(m.replayUrl),
      mapName: m.mapName,
      matchStartedAt: m.matchStartedAt,
      tab: m.tab,
    })),
    scanComplete: scan.complete,
  });
  if (!report.ok) return { ok: false, code: report.reason };
  const allowed = new Set(report.acquire);
  return {
    ok: true,
    found: scan.matches.length,
    candidates: scan.matches
      .filter((m) => m.replayUrl && allowed.has(m.valveMatchId))
      .map((m) => ({
        valveMatchId: m.valveMatchId,
        mapName: m.mapName,
        matchStartedAt: m.matchStartedAt,
      })),
  };
}

export type AcquireSummary =
  | { ok: false; code: ScanErrorCode | string }
  | {
      ok: true;
      found: number;
      attempted: number;
      submitted: number;
      failed: number;
      complete: boolean;
    };

function errorCode(error: unknown): string {
  if (error instanceof CompanionError)
    return error.code.replace(/[^A-Z0-9_]/g, "_").slice(0, 64) || "COMPANION_ERROR";
  const name = (error as { code?: unknown })?.code;
  if (typeof name === "string" && /^[A-Z0-9_]{2,64}$/.test(name)) return name;
  return "ACQUISITION_ERROR";
}

export async function acquireSteamDemos(deps: AcquireDeps): Promise<AcquireSummary> {
  deps.onEvent?.({ kind: "scan_started" });
  let scan: Awaited<ReturnType<typeof scanGcpd>>;
  try {
    scan = await scanGcpd(deps.companion);
  } catch (error) {
    return { ok: false, code: errorCode(error) };
  }
  if ("error" in scan) return { ok: false, code: scan.error };
  deps.onEvent?.({ kind: "scan_done", found: scan.matches.length, complete: scan.complete });

  const report = await deps.report({
    steamId64: scan.steamId64,
    matches: scan.matches.map((m) => ({
      valveMatchId: m.valveMatchId,
      demoAvailable: Boolean(m.replayUrl),
      mapName: m.mapName,
      matchStartedAt: m.matchStartedAt,
      tab: m.tab,
    })),
    scanComplete: scan.complete,
  });
  if (!report.ok) return { ok: false, code: report.reason };

  const urls = new Map(scan.matches.map((m) => [m.valveMatchId, m.replayUrl] as const));
  const picked = deps.only ? new Set(deps.only) : null;
  const queue = report.acquire
    .filter((id) => urls.get(id) && (!picked || picked.has(id)))
    .slice(0, deps.maxDownloads ?? MAX_DOWNLOADS_PER_RUN);
  let submitted = 0;
  let failed = 0;

  for (const valveMatchId of queue) {
    if (deps.signal?.aborted) break;
    const url = urls.get(valveMatchId)!;
    try {
      const compressed = await deps.companion.fetchReplay(url, ({ received, total }) =>
        deps.onEvent?.({ kind: "download", valveMatchId, received, total }),
      );
      // Universal Demo Normalizer: signature detection, bomb/ratio caps, header + truncation checks.
      const { chunks } = await prepareDemoBytes(compressed, {
        bunzip: (bytes, onProgress, cap, signal) => deps.decompress(bytes, onProgress, cap, signal),
        ...(deps.signal ? { signal: deps.signal } : {}),
        onProgress: (fraction) => deps.onEvent?.({ kind: "decompress", valveMatchId, fraction }),
      });
      const file = new File(chunks as BlobPart[], `steam_${valveMatchId}.dem`, {
        type: "application/octet-stream",
      });
      const result = await deps.submit(file, (percent) =>
        deps.onEvent?.({ kind: "upload", valveMatchId, percent }),
      );
      if (!result.jobId) throw Object.assign(new Error("NO_JOB"), { code: "NO_JOB" });
      const linked = await deps.link({ valveMatchId, jobId: result.jobId });
      if (!linked.ok) throw Object.assign(new Error(linked.reason), { code: linked.reason });
      submitted += 1;
      deps.onEvent?.({ kind: "submitted", valveMatchId, jobId: result.jobId });
    } catch (error) {
      failed += 1;
      const code = errorCode(error);
      deps.onEvent?.({ kind: "failed", valveMatchId, code });
      await deps.fail({ valveMatchId, code }).catch(() => undefined);
    }
  }
  return {
    ok: true,
    found: scan.matches.length,
    attempted: queue.length,
    submitted,
    failed,
    complete: scan.complete,
  };
}
