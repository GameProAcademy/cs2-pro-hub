/**
 * MATCH IMPORTER 1.3.0 — direct import (app side).
 *
 * The extension popup asks an OPEN, AUTHENTICATED CS2 INSIGHTS tab to import what the player selected.
 * The request travels extension background → `chrome.tabs.sendMessage` → content script → this
 * page (same-window postMessage, same origin). It carries only a request id, the platform and the
 * selected keys (Valve match id, Gamers Club match id or FACEIT offer id): no credential, cookie,
 * token or URL. This page is the authority: it runs under the player's CS2 INSIGHTS session, re-scans,
 * lets the server decide what belongs to the player (identity checks unchanged) and uses the
 * existing upload pipeline (`submitDemo` → SHA-256 → createDemoUpload → storage → enqueueDemoJob).
 * Progress events go back the same way. A request id is a correlation id, never authentication.
 */
import { classifyDemoJob } from "@/lib/pipeline/errorGuidance";
import type { DemoJobView } from "@/lib/pipeline.functions";
import {
  acquireSteamDemos,
  discoverSteamDemos,
  type AcquireDeps,
} from "@/lib/steam/autoimport/acquire";
import type { Companion, FaceitOffer } from "@/lib/steam/autoimport/companion";

import { acquireGamersClubDemos, discoverGamersClubDemos, type GcAcquireDeps } from "./gamersclub";
import { importFaceitOffer } from "./faceit";
import type { PrepareOptions } from "./demoFile";

export const DIRECT_PLATFORMS = ["steam", "gamersclub", "faceit"] as const;
export type DirectPlatform = (typeof DIRECT_PLATFORMS)[number];
/** At most this many demos per request (the existing importers' per-run limit). */
export const DIRECT_MAX_ITEMS = 3;
/** How long the page follows processing after the upload (the popup can be reopened). */
export const DIRECT_FOLLOW_MS = 20 * 60_000;

export type DirectStage =
  | "connecting"
  | "checking"
  | "acquiring"
  | "preparing"
  | "uploading"
  | "sending"
  | "processing"
  | "needs_action"
  | "completed"
  | "duplicate"
  | "failed"
  | "cancelled";

export const TERMINAL_STAGES: readonly DirectStage[] = [
  "completed",
  "duplicate",
  "failed",
  "cancelled",
  "needs_action",
];

export interface DirectEvent {
  requestId: string;
  /** Item the event is about; null for the request as a whole. */
  key: string | null;
  stage: DirectStage;
  percent: number | null;
  jobId?: string;
  /** Path inside CS2 INSIGHTS to open the result (match room or the identification step). */
  path?: string;
  code?: string;
}

export interface DirectImportRequest {
  requestId: string;
  platform: DirectPlatform;
  keys: string[];
  /** True when the request waited for a sign-in: the page asks the player to confirm first. */
  resumed: boolean;
}

export interface DirectListItem {
  key: string;
  label: string;
  /** ISO date or epoch ms, when the platform gives one. */
  at: string | number | null;
  size: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

const isPlatform = (v: unknown): v is DirectPlatform =>
  typeof v === "string" && (DIRECT_PLATFORMS as readonly string[]).includes(v);

/** Validates a request coming from the extension; anything malformed is ignored (null). */
export function parseDirectRequest(raw: unknown): DirectImportRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r["requestId"] !== "string" || !UUID.test(r["requestId"])) return null;
  if (!isPlatform(r["platform"])) return null;
  const keys = r["keys"];
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > DIRECT_MAX_ITEMS) return null;
  if (!keys.every((k) => typeof k === "string" && KEY.test(k))) return null;
  if (new Set(keys).size !== keys.length) return null;
  return {
    requestId: r["requestId"],
    platform: r["platform"],
    keys: keys as string[],
    resumed: r["resumed"] === true,
  };
}

export function parseListRequest(
  raw: unknown,
): { listId: string; platform: DirectPlatform } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r["listId"] !== "string" || !UUID.test(r["listId"])) return null;
  if (!isPlatform(r["platform"])) return null;
  return { listId: r["listId"], platform: r["platform"] };
}

