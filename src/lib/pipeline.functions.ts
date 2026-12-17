/**
 * Client-facing pipeline server functions.
 *
 * The browser NEVER parses a demo and never touches the service role. It only:
 *  1. requests an upload slot (`createDemoUpload`);
 *  2. uploads the .dem straight into the private bucket with its own session;
 *  3. enqueues the job (`enqueueDemoJob`);
 *  4. polls the job status (`getDemoJobStatus` / `listMyDemoJobs`).
 *
 * The actual parse runs server-side through the parser adapter.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { DEMO_BUCKET, MAX_DEMO_SIZE_BYTES, MIN_DEMO_SIZE_BYTES } from "@/config/pipeline";
import { requireUploadAccess } from "@/lib/security/requireActiveAccount";
import { parserUpgradeRequired } from "@/lib/pipeline/parserUpgrade";

/** The parser revision this server pins (env override or the deployed default). */
async function pinnedParserRevision(): Promise<string | null> {
  const { expectedParserIdentity } = await import("@/lib/pipeline/parser/adapter");
  return expectedParserIdentity().revision;
}

export interface DemoJobView {
  jobId: string;
  uploadId: string;
  fileName: string;
  status:
    | "pending"
    | "processing"
    | "processed"
    | "failed"
    | "cancel_requested"
    | "cancelled"
    | "blocked_raw_audit";
  stage: string;
  errorCode: string | null;
  retryCount: number;
  maxRetries: number;
  matchId: string | null;
  /** False once the stored demo file was deleted (retention): a re-run cannot read it. */
  demoAvailable: boolean;
  /**
   * D24: false when the job was analysed by a parser other than the one this server pins;
   * such a job is reprocessed as a new attempt, never re-run in place.
   */
  parserCurrent: boolean;
  extractionConfidence: number | null;
  partialParse: boolean;
  roundsValid: number | null;
  /** PM6 C: cs2.match-integrity.v1 status code of this attempt (null before the contract). */
  matchIntegrityStatus?: string | null | undefined;
  /** PM6 C: how the match ended when it was eligible (NORMAL | SURRENDER). */
  matchEndedBy?: string | null | undefined;
  /** FASE 2.7.2A: whether the canonical match got this player's projection. */
  attachmentState: "attached" | "unattached" | "conflict";
  attachmentReason: string | null;
  attachmentMethod?: string | null;
  attachmentSource?: string | null;
  attachmentConfidence?: string | null;
  attachmentConfirmationStatus?: string;
  attachmentParticipantKey?: string | null;
  observedNickname?: string | null;
  map: string | null;
  result: string | null;
  scorePlayer: number | null;
  scoreOpponent: number | null;
  queuedAt: string;
  finishedAt: string | null;
  /** W3 cards: when the upload was registered (`uploads.created_at`, UTC); null if unknown. */
  uploadedAt?: string | null;
  /** W3 cards: when the job was created, right after the bytes arrived (`demo_jobs.created_at`). */
  jobCreatedAt?: string | null;
  attemptNumber: number;
  supersedesJobId: string | null;
  supersededByJobId: string | null;
  replacementReason: ReplacementReason;
}

export type ReplacementReason =
  | "stale"
  | "failed"
  | "cancelled"
  | "legacy_unvalidated"
  | "raw_audit_blocked"
  | "parser_upgrade"
  | null;

/**
 * Security Program Phase 6: the file name is display-only (the storage path is always
 * `{user_id}/{upload_id}.dem`), but it is still cleaned: no directory part, no control or
 * bidirectional-override characters, at most 120 characters, and it must end in `.dem`.
 */
export function safeDemoFileName(raw: string): string | null {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const clean = base
    // eslint-disable-next-line no-control-regex -- stripping control characters is the point
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
  if (!clean.toLowerCase().endsWith(".dem") || clean.length < 5) return null;
  if (clean.length <= 120) return clean;
  return `${clean.slice(0, 116)}.dem`;
}

/** Maps the database quota errors (Phase 6, G1) to stable codes; null for anything else. */
export function uploadQuotaError(
  error: unknown,
): { code: "UPLOAD_RATE_LIMITED" | "UPLOAD_CONCURRENCY_LIMIT"; retryAfter: number } | null {
  const e = (error ?? {}) as { message?: unknown; hint?: unknown };
  const msg = typeof e.message === "string" ? e.message : "";
  const code =
    msg === "UPLOAD_RATE_LIMITED"
      ? "UPLOAD_RATE_LIMITED"
      : msg === "UPLOAD_CONCURRENCY_LIMIT"
        ? "UPLOAD_CONCURRENCY_LIMIT"
        : null;
  if (!code) return null;
  const m = typeof e.hint === "string" ? /retry_after=(\d+)/.exec(e.hint) : null;
  return { code, retryAfter: m ? Math.min(Number(m[1]), 86_400) : 300 };
}

