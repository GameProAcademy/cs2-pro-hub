/**
 * CS2 PRO TIMES — T10 / G3 (plan §21): distribute ONE team demo to the profile of each teammate
 * who played it. Runs after the uploader's projection, on the match already parsed in memory
 * (the parser runs once). Uses the SAME official functions (`computeMetrics`, `extractFeatures`,
 * `projectionMetricsPayload`) and `persist_team_member_projection`, which re-validates every
 * rule in the database and never writes `matches` (ownership stays with the uploader).
 *
 * Behind the server flag TEAM_FANOUT_ENABLED=1 (Lovable Cloud app secret; absent = off). Each member runs in an isolated
 * try: one failure never affects the others, the uploader or the job.
 */
import { ANALYSIS_VERSION, SCHEMA_VERSION } from "@/config/pipeline";
import { extractFeatures } from "@/lib/pipeline/features";
import { computeMetrics } from "@/lib/pipeline/metrics";
import { projectionMetricsPayload } from "@/lib/pipeline/projectionPayload";
import { selectPlayerSemanticData } from "@/lib/pipeline/semanticData";
import type { CanonicalMatch } from "@/lib/pipeline/types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

export function teamFanoutEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env["TEAM_FANOUT_ENABLED"] === "1";
}

export interface FanoutMember {
  userId: string;
  steamId: string | null;
}
export interface FanoutCandidate {
  userId: string;
  participantKey: string;
}

/**
 * Pure: the teammates (not the uploader) whose linked SteamID appears among the match players.
 * Side, consent, opt-out and ownership are decided again by the database.
 */
export function fanoutCandidates(
  match: Pick<CanonicalMatch, "players">,
  members: FanoutMember[],
  uploaderUserId: string,
): FanoutCandidate[] {
  const out: FanoutCandidate[] = [];
  for (const m of members) {
    if (m.userId === uploaderUserId || !m.steamId) continue;
    const p = match.players.find((x) => x.steamId === m.steamId);
    if (!p) continue;
    out.push({ userId: m.userId, participantKey: p.participantKey ?? (p.steamId as string) });
  }
  return out;
}

const toJson = (v: unknown) => JSON.parse(JSON.stringify(v)) as unknown;

function withoutExcluded<T extends Record<string, unknown>>(
  row: T,
  excluded: ReadonlySet<string>,
): T {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, excluded.has(k) ? null : v]),
  ) as T;
}

export interface FanoutInput {
  teamId: string;
  uploadId: string;
  jobId: string;
  matchId: string;
  uploaderUserId: string;
  uploaderParticipantKey: string;
  match: CanonicalMatch;
  excludedByAdmission: readonly string[];
}

export interface FanoutOutcome {
  userId: string;
  result: string;
}