export interface DirectDeps {
  companion: Companion;
  steam: Pick<AcquireDeps, "report" | "link" | "fail" | "decompress">;
  gc: Pick<GcAcquireDeps, "report" | "link" | "fail">;
  bunzip: PrepareOptions["bunzip"];
  submit(
    file: File,
    onProgress: (percent: number) => void,
    signal: AbortSignal,
  ): Promise<{ jobId: string | null; duplicate: boolean }>;
  pollJob(jobId: string): Promise<DemoJobView | null>;
  sleep?(ms: number): Promise<void>;
  now?(): number;
}

export async function runDirectList(
  platform: DirectPlatform,
  deps: DirectDeps,
): Promise<{ ok: true; items: DirectListItem[] } | { ok: false; code: string }> {
  if (platform === "faceit") {
    if (!deps.companion.faceitOffers) return { ok: false, code: "EXTENSION_OUTDATED" };
    const offers = await deps.companion.faceitOffers();
    return {
      ok: true,
      items: offers.map((o) => ({ key: o.offerId, label: o.fileName, at: o.at, size: o.size })),
    };
  }
  if (platform === "steam") {
    const r = await discoverSteamDemos({ companion: deps.companion, report: deps.steam.report });
    if (!r.ok) return r;
    return {
      ok: true,
      items: r.candidates.map((c) => ({
        key: c.valveMatchId,
        label: c.mapName ?? "",
        at: c.matchStartedAt,
        size: null,
      })),
    };
  }
  const r = await discoverGamersClubDemos({ companion: deps.companion, report: deps.gc.report });
  if (!r.ok) return r;
  return {
    ok: true,
    items: r.candidates.map((c) => ({
      key: c.gcMatchId,
      label: c.mapName ?? "",
      at: c.playedAt,
      size: null,
    })),
  };
}

const pct = (received: number, total: number) =>
  total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null;

/** Where a finished job sends the player, from the real job state only. */
export function jobOutcome(job: DemoJobView): {
  stage: DirectStage;
  path?: string;
  code?: string;
} | null {
  if (job.status === "processed" && job.matchId)
    return { stage: "completed", path: `/matches/${job.matchId}` };
  if (classifyDemoJob(job).category === "identity_pending")
    return { stage: "needs_action", path: `/upload?identify=${job.jobId}` };
  if (job.status === "failed" || job.status === "blocked_raw_audit")
    return { stage: "failed", code: job.errorCode ?? "PROCESSING_FAILED" };
  if (job.status === "cancelled" || job.status === "cancel_requested")
    return { stage: "cancelled" };
  return null;
}

/**
 * Runs one request with the existing importers. Emits real stages only: "uploading" percentages
 * come from the upload itself, "completed" only when the job is processed with a match.
 */
