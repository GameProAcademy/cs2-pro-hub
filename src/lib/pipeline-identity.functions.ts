/**
 * FASE 2.7.2A — "WHO ARE YOU IN THIS DEMO?" (client-facing server functions).
 *
 * A canonical match is analysed and stored regardless of the user's identity.
 * These functions let the OWNER of an upload declare, explicitly, which demo
 * player is them, so metrics/features/projection can be produced over the SAME
 * canonical match. Nothing here writes `player_profiles.steam_id`, invents a
 * Steam ID, or infers a player from a similar nickname.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireUploadAccess } from "@/lib/security/requireActiveAccount";
import {
  classifyIdentityRpcError,
  confidenceScore,
  resolvePlayerAttachment,
  storedAttachmentMethod,
  suggestParticipantForPlayer,
  type AttachmentOutcome,
  type DemoParticipant,
  type PlayerDeclaration,
} from "@/lib/pipeline/attachment";
import { readVerifiedSteamId64 } from "@/lib/identity/verifiedSteam";
import { identityActionFor } from "@/lib/pipeline/identityRecovery";
import { teamGroupsFromRounds, type TeamGroup } from "@/lib/pipeline/identityTeams";

export interface DemoParticipantView {
  participantKey: string;
  nickname: string | null;
  team: string | null;
  /** Team column in "Quem é você nesta demo?": side played in the first round (0 = CT, 1 = T). */
  group?: TeamGroup;
}

export interface DemoIdentityView {
  jobId: string;
  matchId: string | null;
  attachmentState: string;
  attachmentReason: string | null;
  attachmentMethod: string | null;
  attachmentConfidence: string | null;
  attachmentSource: string | null;
  attachmentParticipantKey: string | null;
  declaredNickname: string | null;
  declaredParticipantKey: string | null;
  observedNickname: string | null;
  latestDecisionStatus: string | null;
  confirmationStatus: string;
  latestDecisionEventKey: string | null;
  participants: DemoParticipantView[];
  /**
   * "Is this you?": the one demo player carrying the user's PROVEN SteamID64, or else the one
   * whose nickname is in the user's history. Only a prompt: nothing is attached until the
   * user confirms.
   */
  suggestion: (DemoParticipantView & { basis: "steam_id" | "nickname_history" }) | null;
}

const jobSchema = z.object({ jobId: z.string().uuid() });

// Identity is declared by picking a demo player the parser detected; free-text
// nicknames are no longer accepted (a typed nickname is not evidence).
const declareSchema = z
  .object({
    jobId: z.string().uuid(),
    participantKey: z.string().min(1).max(64),
  })
  .strict();

const decisionSchema = z.object({
  jobId: z.string().uuid(),
  action: z.enum(["confirm", "reject"]),
});