const createSchema = z.object({
  fileName: z
    .string()
    .min(5)
    .max(255)
    .refine((value) => safeDemoFileName(value) !== null, "INVALID_DEMO_FORMAT"),
  fileSize: z.number().int().min(MIN_DEMO_SIZE_BYTES).max(MAX_DEMO_SIZE_BYTES),
  demoSha256: z.string().regex(/^[a-f0-9]{64}$/),
});

/** Status of a demo that was already submitted with the same content hash. */
export type DuplicateStatus = "processed" | "pending" | "failed" | "cancelled" | null;

/**
 * Registers the upload row and returns the private storage path.
 *
 * The row is inserted ALREADY containing the deterministic `storage_path`
 * (`{user_id}/{upload_id}.dem`): the player has no UPDATE privilege on
 * `uploads`, so nothing may depend on a later client-side update. Every
 * administrative/technical column (status, parser, schema, analysis, timestamps,
 * error codes) is set by the backend only and never accepted from the browser.
 */
export const createDemoUpload = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    const uploadId = crypto.randomUUID();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // Canonical matches are content-addressed (one match per demo SHA-256). When that
    // match is preserved in the H.3-E quarantine it is immutable, so persisting this
    // content again can never succeed: refuse before any upload or parse is spent.
    const { assertDemoContentNotQuarantined } = await import("@/lib/pipeline/quarantine.server");
    await assertDemoContentNotQuarantined(supabaseAdmin, data.demoSha256);
    const fileName = safeDemoFileName(data.fileName) ?? "demo.dem";
    const { data: reserved, error } = await supabaseAdmin.rpc("reserve_demo_upload", {
      _user_id: userId,
      _upload_id: uploadId,
      _file_name: fileName,
      _file_size: data.fileSize,
      _demo_sha256: data.demoSha256,
    });
    const quota = uploadQuotaError(error);
    if (quota) {
      // Phase 6 (G1): the per-player limit is enforced by the database trigger; record it here
      // (an event written inside the refused insert would roll back with it).
      const { recordSecurityEvent } = await import("@/lib/security/securityEvents.server");
      await recordSecurityEvent({
        type:
          quota.code === "UPLOAD_RATE_LIMITED"
            ? "upload.rate_limited"
            : "upload.concurrency_limited",
        severity: "warning",
        outcome: "limited",
        source: "pipeline",
        userId,
        resource: "uploads",
        context: { retry_after: quota.retryAfter },
      });
      throw new Error(`${quota.code}:${quota.retryAfter}`);
    }
    if (error || !reserved || typeof reserved !== "object" || Array.isArray(reserved)) {
      throw new Error("UPLOAD_REGISTRATION_FAILED");
    }

    let result = reserved as Record<string, unknown>;
    // D24: the same demo analysed by an OLDER parser release is not a duplicate - a new
    // upload of it starts a new attempt with the current parser (the old one is kept).
    if (result["duplicate_status"] === "processed" && typeof result["job_id"] === "string") {
      const { data: prior } = await supabaseAdmin
        .from("demo_jobs")
        .select("parser_revision, user_id")
        .eq("id", result["job_id"])
        .maybeSingle();
      const expectedRevision = await pinnedParserRevision();
      if (
        prior?.user_id === userId &&
        parserUpgradeRequired(prior.parser_revision, expectedRevision)
      ) {
        const { data: upgraded, error: upgradeError } = await supabaseAdmin.rpc(
          "reserve_demo_parser_upgrade_attempt" as never,
          {
            _user_id: userId,
            _demo_sha256: data.demoSha256,
            _upload_id: uploadId,
            _file_name: fileName,
            _file_size: data.fileSize,
            _expected_parser_revision: expectedRevision,
          } as never,
        );
        if (upgradeError || !upgraded || typeof upgraded !== "object" || Array.isArray(upgraded)) {
          throw new Error("UPLOAD_REGISTRATION_FAILED");
        }
        result = upgraded as Record<string, unknown>;
      }
    }
    const reservedUploadId = typeof result["upload_id"] === "string" ? result["upload_id"] : null;
    const storagePath = typeof result["storage_path"] === "string" ? result["storage_path"] : null;
    if (!reservedUploadId || !storagePath || !storagePath.startsWith(`${userId}/`)) {
      throw new Error("UPLOAD_REGISTRATION_FAILED");
    }
    const duplicate = result["duplicate"] === true;
    const rawStatus = result["duplicate_status"];
    const duplicateStatus: DuplicateStatus =
      rawStatus === "processed" ||
      rawStatus === "failed" ||
      rawStatus === "pending" ||
      rawStatus === "cancelled"
        ? rawStatus
        : null;

    return {
      uploadId: reservedUploadId,
      storagePath,
      bucket: DEMO_BUCKET,
      duplicate,
      duplicateStatus,
      existingJobId: typeof result["job_id"] === "string" ? result["job_id"] : null,
      newAttempt: result["new_attempt"] === true,
      attemptNumber: typeof result["attempt_number"] === "number" ? result["attempt_number"] : 1,
      supersedesJobId:
        typeof result["supersedes_job_id"] === "string" ? result["supersedes_job_id"] : null,
      replacementReason:
        result["replacement_reason"] === "stale" ||
        result["replacement_reason"] === "failed" ||
        result["replacement_reason"] === "cancelled" ||
        result["replacement_reason"] === "legacy_unvalidated" ||
        result["replacement_reason"] === "raw_audit_blocked" ||
        result["replacement_reason"] === "parser_upgrade"
          ? result["replacement_reason"]
          : null,
    };
  });

