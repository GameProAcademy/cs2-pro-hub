/**
 * FACEIT MATCH INTELLIGENCE — pipeline side of "send the demo of this match" (server-only).
 *
 * Called by the demo job right after the Match Identity Resolver and before canonical
 * persistence. It looks for the player's request for THIS demo (by SHA-256), validates the claim
 * with `evaluateExplicitAssociation`, and — only on ATTACH — tells the pipeline to persist the
 * demo observation into the requested canonical match. Every outcome is recorded on the request.
 *
 * Failure policy: a problem here never fails or alters the demo job beyond "no explicit attach":
 * the demo is then stored exactly as any manual upload would be.
 */
import { evaluateExplicitAssociation, type AssociationResult } from "./association";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export interface ExplicitRequestOutcome {
  requestId: string;
  targetMatchId: string;
  /** Set when the pipeline must attach the demo to the target. */
  attachMatchId: string | null;
  result: AssociationResult;
}

interface BundleLike {
  match: {
    map: string | null;
    startedAt?: string | null;
    playedAt?: string | null;
    scoreTeamA: number | null;
    scoreTeamB: number | null;
  };
  participants: ReadonlyArray<{ participantKey: string | null }>;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export async function evaluateDemoMatchRequest(args: {
  db: Db;
  userId: string;
  demoSha256: string | null;
  jobId: string;
  bundle: BundleLike;
  verifiedSteamId64: string | null;
  /** What the automatic resolver already decided (null = no automatic attach). */
  resolverAttachMatchId: string | null;
}): Promise<ExplicitRequestOutcome | null> {
  const sha = (args.demoSha256 ?? "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) return null;
  const { data: request } = await args.db
    .from("match_demo_requests")
    .select("id, match_id, status")
    .eq("user_id", args.userId)
    .eq("demo_sha256", sha)
    .in("status", ["requested", "submitted"])
    .maybeSingle();
  if (!request) return null;
  const targetMatchId = request.match_id as string;

  const [{ data: target }, { data: faceitSource }] = await Promise.all([
    args.db
      .from("matches")
      .select("id, map, started_at, played_at, score_team_a, score_team_b")
      .eq("id", targetMatchId)
      .maybeSingle(),
    args.db
      .from("match_sources")
      .select("metadata")
      .eq("match_id", targetMatchId)
      .eq("source", "faceit")
      .limit(1)
      .maybeSingle(),
  ]);

  const demoIds = args.bundle.participants
    .map((p) => p.participantKey)
    .filter((k): k is string => typeof k === "string" && /^7656119[0-9]{10}$/.test(k));
  const meta = (faceitSource?.metadata ?? {}) as Record<string, unknown>;
  const rosterIds = Array.isArray(meta["roster_game_ids"])
    ? (meta["roster_game_ids"] as unknown[]).filter(
        (v): v is string => typeof v === "string" && /^7656119[0-9]{10}$/.test(v),
      )
    : [];

  let result: AssociationResult;
  if (!target || !faceitSource) {
    result = {
      decision: "UNVERIFIABLE",
      signals: [!target ? "target_missing" : "target_not_faceit"],
      sharedRoster: null,
      timeDeltaMs: null,
    };
  } else if (args.resolverAttachMatchId && args.resolverAttachMatchId !== targetMatchId) {
    // A positive automatic decision (same demo file / proven roster) points elsewhere: never
    // override it with the player's claim.
    result = {
      decision: "UNVERIFIABLE",
      signals: ["resolver_attached_elsewhere"],
      sharedRoster: null,
      timeDeltaMs: null,
    };
  } else {
    result = evaluateExplicitAssociation({
      target: {
        map: (target.map as string | null) ?? null,
        // FACEIT's start is the identity reference; played_at may be the end for FACEIT.
        startedAt: (target.started_at as string | null) ?? null,
        scoreTeamA: num(target.score_team_a),
        scoreTeamB: num(target.score_team_b),
        steamIds: rosterIds,
      },
      demo: {
        map: args.bundle.match.map,
        startedAt: args.bundle.match.startedAt ?? args.bundle.match.playedAt ?? null,
        scoreTeamA: args.bundle.match.scoreTeamA,
        scoreTeamB: args.bundle.match.scoreTeamB,
        steamIds: demoIds,
      },
      verifiedSteamId64: args.verifiedSteamId64,
    });
  }

  return {
    requestId: request.id as string,
    targetMatchId,
    attachMatchId: result.decision === "ATTACH" ? targetMatchId : null,
    result,
  };
}

/** Records what happened to the request once canonical persistence has run (or failed). */
export async function recordDemoMatchRequestOutcome(args: {
  db: Db;
  outcome: ExplicitRequestOutcome;
  jobId: string;
  persistedMatchId: string | null;
}): Promise<void> {
  const attached =
    args.persistedMatchId !== null && args.persistedMatchId === args.outcome.targetMatchId;
  const now = new Date().toISOString();
  await args.db
    .from("match_demo_requests")
    .update({
      status: attached ? "attached" : "rejected",
      decision: attached
        ? "ATTACH"
        : args.outcome.result.decision === "ATTACH"
          ? "UNVERIFIABLE"
          : args.outcome.result.decision,
      decision_signals: args.outcome.result.signals.slice(0, 20),
      decided_match_id: args.persistedMatchId,
      job_id: args.jobId,
      decided_at: now,
      updated_at: now,
    })
    .eq("id", args.outcome.requestId);
}
