/**
 * CS2 PRO TIMES — hook after a demo projection (T9; T10 extends it with G3 distribution).
 *
 * Called by `processJob` AFTER the uploader's projection is persisted and the DNA refreshed.
 * Best effort and isolated: it never throws into the pipeline, never changes the uploader's
 * projection, and only READS canonical tables (detection writes the team read model).
 * The parser, the worker and the queues are not involved.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;

import type { CanonicalMatch } from "@/lib/pipeline/types";

export interface TeamProjectionInput {
  jobId: string;
  uploadId: string | null;
  /** G3 (T10): the parsed match and the uploader's participant, for the team distribution. */
  match?: CanonicalMatch;
  uploaderParticipantKey?: string;
  excludedByAdmission?: readonly string[];
  uploaderUserId: string;
  matchId: string;
}

/**
 * Records the upload as a team demo when the uploader may upload for an active team and keeps
 * `upload_as_team` on; returns that team. Otherwise the uploader's active team (if any) is still
 * used for detection (a read model), but the demo is not a team demo.
 */
export async function teamForJob(
  db: Db,
  input: TeamProjectionInput,
): Promise<{ teamId: string; teamDemo: boolean } | null> {
  if (input.uploadId) {
    const { data: marked } = await db.rpc("team_register_upload", {
      _upload_id: input.uploadId,
      _user_id: input.uploaderUserId,
    });
    if (typeof marked === "string" && marked) return { teamId: marked, teamDemo: true };
  }
  const { data: member } = await db
    .from("team_members")
    .select("team_id, team:teams(status)")
    .eq("user_id", input.uploaderUserId)
    .is("left_at", null)
    .maybeSingle();
  const status = (member?.team as { status?: string } | null)?.status;
  return member?.team_id && status === "active"
    ? { teamId: member.team_id as string, teamDemo: false }
    : null;
}

export async function afterTeamProjection(db: Db, input: TeamProjectionInput): Promise<void> {
  try {
    const target = await teamForJob(db, input);
    if (!target) return;
    // G3: team demo + flag on → distribute to teammates BEFORE detection (detection only reads)
    if (target.teamDemo && input.uploadId && input.match && input.uploaderParticipantKey) {
      const { teamFanoutEnabled, distributeTeamDemo } =
        await import("@/lib/team/teamFanout.server");
      if (teamFanoutEnabled()) {
        try {
          await distributeTeamDemo(db, {
            teamId: target.teamId,
            uploadId: input.uploadId,
            jobId: input.jobId,
            matchId: input.matchId,
            uploaderUserId: input.uploaderUserId,
            uploaderParticipantKey: input.uploaderParticipantKey,
            match: input.match,
            excludedByAdmission: input.excludedByAdmission ?? [],
          });
        } catch (error) {
          console.warn("[team] fanout deferred", {
            jobId: input.jobId,
            code: error instanceof Error ? error.name : "unknown",
          });
        }
      }
    }
    const { error } = await db.rpc("team_detect_match", {
      _team_id: target.teamId,
      _match_id: input.matchId,
    });
    if (error) console.warn("[team] detect deferred", { jobId: input.jobId, code: error.code });
  } catch (error) {
    console.warn("[team] post-projection deferred", {
      jobId: input.jobId,
      code: error instanceof Error ? error.name : "unknown",
    });
  }
}