/**
 * Queues the job after the file landed in storage and returns immediately.
 *
 * NOTHING is parsed inside this request: the worker/cron layer claims and
 * processes the job later, and the UI polls the job status.
 */
export const enqueueDemoJob = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => z.object({ uploadId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    const { data: upload } = await supabase
      .from("uploads")
      .select("id, user_id, status, file_size, demo_sha256, storage_path")
      .eq("id", data.uploadId)
      .maybeSingle();
    if (!upload || upload.user_id !== userId) throw new Error("UPLOAD_NOT_FOUND");
    if (!upload.storage_path || !upload.storage_path.startsWith(`${userId}/`)) {
      throw new Error("UPLOAD_NOT_FOUND");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Existing jobs are resolved transactionally by the RPC. Do not require a
    // temporary object that may already have expired after successful processing.
    const { data: existingJob } = await supabaseAdmin
      .from("demo_jobs")
      .select("id")
      .eq("upload_id", upload.id)
      .maybeSingle();

    // The file must really be in the private bucket before a job is queued — complete (same size
    // as declared: empty / truncated uploads stop here) and really a CS2 demo (first 8 bytes),
    // whatever its name or MIME type said (Security Program Phase 6).
    if (!existingJob) {
      const { demoExists, readDemoHeader, hasCs2DemoMagic } =
        await import("@/lib/pipeline/storage.server");
      const stored = await demoExists(upload.storage_path);
      if (!stored) throw new Error("DEMO_NOT_FOUND");
      const reject = async (reason: string) => {
        const { recordSecurityEvent } = await import("@/lib/security/securityEvents.server");
        await recordSecurityEvent({
          type: "upload.rejected",
          severity: "warning",
          outcome: "denied",
          source: "pipeline",
          userId,
          resource: "uploads",
          context: { reason },
        });
      };
      if (stored.size > 0 && upload.file_size && stored.size !== Number(upload.file_size)) {
        await reject("size_mismatch");
        throw new Error("FILE_SIZE_MISMATCH");
      }
      if (hasCs2DemoMagic(await readDemoHeader(upload.storage_path)) === false) {
        await reject("not_cs2_demo");
        throw new Error("INVALID_DEMO_FORMAT");
      }
    }

    const { data: enqueued, error } = await supabaseAdmin.rpc("enqueue_demo_job", {
      _upload_id: upload.id,
      _user_id: userId,
    });
    if (error || !enqueued || typeof enqueued !== "object" || Array.isArray(enqueued)) {
      throw new Error("JOB_ENQUEUE_FAILED");
    }
    const result = enqueued as Record<string, unknown>;
    if (typeof result["job_id"] !== "string") throw new Error("JOB_ENQUEUE_FAILED");
    return {
      jobId: result["job_id"],
      queued: result["queued"] === true,
      duplicate: result["duplicate"] === true,
    };
  });

function toView(
  row: {
    id: string;
    upload_id: string;
    status: string;
    stage: string;
    error_code: string | null;
    retry_count: number;
    max_retries: number;
    match_id: string | null;
    storage_deleted_at?: string | null;
    extraction_confidence: number | null;
    partial_parse: boolean;
    rounds_valid: number | null;
    match_integrity?: unknown;
    attachment_state: string;
    attachment_reason: string | null;
    attachment_method: string | null;
    attachment_source: string | null;
    attachment_confidence_label: string | null;
    attachment_confirmation_status: string;
    attachment_participant_key: string | null;
    observed_nickname: string | null;
    queued_at: string;
    finished_at: string | null;
    created_at?: string | null;
    attempt_number: number;
    supersedes_job_id: string | null;
    superseded_by_job_id: string | null;
    replacement_reason: string | null;
    parser_revision?: string | null;
  },
  fileName = "",
  match?: {
    map: string | null;
    result: string | null;
    score_player: number | null;
    score_opponent: number | null;
  } | null,
  expectedParserRevision: string | null = null,
  uploadedAt: string | null = null,
): DemoJobView {
  return {
    jobId: row.id,
    uploadId: row.upload_id,
    fileName,
    status: row.status as DemoJobView["status"],
    stage: row.stage,
    errorCode: row.error_code,
    retryCount: row.retry_count,
    maxRetries: row.max_retries,
    matchId: row.match_id,
    demoAvailable: !row.storage_deleted_at,
    parserCurrent: !parserUpgradeRequired(row.parser_revision, expectedParserRevision),
    extractionConfidence: row.extraction_confidence,
    partialParse: row.partial_parse,
    roundsValid: row.rounds_valid,
    matchIntegrityStatus: integrityField(row.match_integrity, "status"),
    matchEndedBy: integrityField(row.match_integrity, "endedBy"),
    attachmentState:
      row.attachment_state === "attached"
        ? "attached"
        : row.attachment_state === "conflict"
          ? "conflict"
          : "unattached",
    attachmentReason: row.attachment_reason,
    attachmentMethod: row.attachment_method,
    attachmentSource: row.attachment_source,
    attachmentConfidence: row.attachment_confidence_label,
    attachmentConfirmationStatus: row.attachment_confirmation_status,
    // #368c: the participant key is a SteamID64; the job list never sends it to the browser.
    observedNickname: row.observed_nickname,
    map: match?.map ?? null,
    result: match?.result ?? null,
    scorePlayer: match?.score_player ?? null,
    scoreOpponent: match?.score_opponent ?? null,
    queuedAt: row.queued_at,
    finishedAt: row.finished_at,
    uploadedAt,
    jobCreatedAt: row.created_at ?? null,
    attemptNumber: row.attempt_number,
    supersedesJobId: row.supersedes_job_id,
    supersededByJobId: row.superseded_by_job_id,
    replacementReason:
      row.replacement_reason === "stale" ||
      row.replacement_reason === "failed" ||
      row.replacement_reason === "cancelled" ||
      row.replacement_reason === "legacy_unvalidated" ||
      row.replacement_reason === "raw_audit_blocked" ||
      row.replacement_reason === "parser_upgrade"
        ? row.replacement_reason
        : null,
  };
}

const JOB_COLUMNS =
  "id, upload_id, status, stage, error_code, retry_count, max_retries, match_id, storage_deleted_at, extraction_confidence, partial_parse, rounds_valid, match_integrity, attachment_state, attachment_reason, attachment_method, attachment_source, attachment_confidence_label, attachment_confirmation_status, attachment_participant_key, observed_nickname, queued_at, finished_at, created_at, attempt_number, supersedes_job_id, superseded_by_job_id, replacement_reason, parser_revision";

export const getDemoJobStatus = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<DemoJobView | null> => {
    const { data: row, error: rowError } = await context.supabase
      .from("demo_jobs")
      .select(JOB_COLUMNS)
      .eq("id", data.jobId)
      .maybeSingle();
    if (rowError) throw new Error("DEMO_JOB_QUERY_FAILED");
    if (!row) return null;

    const { data: upload, error: uploadError } = await context.supabase
      .from("uploads")
      .select("id, file_name, created_at")
      .eq("id", row.upload_id)
      .maybeSingle();
    if (uploadError) throw new Error("DEMO_UPLOAD_QUERY_FAILED");

    const { data: match, error: matchError } = row.match_id
      ? await context.supabase
          .from("matches")
          .select("map, result, score_player, score_opponent")
          .eq("id", row.match_id)
          .maybeSingle()
      : { data: null, error: null };
    if (matchError) throw new Error("DEMO_HISTORY_MATCH_QUERY_FAILED");
    return toView(
      row,
      upload?.file_name ?? "",
      match,
      await pinnedParserRevision(),
      upload?.created_at ?? null,
    );
  });