/** Loads the job (RLS-scoped to its owner) plus the demo players detected. */
export const getDemoIdentity = createServerFn({ method: "GET" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => jobSchema.parse(input))
  .handler(async ({ data, context }): Promise<DemoIdentityView | null> => {
    const { supabase } = context;
    const { data: job } = await supabase
      .from("demo_jobs")
      .select(
        "id, match_id, attachment_state, attachment_reason, attachment_method, attachment_source, attachment_confidence_label, attachment_confirmation_status, attachment_participant_key, declared_nickname, declared_participant_key, observed_nickname",
      )
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) return null;

    const participants = job.match_id ? await readParticipants(supabase, job.match_id) : [];
    const groups = job.match_id ? await readTeamGroups(supabase, job.match_id) : new Map();
    const groupOf = (key: string): TeamGroup => groups.get(key) ?? null;
    // #368b: the browser never receives a participant key (a SteamID): only an opaque reference,
    // stable within this match (key order), translated back on the server by declareDemoPlayer.
    const refOf = participantRefs(participants);
    const ref = (key: string | null) => (key ? (refOf.get(key) ?? null) : null);
    const own = await readOwnIdentityEvidence(supabase, context.userId);
    const suggested = suggestParticipantForPlayer(participants, own);
    const suggestion = suggested?.participant ?? null;
    const { data: latestDecision } = await supabase
      .from("demo_identity_decisions")
      .select("status, event_key")
      .eq("job_id", job.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    return {
      jobId: job.id,
      matchId: job.match_id,
      attachmentState: job.attachment_state,
      attachmentReason: job.attachment_reason,
      attachmentMethod: job.attachment_method,
      attachmentConfidence: job.attachment_confidence_label,
      attachmentSource: job.attachment_source,
      attachmentParticipantKey: ref(job.attachment_participant_key),
      declaredNickname: job.declared_nickname,
      declaredParticipantKey: ref(job.declared_participant_key),
      observedNickname: job.observed_nickname,
      latestDecisionStatus: latestDecision?.status ?? null,
      confirmationStatus: job.attachment_confirmation_status,
      // #368c: the stored key is `manual:<participant key>` (a SteamID); the browser gets the ref.
      latestDecisionEventKey: opaqueEventKey(latestDecision?.event_key ?? null, ref),
      participants: participants.map((participant) => ({
        participantKey: ref(participant.participantKey) ?? "",
        nickname: participant.nickname,
        team: participant.team,
        group: groupOf(participant.participantKey),
      })),
      suggestion: suggestion
        ? {
            participantKey: ref(suggestion.participantKey) ?? "",
            nickname: suggestion.nickname,
            team: suggestion.team,
            group: groupOf(suggestion.participantKey),
            basis: suggested!.basis,
          }
        : null,
    };
  });

export interface DeclareResult {
  state: AttachmentOutcome["state"];
  method: AttachmentOutcome["method"];
  confidence: AttachmentOutcome["confidence"];
  reason: AttachmentOutcome["reason"];
  /** Candidates to disambiguate when the declared nickname is not unique. */
  candidates: DemoParticipantView[];
  /** True when the demo is being reprocessed to produce the player projection. */
  reprocessing: boolean;
}

/**
 * Records the user's explicit declaration for one of THEIR OWN demos.
 *
 * On an unambiguous result the job is re-queued: the canonical match is
 * idempotent (same fingerprint -> same canonical match), so reprocessing adds
 * metrics/features/projection without duplicating canonical rows.
 */
export const declareDemoPlayer = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => declareSchema.parse(input))
  .handler(async ({ data, context }): Promise<DeclareResult> => {
    const { supabase, userId } = context;

    // Ownership check runs as the USER (RLS), never as the admin client.
    const { data: job } = await supabase
      .from("demo_jobs")
      .select(
        "id, match_id, status, player_id, error_code, retry_count, storage_deleted_at, superseded_by_job_id, parser_revision",
      )
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) throw new Error("JOB_NOT_FOUND");
    if (!job.match_id) throw new Error("MATCH_NOT_ANALYSED");
    // D24: a job analysed by an older parser can never be re-run in place (its immutable
    // RAW evidence pins that parser); requeueing it would turn it into a permanent failure.
    // Refuse BEFORE any state change; the panel offers "reprocess with the current parser".
    {
      const { expectedParserIdentity } = await import("@/lib/pipeline/parser/adapter");
      const { parserUpgradeRequired } = await import("@/lib/pipeline/parserUpgrade");
      if (parserUpgradeRequired(job.parser_revision, expectedParserIdentity().revision)) {
        throw new Error("PARSER_UPGRADE_REPROCESS_REQUIRED");
      }
    }
    // A FAILED job may be re-run from the identity panel only when the same rule that
    // shows "select player and try again" allows it (never a permanent refusal, never an
    // expired demo file, never past the dispatch bound).
    if (
      job.status === "failed" &&
      identityActionFor({
        status: job.status,
        errorCode: job.error_code,
        matchId: job.match_id,
        retryCount: job.retry_count,
        demoAvailable: !job.storage_deleted_at,
        supersededByJobId: job.superseded_by_job_id,
      }) !== "select_and_retry"
    ) {
      throw new Error("JOB_NOT_RECOVERABLE");
    }

    const participants = await readParticipants(supabase, job.match_id);
    const { data: latestDecision } = await supabase
      .from("demo_identity_decisions")
      .select("event_key")
      .eq("job_id", job.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data: profile } = await supabase
      .from("player_profiles")
      .select("id, steam_id")
      .eq("user_id", userId)
      .maybeSingle();

    // #368b: the browser sends the opaque reference it was given; it maps back to the key here.
    const declaredKey = resolveParticipantRef(participants, data.participantKey);
    if (!declaredKey) throw new Error("PARTICIPANT_NOT_FOUND");
    const declaration: PlayerDeclaration = {
      kind: "participant",
      participantKey: declaredKey,
    };

    const outcome = resolvePlayerAttachment({
      participants,
      hasProfile: Boolean(profile),
      profileSteamId: profile
        ? ((await readVerifiedSteamId64(supabase, profile.id)) ?? profile.steam_id ?? null)
        : null,
      declaration,
    });

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const attach = outcome.state === "attached";
    const { data: requeued, error: requeueError } = await supabaseAdmin.rpc(
      "requeue_demo_job_after_attachment",
      {
        _job_id: job.id,
        _user_id: userId,
        _attachment: {
          event_key: `manual:${outcome.participantKey ?? "unresolved"}`,
          declared_participant_key: declaredKey,
          declared_nickname: null,
          state: outcome.state,
          // Stored vocabulary of demo_jobs.attachment_method (D11).
          method: storedAttachmentMethod(outcome.method, declaration.kind),
          source: outcome.source,
          confidence_score: confidenceScore(outcome.confidence),
          confidence: outcome.confidence,
          participant_key: outcome.participantKey,
          observed_nickname: outcome.observedNickname,
          reason: outcome.reason,
          expected_latest_event_key: latestDecision?.event_key ?? null,
        },
      },
    );
    if (requeueError) {
      // Safe diagnostics only: the database message can contain the whole row.
      const failure = classifyIdentityRpcError(requeueError);
      console.error("pipeline.declareDemoPlayer failed", {
        jobId: job.id,
        code: failure.code,
        sqlstate: requeueError.code ?? null,
        constraint: failure.constraint,
      });
      throw new Error(failure.code);
    }
    // false: the job is not the caller's or is being processed right now.
    if (!requeued) throw new Error("JOB_NOT_EDITABLE");

    return {
      state: outcome.state,
      method: outcome.method,
      confidence: outcome.confidence,
      reason: outcome.reason,
      candidates: [],
      reprocessing: attach,
    };
  });

