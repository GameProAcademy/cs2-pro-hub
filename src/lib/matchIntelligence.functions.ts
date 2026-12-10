/**
 * FACEIT MATCH INTELLIGENCE — server functions for the Match Room.
 *
 *  - getMatchIntelligence: sources of the match, demo coverage (should we invite a demo?), the
 *    state of a demo sent for it, and — when FACEIT and a validated demo are both present — the
 *    field-level consolidation with provenance (FACEIT value, demo value, winner, reason).
 *  - requestMatchDemo: records "this demo (SHA-256) is the demo of this FACEIT match" BEFORE the
 *    upload starts, so the pipeline validates the claim when it processes the demo.
 *  - linkMatchDemoJob: attaches the job returned by the EXISTING upload flow to the request.
 *
 * Ownership is always checked with the caller's own client (RLS) before the service role touches
 * server-only rows. Nothing here uploads, parses or writes match data.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import {
  FIELD_CATALOG,
  consolidateMatch,
  evaluateDemoCoverage,
  type ConsolidatedField,
  type CoverageResult,
  type FieldValue,
} from "@/lib/matchIntelligence/consolidation";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export type DemoRequestState =
  "requested" | "queued" | "processing" | "attached" | "rejected" | "duplicate" | "failed";

export interface MatchIntelligenceView {
  state: "OK" | "NOT_FOUND";
  sources: Array<{ source: string; fetchedAt: string | null }>;
  hasFaceit: boolean;
  hasDemo: boolean;
  coverage: CoverageResult | null;
  request: null | {
    state: DemoRequestState;
    decision: string | null;
    createdAt: string;
    decidedMatchId: string | null;
  };
  /** Only when FACEIT and a validated demo are both part of this match. */
  consolidation: ConsolidatedField[] | null;
}

const NOT_FOUND: MatchIntelligenceView = {
  state: "NOT_FOUND",
  sources: [],
  hasFaceit: false,
  hasDemo: false,
  coverage: null,
  request: null,
  consolidation: null,
};

const METRIC_COLUMNS = FIELD_CATALOG.filter((f) => f.demo && !f.key.startsWith("round_")).map(
  (f) => f.key,
);