/** Player's own processing history. RLS scopes it to the signed-in user. */
export const listMyDemoJobs = createServerFn({ method: "GET" })
  .middleware([requireUploadAccess])
  .handler(async ({ context }): Promise<DemoJobView[]> => {
    const { data, error: jobsError } = await context.supabase
      .from("demo_jobs")
      .select(JOB_COLUMNS)
      .order("queued_at", { ascending: false })
      .limit(25);
    if (jobsError) throw new Error("DEMO_HISTORY_QUERY_FAILED");
    const rows = data ?? [];

    const uploadIds = [...new Set(rows.map((row) => row.upload_id))];
    const { data: uploads, error: uploadsError } = uploadIds.length
      ? await context.supabase
          .from("uploads")
          .select("id, file_name, created_at")
          .in("id", uploadIds)
      : { data: [], error: null };
    if (uploadsError) throw new Error("DEMO_HISTORY_UPLOAD_QUERY_FAILED");
    const fileNameByUploadId = new Map(
      (uploads ?? []).map((upload) => [upload.id, upload.file_name]),
    );
    const uploadedAtById = new Map(
      (uploads ?? []).map((upload) => [upload.id, upload.created_at as string | null]),
    );

    const matchIds = [...new Set(rows.flatMap((row) => (row.match_id ? [row.match_id] : [])))];
    const { data: matches, error: matchesError } = matchIds.length
      ? await context.supabase
          .from("matches")
          .select("id, map, result, score_player, score_opponent")
          .in("id", matchIds)
      : { data: [], error: null };
    if (matchesError) throw new Error("DEMO_HISTORY_MATCH_QUERY_FAILED");
    const matchById = new Map((matches ?? []).map((match) => [match.id, match]));
    const expectedRevision = await pinnedParserRevision();
    return rows.map((row) =>
      toView(
        row,
        fileNameByUploadId.get(row.upload_id) ?? "",
        row.match_id ? matchById.get(row.match_id) : null,
        expectedRevision,
        uploadedAtById.get(row.upload_id) ?? null,
      ),
    );
  });