/** Records confirmation or rejection of a strong automatic Steam match. */
export const decideAutomaticDemoPlayer = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => decisionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: job } = await supabase
      .from("demo_jobs")
      .select(
        "id, attachment_state, attachment_method, attachment_source, attachment_confidence, attachment_confidence_label, attachment_participant_key, observed_nickname",
      )
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) throw new Error("JOB_NOT_FOUND");
    if (
      job.attachment_state !== "attached" ||
      job.attachment_method !== "steam_id_confirmed" ||
      (job.attachment_source !== "steam" && job.attachment_source !== "system") ||
      !job.attachment_participant_key
    ) {
      throw new Error("AUTOMATIC_MATCH_NOT_AVAILABLE");
    }
    const { data: latestDecision } = await supabase
      .from("demo_identity_decisions")
      .select("event_key")
      .eq("job_id", job.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: recorded, error } = await supabaseAdmin.rpc("decide_demo_automatic_identity", {
      _job_id: job.id,
      _user_id: userId,
      _action: data.action,
      _expected_latest_event_key: latestDecision?.event_key ?? null,
    } as never);
    if (error || recorded !== true) throw new Error("IDENTITY_DECISION_FAILED");
    return { action: data.action, recorded: true as const };
  });

/** Minimal read surface, kept loose so the generated types stay shallow. */
interface ParticipantReader {
  from: (table: "match_participants") => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => PromiseLike<{ data: Array<Record<string, string | null>> | null }>;
    };
  };
}

interface NicknameHistoryReader {
  from: (table: "player_profiles" | "player_nickname_history") => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => PromiseLike<{ data: Array<Record<string, string | null>> | null }> & {
        order: (
          column: string,
          options: { ascending: boolean },
        ) => {
          limit: (
            count: number,
          ) => PromiseLike<{ data: Array<Record<string, string | null>> | null }>;
        };
      };
    };
  };
}