export async function runDirectImport(
  req: DirectImportRequest,
  deps: DirectDeps,
  emit: (e: DirectEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const last = new Map<string, string>();
  const ev = (key: string | null, stage: DirectStage, extra: Partial<DirectEvent> = {}) => {
    // Progress arrives per received chunk: only a new stage or a new whole percent is sent on.
    const sig = `${stage}:${extra.percent ?? ""}`;
    if (extra.percent !== undefined && last.get(key ?? "") === sig) return;
    last.set(key ?? "", sig);
    emit({ requestId: req.requestId, key, stage, percent: null, ...extra });
  };
  const jobs = new Map<string, string>(); // key → jobId
  const duplicates = new Set<string>(); // keys
  const duplicateJobs = new Set<string>(); // jobIds the pipeline said were already uploaded
  const submit = async (file: File, onProgress: (p: number) => void) => {
    const r = await deps.submit(file, onProgress, signal);
    if (r.duplicate && r.jobId) duplicateJobs.add(r.jobId);
    return r;
  };

  ev(null, "checking");
  if (req.platform === "faceit") {
    if (!deps.companion.faceitOffers) {
      ev(null, "failed", { code: "EXTENSION_OUTDATED" });
      return;
    }
    const offers = await deps.companion.faceitOffers();
    for (const key of req.keys) {
      if (signal.aborted) break;
      const offer: FaceitOffer | undefined = offers.find((o) => o.offerId === key);
      if (!offer) {
        ev(key, "failed", { code: "FACEIT_OFFER_EXPIRED" });
        continue;
      }
      const r = await importFaceitOffer(offer, {
        companion: deps.companion,
        bunzip: deps.bunzip,
        submit,
        onEvent: (e) =>
          e.kind === "download"
            ? ev(key, "acquiring", { percent: pct(e.received, e.total) })
            : e.kind === "prepare"
              ? ev(key, "preparing", { percent: Math.round(e.fraction * 100) })
              : ev(key, "uploading", { percent: e.percent }),
      });
      if (r.ok) {
        jobs.set(key, r.jobId);
        if (r.duplicate) duplicates.add(key);
        ev(key, "sending", { jobId: r.jobId });
      } else ev(key, signal.aborted ? "cancelled" : "failed", { code: r.code });
    }
  } else if (req.platform === "steam") {
    const summary = await acquireSteamDemos({
      companion: deps.companion,
      ...deps.steam,
      submit,
      only: req.keys,
      maxDownloads: DIRECT_MAX_ITEMS,
      signal,
      onEvent: (e) => {
        if (e.kind === "download")
          ev(e.valveMatchId, "acquiring", { percent: pct(e.received, e.total) });
        else if (e.kind === "decompress")
          ev(e.valveMatchId, "preparing", { percent: Math.round(e.fraction * 100) });
        else if (e.kind === "upload") ev(e.valveMatchId, "uploading", { percent: e.percent });
        else if (e.kind === "submitted") {
          jobs.set(e.valveMatchId, e.jobId);
          ev(e.valveMatchId, "sending", { jobId: e.jobId });
        } else if (e.kind === "failed")
          ev(e.valveMatchId, signal.aborted ? "cancelled" : "failed", { code: e.code });
      },
    });
    if (!summary.ok) {
      ev(null, "failed", { code: summary.code });
      return;
    }
  } else {
    const summary = await acquireGamersClubDemos({
      companion: deps.companion,
      ...deps.gc,
      bunzip: deps.bunzip,
      submit,
      only: req.keys,
      maxDownloads: DIRECT_MAX_ITEMS,
      signal,
      onEvent: (e) => {
        if (e.kind === "download")
          ev(e.gcMatchId, "acquiring", { percent: pct(e.received, e.total) });
        else if (e.kind === "prepare")
          ev(e.gcMatchId, "preparing", { percent: Math.round(e.fraction * 100) });
        else if (e.kind === "upload") ev(e.gcMatchId, "uploading", { percent: e.percent });
        else if (e.kind === "submitted") {
          jobs.set(e.gcMatchId, e.jobId);
          if (e.duplicate) duplicates.add(e.gcMatchId);
          ev(e.gcMatchId, "sending", { jobId: e.jobId });
        } else if (e.kind === "failed")
          ev(e.gcMatchId, signal.aborted ? "cancelled" : "failed", { code: e.code });
      },
    });
    if (!summary.ok) {
      ev(null, "failed", { code: summary.code });
      return;
    }
  }

  // Keys the importer never reached: not offered by the server any more, or cancelled before.
  for (const key of req.keys)
    if (!jobs.has(key) && req.platform !== "faceit")
      ev(key, signal.aborted ? "cancelled" : "failed", {
        code: signal.aborted ? "CANCELLED" : "NOT_AVAILABLE",
      });

  // Follow processing with the real job state (the upload itself can no longer be undone).
  const open = new Map(jobs);
  const until = now() + DIRECT_FOLLOW_MS;
  for (const [key, jobId] of open) ev(key, "processing", { jobId });
  while (open.size && now() < until) {
    for (const [key, jobId] of [...open]) {
      const job = await deps.pollJob(jobId).catch(() => null);
      const out = job ? jobOutcome(job) : null;
      if (!out) continue;
      open.delete(key);
      const dup = duplicates.has(key) || duplicateJobs.has(jobId);
      const stage = out.stage === "completed" && dup ? "duplicate" : out.stage;
      ev(key, stage, {
        jobId,
        ...(out.path ? { path: out.path } : {}),
        ...(out.code ? { code: out.code } : {}),
      });
    }
    if (open.size) await sleep(5_000);
  }
}