/** Re-dispatches a transient failure within the same immutable upload attempt. */
export const retryMyDemoJob = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: job } = await context.supabase
      .from("demo_jobs")
      .select(
        "id, status, retry_count, max_retries, storage_deleted_at, error_code, parser_revision",
      )
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job) throw new Error("JOB_NOT_FOUND");
    if (job.status !== "failed") throw new Error("JOB_NOT_RETRYABLE");
    // D24: a same-attempt retry of a job analysed by an older parser can never pass the RAW
    // manifest check; it is reprocessed as a new attempt instead.
    if (parserUpgradeRequired(job.parser_revision, await pinnedParserRevision())) {
      throw new Error("PARSER_UPGRADE_REPROCESS_REQUIRED");
    }
    if (job.storage_deleted_at) throw new Error("DEMO_EXPIRED");
    if (job.retry_count >= job.max_retries) throw new Error("RETRY_LIMIT_REACHED");
    // FASE 2.7.2 — a permanent failure (e.g. CORRUPTED_DEMO) stays permanent:
    // re-queueing the same bytes cannot change the outcome.
    {
      const { PIPELINE_ERROR_CODES, isPermanentError } = await import("@/lib/pipeline/errors");
      const code = job.error_code as (typeof PIPELINE_ERROR_CODES)[number] | null;
      if (code && PIPELINE_ERROR_CODES.includes(code) && isPermanentError(code)) {
        throw new Error("JOB_NOT_RETRYABLE");
      }
    }

    // Retry only RE-QUEUES: the worker/cron layer picks the job up afterwards,
    // so the user never waits for the parser inside this request.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: retried, error: retryError } = await supabaseAdmin.rpc(
      "retry_demo_job" as never,
      {
        _job_id: job.id,
        _user_id: context.userId,
        _allow_permanent: false,
        _reason: "user_retry",
      } as never,
    );
    if (retryError || (retried as { queued?: boolean } | null)?.queued !== true) {
      throw new Error("JOB_REQUEUE_FAILED");
    }

    return { jobId: job.id, queued: true as const };
  });

/**
 * D24: reprocesses one of the player's demos that an OLDER parser release analysed.
 *
 * Never re-runs the job in place (its immutable RAW evidence pins the old parser): it
 * reserves attempt N+1, copies the stored file to that attempt's own path and enqueues it
 * through the normal lifecycle. The previous job, match, evidence and history are kept.
 */