/**
 * The caller's OWN confirmed nicknames. Filtered by the caller's player explicitly:
 * the RLS policy also lets staff read every player's history, which must never
 * become a suggestion for a staff member's own demo.
 */
async function readOwnIdentityEvidence(
  supabase: unknown,
  userId: string,
): Promise<{ verifiedSteamId: string | null; historyNicknames: string[] }> {
  const reader = supabase as NicknameHistoryReader;
  const { data: profiles } = await reader
    .from("player_profiles")
    .select("id")
    .eq("user_id", userId);
  const playerId = profiles?.[0]?.["id"];
  if (!playerId) return { verifiedSteamId: null, historyNicknames: [] };
  const { data } = await reader
    .from("player_nickname_history")
    .select("nickname")
    .eq("player_id", playerId)
    .order("last_seen_at", { ascending: false })
    .limit(50);
  return {
    verifiedSteamId: await readVerifiedSteamId64(supabase, playerId),
    historyNicknames: (data ?? []).flatMap((row) => (row["nickname"] ? [row["nickname"]] : [])),
  };
}

/** #368b: `p1`…`pN` in participant-key order: stable for a match, meaningless outside it. */
export function participantRefs(
  participants: readonly { participantKey: string }[],
): Map<string, string> {
  const keys = [...new Set(participants.map((p) => p.participantKey).filter(Boolean))].sort();
  return new Map(keys.map((key, i) => [key, `p${i + 1}`]));
}

/** The participant key behind a reference of this match; null when it is not one of them. */
export function resolveParticipantRef(
  participants: readonly { participantKey: string }[],
  ref: string,
): string | null {
  for (const [key, value] of participantRefs(participants)) if (value === ref) return key;
  return null;
}

/** `kind:<participant key>` → `kind:<ref>`; a key outside the match becomes `kind:unknown`. */
export function opaqueEventKey(
  eventKey: string | null,
  ref: (key: string | null) => string | null,
): string | null {
  if (!eventKey) return null;
  const i = eventKey.lastIndexOf(":");
  if (i < 0) return eventKey;
  const tail = eventKey.slice(i + 1);
  if (tail === "unresolved") return eventKey;
  return `${eventKey.slice(0, i)}:${ref(tail) ?? "unknown"}`;
}

interface RoundSideReader {
  from: (table: "round_players") => {
    select: (columns: string) => {
      eq: (
        column: string,
        value: string,
      ) => {
        order: (
          column: string,
          options: { ascending: boolean },
        ) => {
          limit: (
            count: number,
          ) => PromiseLike<{ data: Array<Record<string, string | number | null>> | null }>;
        };
      };
    };
  };
}

/**
 * Team column of each demo player (side in the first round he appears in), read under the
 * owner's RLS (same policy as match_participants). A failure only drops the columns: the dialog
 * falls back to the single list.
 */
async function readTeamGroups(supabase: unknown, matchId: string): Promise<Map<string, 0 | 1>> {
  try {
    const { data } = await (supabase as RoundSideReader)
      .from("round_players")
      .select("participant_key, round_number, side")
      .eq("match_id", matchId)
      .order("round_number", { ascending: true })
      // The first rounds are enough to place every player (10 rows per round).
      .limit(60);
    return teamGroupsFromRounds(
      (data ?? []).map((row) => ({
        participantKey: typeof row["participant_key"] === "string" ? row["participant_key"] : null,
        roundNumber: typeof row["round_number"] === "number" ? row["round_number"] : null,
        side: typeof row["side"] === "string" ? row["side"] : null,
      })),
    );
  } catch {
    return new Map();
  }
}

/** Demo players of a canonical match, read under the owner's RLS. */
async function readParticipants(supabase: unknown, matchId: string): Promise<DemoParticipant[]> {
  const { data } = await (supabase as ParticipantReader)
    .from("match_participants")
    .select("participant_key, steam_id64, nickname_snapshot, team")
    .eq("match_id", matchId);
  return (data ?? []).map((row) => ({
    participantKey: row["participant_key"] ?? "",
    steamId: row["steam_id64"] ?? null,
    nickname: row["nickname_snapshot"] ?? null,
    team: row["team"] ?? null,
  }));
}