async function serviceDb(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** The caller's own match (RLS through their client) + their player ids. */
async function ownMatch(
  context: { supabase: unknown; userId: string },
  matchId: string,
): Promise<null | { match: Record<string, unknown>; playerIds: string[] }> {
  const db = context.supabase as Db;
  const { data: players } = await db
    .from("player_profiles")
    .select("id")
    .eq("user_id", context.userId);
  const playerIds: string[] = (players ?? []).map((p: { id: string }) => p.id);
  if (!playerIds.length) return null;
  const { data: match } = await db
    .from("matches")
    .select("id, map, data_source, finished, source_complete, player_id")
    .eq("id", matchId)
    .in("player_id", playerIds)
    .maybeSingle();
  return match ? { match, playerIds } : null;
}

const matchIdSchema = z.object({ matchId: z.string().uuid() });

export const getMatchIntelligence = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => matchIdSchema.parse(input))
  .handler(async ({ context, data }): Promise<MatchIntelligenceView> => {
    const own = await ownMatch(context, data.matchId);
    if (!own) return NOT_FOUND;
    const admin = await serviceDb();
    const [{ data: sourceRows }, { data: metricRow }, { data: requestRow, error: requestError }] =
      await Promise.all([
        admin
          .from("match_sources")
          .select("source, fetched_at, metadata")
          .eq("match_id", data.matchId),
        admin
          .from("match_metrics")
          .select(METRIC_COLUMNS.join(", "))
          .eq("match_id", data.matchId)
          .in("player_id", own.playerIds)
          .maybeSingle(),
        admin
          .from("match_demo_requests")
          .select("status, decision, created_at, decided_match_id, job_id")
          .eq("user_id", context.userId)
          .eq("match_id", data.matchId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
    const sources = (sourceRows ?? []) as Array<{
      source: string;
      fetched_at: string | null;
      metadata: unknown;
    }>;
    const faceitRow = sources.find((s) => s.source === "faceit") ?? null;
    const hasFaceit = Boolean(faceitRow);
    const hasDemo = sources.some((s) => s.source === "demo");

    // Round/event coverage is measured, never assumed.
    let roundCount: number | null = null;
    let eventCount: number | null = null;
    if (hasDemo) {
      const [rounds, events] = await Promise.all([
        admin
          .from("match_rounds")
          .select("id", { count: "exact", head: true })
          .eq("match_id", data.matchId),
        admin
          .from("round_events")
          .select("id", { count: "exact", head: true })
          .eq("match_id", data.matchId),
      ]);
      roundCount = rounds.count ?? null;
      eventCount = events.count ?? null;
    }

    const current: Record<string, FieldValue> = {
      ...((metricRow ?? {}) as Record<string, FieldValue>),
      round_timeline: roundCount && roundCount > 0 ? roundCount : null,
      round_events: eventCount && eventCount > 0 ? eventCount : null,
    };

    // Request state: stored decision, or the live state of its pipeline job.
    let request: MatchIntelligenceView["request"] = null;
    if (requestRow) {
      let state: DemoRequestState = requestRow.status as DemoRequestState;
      if (requestRow.status === "submitted" && requestRow.job_id) {
        const { data: job } = await admin
          .from("demo_jobs")
          .select("status")
          .eq("id", requestRow.job_id)
          .maybeSingle();
        const js = (job?.status as string | undefined) ?? "queued";
        state =
          js === "failed" || js === "cancelled" || js === "blocked_raw_audit"
            ? "failed"
            : js === "processed" || js === "completed"
              ? "processing" // decision is being recorded
              : js === "queued" || js === "pending"
                ? "queued"
                : "processing";
      } else if (requestRow.status === "submitted") {
        state = "queued";
      }
      request = {
        state,
        decision: (requestRow.decision as string | null) ?? null,
        createdAt: requestRow.created_at as string,
        decidedMatchId: (requestRow.decided_match_id as string | null) ?? null,
      };
    }

    const evaluated = hasFaceit
      ? evaluateDemoCoverage({
          measured: current,
          hasDemoSource: hasDemo,
          request: requestRow
            ? {
                status:
                  request?.state === "failed"
                    ? "failed"
                    : (requestRow.status as
                        | "requested"
                        | "submitted"
                        | "attached"
                        | "rejected"
                        | "duplicate"
                        | "failed"),
              }
            : null,
          mapKnown: typeof own.match["map"] === "string" && own.match["map"] !== "",
          finished: own.match["finished"] === true || own.match["source_complete"] === true,
        })
      : null;
    // Without the request store the pipeline could not honour the target: never invite then.
    const coverage = evaluated && requestError ? { ...evaluated, invite: false } : evaluated;

    let consolidation: ConsolidatedField[] | null = null;
    if (hasFaceit && hasDemo) {
      const meta = (faceitRow?.metadata ?? {}) as Record<string, unknown>;
      const snapshots = (meta["player_metrics"] ?? {}) as Record<
        string,
        Record<string, FieldValue>
      >;
      const faceitValues =
        own.playerIds.map((id) => snapshots[id]).find((v) => v && typeof v === "object") ?? {};
      consolidation = consolidateMatch(
        {
          values: {
            ...faceitValues,
            competition: (meta["competition"] as string | null) ?? null,
            region: (meta["region"] as string | null) ?? null,
            faceit_match_id: (meta["external_match_id"] as string | null) ?? null,
          },
        },
        { values: current },
        // The demo is part of THIS canonical match only through a positive identity decision
        // (resolver EXACT or a validated explicit request).
        { validated: true },
      );
    }

    return {
      state: "OK",
      sources: sources.map((s) => ({ source: s.source, fetchedAt: s.fetched_at })),
      hasFaceit,
      hasDemo,
      coverage,
      request,
      consolidation,
    };
  });

const requestSchema = z.object({
  matchId: z.string().uuid(),
  demoSha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
});

export type RequestMatchDemoResult =
  | { ok: true }
  | { ok: false; reason: "NOT_FOUND" | "NOT_FACEIT" | "NO_MAP" | "DEMO_ALREADY_USED" | "FAILED" };

export const requestMatchDemo = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => requestSchema.parse(input))
  .handler(async ({ context, data }): Promise<RequestMatchDemoResult> => {
    const own = await ownMatch(context, data.matchId);
    if (!own) return { ok: false, reason: "NOT_FOUND" };
    if (!own.match["map"]) return { ok: false, reason: "NO_MAP" };
    const admin = await serviceDb();
    const { data: faceit } = await admin
      .from("match_sources")
      .select("id")
      .eq("match_id", data.matchId)
      .eq("source", "faceit")
      .limit(1)
      .maybeSingle();
    if (!faceit) return { ok: false, reason: "NOT_FACEIT" };
    const sha = data.demoSha256.toLowerCase();
    const { data: existing } = await admin
      .from("match_demo_requests")
      .select("id, match_id, status")
      .eq("user_id", context.userId)
      .eq("demo_sha256", sha)
      .maybeSingle();
    const now = new Date().toISOString();
    if (existing) {
      if (existing.match_id !== data.matchId && existing.status === "attached")
        return { ok: false, reason: "DEMO_ALREADY_USED" };
      const { error } = await admin
        .from("match_demo_requests")
        .update({
          match_id: data.matchId,
          status: "requested",
          decision: null,
          decision_signals: [],
          decided_match_id: null,
          decided_at: null,
          job_id: null,
          updated_at: now,
        })
        .eq("id", existing.id);
      return error ? { ok: false, reason: "FAILED" } : { ok: true };
    }
    const { error } = await admin.from("match_demo_requests").insert({
      user_id: context.userId,
      match_id: data.matchId,
      demo_sha256: sha,
      status: "requested",
    });
    return error ? { ok: false, reason: "FAILED" } : { ok: true };
  });

const linkSchema = z.object({
  demoSha256: z.string().regex(/^[0-9a-fA-F]{64}$/),
  jobId: z.string().uuid().nullable(),
  duplicate: z.boolean(),
});

export const linkMatchDemoJob = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => linkSchema.parse(input))
  .handler(async ({ context, data }): Promise<{ ok: boolean }> => {
    const admin = await serviceDb();
    const sha = data.demoSha256.toLowerCase();
    if (data.jobId) {
      const { data: job } = await admin
        .from("demo_jobs")
        .select("id, user_id")
        .eq("id", data.jobId)
        .maybeSingle();
      if (!job || job.user_id !== context.userId) return { ok: false };
    }
    const now = new Date().toISOString();
    const { error } = await admin
      .from("match_demo_requests")
      .update(
        data.duplicate
          ? { status: "duplicate", decision: "DUPLICATE_DEMO", decided_at: now, updated_at: now }
          : { status: "submitted", job_id: data.jobId, updated_at: now },
      )
      .eq("user_id", context.userId)
      .eq("demo_sha256", sha)
      .eq("status", "requested");
    return { ok: !error };
  });