export const reprocessDemoWithCurrentParser = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { userId } = context;
    // Ownership check runs as the USER (RLS), never as the admin client.
    const { data: job } = await context.supabase
      .from("demo_jobs")
      .select(
        "id, user_id, upload_id, status, error_code, match_id, retry_count, storage_path, storage_deleted_at, superseded_by_job_id, demo_sha256, file_size, parser_revision",
      )
      .eq("id", data.jobId)
      .maybeSingle();
    if (!job || job.user_id !== userId) throw new Error("JOB_NOT_FOUND");

    const expectedRevision = await pinnedParserRevision();
    const { identityActionFor } = await import("@/lib/pipeline/identityRecovery");
    const action = identityActionFor({
      status: job.status,
      errorCode: job.error_code,
      matchId: job.match_id,
      retryCount: job.retry_count,
      demoAvailable: !job.storage_deleted_at,
      supersededByJobId: job.superseded_by_job_id,
      parserCurrent: !parserUpgradeRequired(job.parser_revision, expectedRevision),
    });
    if (action !== "reprocess_current_parser") throw new Error("JOB_NOT_REPROCESSABLE");
    if (!job.demo_sha256 || !job.storage_path || !job.file_size) {
      throw new Error("JOB_NOT_REPROCESSABLE");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertDemoContentNotQuarantined } = await import("@/lib/pipeline/quarantine.server");
    await assertDemoContentNotQuarantined(supabaseAdmin, job.demo_sha256);

    // W3: verify the original BEFORE reserving the new attempt. A demo already deleted (or one
    // stored before the move to R2) used to leave a pending reservation behind and a generic
    // "try again" that could never succeed.
    const { demoExists } = await import("@/lib/pipeline/storage.server");
    const source = await demoExists(job.storage_path);
    if (!source || source.size !== job.file_size) throw new Error("DEMO_SOURCE_UNAVAILABLE");

    const { data: upload } = await context.supabase
      .from("uploads")
      .select("id, file_name")
      .eq("id", job.upload_id)
      .maybeSingle();
    const newUploadId = crypto.randomUUID();
    const { data: reserved, error: reserveError } = await supabaseAdmin.rpc(
      "reserve_demo_parser_upgrade_attempt" as never,
      {
        _user_id: userId,
        _demo_sha256: job.demo_sha256,
        _upload_id: newUploadId,
        _file_name: upload?.file_name ?? null,
        _file_size: job.file_size,
        _expected_parser_revision: expectedRevision,
      } as never,
    );
    if (reserveError || !reserved || typeof reserved !== "object" || Array.isArray(reserved)) {
      console.error("pipeline.reprocessDemoWithCurrentParser reserve failed", {
        jobId: job.id,
        sqlstate: reserveError?.code ?? null,
      });
      throw new Error("REPROCESS_RESERVATION_FAILED");
    }
    const result = reserved as Record<string, unknown>;
    const status = result["reservation_status"];
    if (status === "IN_PROGRESS" && typeof result["job_id"] === "string") {
      return {
        jobId: result["job_id"],
        queued: false as const,
        attemptNumber: Number(result["attempt_number"]),
      };
    }
    const uploadId = typeof result["upload_id"] === "string" ? result["upload_id"] : null;
    const storagePath = typeof result["storage_path"] === "string" ? result["storage_path"] : null;
    if (
      (status !== "CREATED" && status !== "RESUMED") ||
      !uploadId ||
      !storagePath ||
      (status === "CREATED" && result["supersedes_job_id"] !== job.id)
    ) {
      throw new Error("REPROCESS_RESERVATION_FAILED");
    }

    const { copyDemoForNewAttempt } = await import("@/lib/pipeline/storage.server");
    await copyDemoForNewAttempt({
      userId,
      sourcePath: job.storage_path,
      sourceUploadId: job.upload_id,
      destinationPath: storagePath,
      destinationUploadId: uploadId,
      expectedSize: job.file_size,
    });

    const { data: enqueued, error: enqueueError } = await supabaseAdmin.rpc("enqueue_demo_job", {
      _upload_id: uploadId,
      _user_id: userId,
    });
    if (enqueueError || !enqueued || typeof enqueued !== "object" || Array.isArray(enqueued)) {
      throw new Error("JOB_ENQUEUE_FAILED");
    }
    const queued = enqueued as Record<string, unknown>;
    if (typeof queued["job_id"] !== "string") throw new Error("JOB_ENQUEUE_FAILED");
    return {
      jobId: queued["job_id"],
      queued: queued["queued"] === true,
      attemptNumber: Number(queued["attempt_number"]),
    };
  });

/** Persistently cancels a job owned by the signed-in player. */
export const cancelMyDemoJob = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: owned } = await context.supabase
      .from("demo_jobs")
      .select("id, storage_path, status")
      .eq("id", data.jobId)
      .maybeSingle();
    if (!owned) throw new Error("JOB_NOT_FOUND");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: result, error } = await supabaseAdmin.rpc("request_demo_job_cancel", {
      _job_id: owned.id,
      _user_id: context.userId,
    });
    if (error) throw new Error("JOB_CANCEL_FAILED");

    const outcome = result as { status?: string; changed?: boolean } | null;
    return {
      jobId: owned.id,
      status: (outcome?.status ?? owned.status) as DemoJobView["status"],
      changed: outcome?.changed ?? false,
    };
  });