export async function distributeTeamDemo(db: Db, input: FanoutInput): Promise<FanoutOutcome[]> {
  const { data: rows } = await db
    .from("team_members")
    .select("id, user_id, player_id")
    .eq("team_id", input.teamId)
    .is("left_at", null);
  const memberRows = (rows ?? []) as Array<{
    id: string;
    user_id: string;
    player_id: string | null;
  }>;
  // only SteamIDs verified by Steam OpenID (player_profiles.steam_id is user-editable)
  const playerIds = memberRows.map((r) => r.player_id).filter(Boolean) as string[];
  const { data: ids } = playerIds.length
    ? await db
        .from("player_identities")
        .select("player_id, external_id")
        .in("player_id", playerIds)
        .eq("platform", "STEAM")
        .eq("is_verified", true)
        .eq("verification_method", "openid")
        .eq("identity_status", "verified")
    : { data: [] };
  const steamOf = new Map(
    ((ids ?? []) as Array<{ player_id: string; external_id: string | null }>).map((r) => [
      r.player_id,
      r.external_id,
    ]),
  );
  const members: FanoutMember[] = memberRows.map((r) => ({
    userId: r.user_id,
    steamId: (r.player_id ? steamOf.get(r.player_id) : null) ?? null,
  }));
  const excluded = new Set(input.excludedByAdmission.filter((n) => !n.startsWith("matches.")));
  const outcomes: FanoutOutcome[] = [];
  const candidates = fanoutCandidates(input.match, members, input.uploaderUserId);
  // Traceability: every other active member gets a registry line with WHY he was not a candidate.
  // No SteamID is stored or logged: only the reason code.
  const candidateIds = new Set(candidates.map((c) => c.userId));
  for (const m of memberRows) {
    if (m.user_id === input.uploaderUserId || candidateIds.has(m.user_id)) continue;
    const reason = steamOf.get(m.player_id ?? "") ? "NOT_IN_MATCH" : "NO_VERIFIED_STEAM";
    outcomes.push({ userId: m.user_id, result: "skipped" });
    try {
      await db.rpc("team_record_distribution", {
        _upload_id: input.uploadId,
        _member_id: m.id,
        _team_id: input.teamId,
        _match_id: input.matchId,
        _job_id: input.jobId,
        _state: "skipped",
        _reason: reason,
      });
    } catch {
      // registry is best effort
    }
  }
  for (const c of candidates) {
    try {
      const metrics = computeMetrics(input.match, c.participantKey);
      const features = extractFeatures(input.match, metrics);
      const semantic = selectPlayerSemanticData(input.match, c.participantKey);
      const { data, error } = await db.rpc("persist_team_member_projection", {
        _match_id: input.matchId,
        _upload_id: input.uploadId,
        _job_id: input.jobId,
        _member_user_id: c.userId,
        _participant_key: c.participantKey,
        _uploader_participant_key: input.uploaderParticipantKey,
        _metrics: toJson(withoutExcluded(projectionMetricsPayload(metrics), excluded)),
        _features: toJson({
          participant_key: c.participantKey,
          sample_rounds: features.sampleRounds,
          sample_opening_duels: features.sampleOpeningDuels,
          sample_clutches: features.sampleClutches,
          extraction_confidence: input.match.quality.extractionConfidence,
          partial_parse: input.match.quality.partialParse,
          semantic_data: {
            availability: semantic.availability,
            counts: {
              aim: semantic.aim.length,
              position: semantic.position.length,
              economy: semantic.economy.length,
              utility: semantic.utility.length,
            },
          },
          features: features.dimensions,
          schema_version: SCHEMA_VERSION,
          analysis_version: ANALYSIS_VERSION,
        }),
      });
      if (error) throw new Error(error.code ?? "RPC_ERROR");
      const result = String(data ?? "");
      outcomes.push({ userId: c.userId, result: result.split(":")[0] ?? "" });
      const playerId =
        result.startsWith("projected:") || result.startsWith("already_present:")
          ? result.split(":")[1]
          : null;
      if (playerId) {
        try {
          const { refreshPlayerDnaSnapshot } = await import("@/lib/playerDnaSnapshot.server");
          await refreshPlayerDnaSnapshot(db, playerId);
        } catch {
          // best effort, like the uploader's refresh: the next DNA read regenerates it
        }
      }
    } catch (error) {
      outcomes.push({ userId: c.userId, result: "failed" });
      try {
        const { data: mem } = await db
          .from("team_members")
          .select("id")
          .eq("team_id", input.teamId)
          .eq("user_id", c.userId)
          .is("left_at", null)
          .maybeSingle();
        if (mem?.id)
          await db.rpc("team_record_distribution", {
            _upload_id: input.uploadId,
            _member_id: mem.id,
            _team_id: input.teamId,
            _match_id: input.matchId,
            _job_id: input.jobId,
            _state: "failed",
            _reason:
              error instanceof Error && /^[A-Z_]{3,48}$/.test(error.message)
                ? error.message
                : "UNEXPECTED",
          });
      } catch {
        // registry is best effort too
      }
    }
  }
  // one line per team demo for the operator: counts only (no user ids, no SteamIDs)
  const counts: Record<string, number> = {};
  for (const o of outcomes) counts[o.result] = (counts[o.result] ?? 0) + 1;
  console.info("[team] fanout", { jobId: input.jobId, members: memberRows.length - 1, ...counts });
  return outcomes;
}