/** Tells the UI honestly whether real processing is currently possible. */
export const getPipelineStatus = createServerFn({ method: "GET" }).handler(async () => {
  const { resolveParserAdapter } = await import("@/lib/pipeline/parser/remoteParser.server");
  const adapter = resolveParserAdapter();
  if (adapter.isAvailable()) return { parserAvailable: true, adapter: adapter.id };
  // W7: durable mode. The parser pulls work and the app holds no parser token, so availability
  // comes from the database runtime state (polls, queue, heartbeats). Only a boolean leaves here.
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { durableParserServing, classifyParserRuntime, parseRuntimeSnapshot } =
    await import("@/lib/pipeline/parserRuntimeStatus");
  const { expectedParserContract } = await import("@/lib/pipeline/parser/adapter");
  const rpc = supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as (
    name: string,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
  const { data, error } = await rpc("parser_runtime_status");
  const snapshot = error ? null : parseRuntimeSnapshot(data);
  const view = snapshot
    ? classifyParserRuntime(snapshot, expectedParserContract().revision ?? null)
    : null;
  return { parserAvailable: durableParserServing(view), adapter: "durable" };
});

/**
 * Support-only pointer to the RAW artifact of an integrity review (blocked RAW audit or RAW→
 * Canonical validation), so the team can run `scripts/parser_field_catalog.py diagnose` on the
 * manifest and identify the unmapped field. Never sent to the player; failures are silent.
 */
async function rawAuditDiagnostics(
  category: string,
  jobId: string,
  attempt: number,
): Promise<Array<[string, string]>> {
  if (category !== "raw_audit_review" && category !== "canonical_review") return [];
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin
      .from("raw_evidence_artifacts" as never)
      .select("manifest_storage_path, storage_bucket, raw_status, audit_status" as never)
      .eq("job_id" as never, jobId as never)
      .eq("attempt_number" as never, attempt as never)
      .maybeSingle();
    const artifact = data as {
      manifest_storage_path?: string | null;
      storage_bucket?: string | null;
      raw_status?: string | null;
      audit_status?: string | null;
    } | null;
    if (!artifact?.manifest_storage_path)
      return [["Artefato RAW", "não encontrado para esta tentativa"]];
    return [
      ["Artefato RAW", `${artifact.storage_bucket ?? "?"}/${artifact.manifest_storage_path}`],
      ["Status RAW / auditoria", `${artifact.raw_status ?? "?"} / ${artifact.audit_status ?? "?"}`],
      ["Diagnóstico", "python3 scripts/parser_field_catalog.py diagnose <manifest.json>"],
    ];
  } catch {
    return [];
  }
}

export interface ProblemReportResult {
  protocol: string;
  /** "created" for a new report, "existing" when this occurrence was already reported. */
  state: "created" | "existing";
  /**
   * "sent" only when the email provider ACCEPTED the message. Anything else is "not_sent":
   * the report stays recorded and can be sent again; the UI never claims a send.
   */
  email: "sent" | "not_sent";
}

/**
 * PR4 — "Reportar problema". Records the occurrence (unique protocol GP-XXXXXX), then asks the
 * existing transactional email service to deliver it to the fixed support inbox.
 *
 * Auth + ownership: the job is read under the player's own session (RLS) and the database
 * claim re-checks that the job belongs to this user. Idempotent per job + attempt + retry +
 * occurrence; rate limited per player. The browser sends only the job id, its locale, the
 * page path and an optional note; category/code/stage come from the job row.
 */
export const reportDemoProblem = createServerFn({ method: "POST" })
  .middleware([requireUploadAccess])
  .inputValidator((input: unknown) =>
    z
      .object({
        jobId: z.string().uuid(),
        details: z.string().max(4000).optional(),
        locale: z.enum(["pt-BR", "en", "es", "fr", "pt-PT"]).default("pt-BR"),
        page: z.string().max(500).optional(),
        appVersion: z.string().max(64).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data, context }): Promise<ProblemReportResult> => {
    const { classifyDemoJob } = await import("@/lib/pipeline/errorGuidance");
    const {
      MAX_REPORTS_PER_HOUR,
      SUPPORT_REPORT_RECIPIENT,
      buildProblemReportEmail,
      occurrenceKeyFor,
      sanitizePage,
      sanitizeReportDetails,
    } = await import("@/lib/support/problemReport");

    const { data: row, error: rowError } = await context.supabase
      .from("demo_jobs")
      .select(JOB_COLUMNS)
      .eq("id", data.jobId)
      .maybeSingle();
    if (rowError) throw new Error("DEMO_JOB_QUERY_FAILED");
    if (!row) throw new Error("JOB_NOT_FOUND");
    const { data: upload } = await context.supabase
      .from("uploads")
      .select("id, file_name, created_at")
      .eq("id", row.upload_id)
      .maybeSingle();
    const view = toView(
      row,
      upload?.file_name ?? "",
      null,
      await pinnedParserRevision(),
      upload?.created_at ?? null,
    );
    const guidance = classifyDemoJob(view);
    const details = sanitizeReportDetails(data.details);
    const page = sanitizePage(data.page);
    const appVersion = data.appVersion ? data.appVersion.replace(/[^A-Za-z0-9._+-]/g, "") : null;

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: claimed, error: claimError } = await supabaseAdmin.rpc(
      "claim_demo_problem_report" as never,
      {
        _user_id: context.userId,
        _job_id: row.id,
        _occurrence_key: occurrenceKeyFor(guidance),
        _category: guidance.category,
        _error_code: guidance.technicalReference.errorCode,
        _stage: guidance.technicalReference.stage,
        _details: details,
        _locale: data.locale,
        _page: page,
        _app_version: appVersion,
        _max_per_hour: MAX_REPORTS_PER_HOUR,
      } as never,
    );
    if (claimError) {
      console.error(`[support] event=report_claim_failed job=${row.id}`);
      throw new Error("REPORT_UNAVAILABLE");
    }
    const claim = claimed as {
      state: "created" | "existing" | "rate_limited" | "not_found";
      protocol?: string;
      report_id?: string;
      email_status?: string;
    };
    if (claim.state === "not_found") throw new Error("JOB_NOT_FOUND");
    if (claim.state === "rate_limited") {
      console.info(`[support] event=report_rate_limited job=${row.id}`);
      throw new Error("REPORT_RATE_LIMITED");
    }
    const protocol = claim.protocol as string;
    const reportId = claim.report_id as string;
    console.info(
      `[support] event=report_${claim.state} protocol=${protocol} category=${guidance.category}` +
        ` code=${guidance.technicalReference.errorCode ?? "-"}`,
    );
    // Already delivered for this occurrence: never send twice.
    if (claim.state === "existing" && claim.email_status === "accepted") {
      return { protocol, state: "existing", email: "sent" };
    }

    const email = buildProblemReportEmail({
      protocol,
      createdAt: new Date().toISOString(),
      userId: context.userId,
      jobId: row.id,
      attemptNumber: row.attempt_number,
      retryCount: row.retry_count,
      fileName: upload?.file_name ?? null,
      jobStatus: row.status,
      stage: guidance.technicalReference.stage,
      category: guidance.category,
      severity: guidance.severity,
      errorCode: guidance.technicalReference.errorCode,
      recommendedAction: guidance.recommendedAction,
      parserRevision: row.parser_revision,
      locale: data.locale,
      page,
      appVersion,
      details,
      diagnostics: await rawAuditDiagnostics(guidance.category, row.id, row.attempt_number),
    });
    const { sendTransactionalEmail } = await import("@/lib/email/email.dispatch.server");
    const outcome = await sendTransactionalEmail({
      to: SUPPORT_REPORT_RECIPIENT,
      subject: email.subject,
      html: email.html,
      text: email.text,
      idempotencyKey: `support_report:${reportId}`,
      kind: "support_report",
      userId: context.userId,
      locale: "pt-BR",
    });
    // "skipped/duplicate" means a previous call for this report already got it accepted.
    const accepted =
      outcome.status === "accepted" ||
      (outcome.status === "skipped" && outcome.reason === "duplicate");
    const emailStatus = accepted ? "accepted" : outcome.status === "skipped" ? "skipped" : "failed";
    const emailReason =
      outcome.status === "failed"
        ? outcome.reason
        : outcome.status === "skipped"
          ? outcome.reason
          : null;
    await supabaseAdmin
      .from("demo_problem_reports" as never)
      .update({ email_status: emailStatus, email_reason: emailReason } as never)
      .eq("id" as never, reportId as never);
    console.info(
      `[support] event=report_email_${accepted ? "sent" : "not_sent"} protocol=${protocol}` +
        ` outcome=${outcome.status}${emailReason ? ` reason=${emailReason}` : ""}`,
    );
    return { protocol, state: claim.state, email: accepted ? "sent" : "not_sent" };
  });

/** Reads one controlled string field of the stored match-integrity decision. */
function integrityField(value: unknown, key: "status" | "endedBy"): string | null {
  if (!value || typeof value !== "object") return null;
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" && /^[A-Z_]{2,48}$/.test(field) ? field : null;
}
