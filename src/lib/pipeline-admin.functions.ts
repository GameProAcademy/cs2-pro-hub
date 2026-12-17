/**
 * Master-admin observability for the demo pipeline.
 *
 * Authorisation is re-verified server-side (active profile + authoritative
 * `is_admin_master`) exactly like the rest of the admin area. Fail-closed.
 */
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import { requireActiveAccount } from "@/lib/security/requireActiveAccount";
import type { Database, Json } from "@/integrations/supabase/types";

type Ctx = { supabase: SupabaseClient<Database>; userId: string };

const FORBIDDEN = "ADMIN_FORBIDDEN";
const UNAVAILABLE = "ADMIN_UNAVAILABLE";

async function requireMaster(context: Ctx) {
  const { supabase, userId } = context;
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id, status")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(UNAVAILABLE);
  if (!profile || profile.status !== "active") throw new Error(FORBIDDEN);

  const { data: master, error: roleError } = await supabase.rpc("is_admin_master", {
    _user_id: userId,
  });
  if (roleError) throw new Error(UNAVAILABLE);
  if (master !== true) throw new Error(FORBIDDEN);
}

export interface AdminDemoJob {
  id: string;
  uploadId: string;
  userId: string;
  fileName: string;
  status: string;
  stage: string;
  errorCode: string | null;
  retryCount: number;
  maxRetries: number;
  durationMs: number | null;
  parserVersion: string | null;
  schemaVersion: number;
  extractionConfidence: number | null;
  partialParse: boolean;
  roundsDetected: number | null;
  roundsValid: number | null;
  identityStatus: string;
  attachmentMethod: string | null;
  attachmentSource: string | null;
  attachmentConfidence: string | null;
  attachmentConfirmationStatus: string;
  storageDeletedAt: string | null;
  queuedAt: string;
  finishedAt: string | null;
}

export interface AdminRawAuditForensics {
  jobId: string;
  artifactId: string;
  manifestStoragePath: string;
  auditStatus: string;
  auditEvidenceDigest: string;
  contractVersion: number;
  parser: {
    name: string | null;
    version: string | null;
    revision: string | null;
    semanticRevision: string | null;
    buildRevision: string | null;
  };
  rawBlockReasons: string[];
  gates: Array<{ gate: string; status: string; reasons: string[] }>;
  eventCoverage: Array<{
    event: string;
    status: string;
    observedRows: number | null;
    reason: string | null;
  }>;
  unmapped: Array<{
    rawField: string;
    appField: string | null;
    canonicalField: string | null;
    status: string;
    reason: string | null;
  }>;
  mappingInventory: Array<{
    rawField: string;
    appField: string | null;
    canonicalField: string | null;
    status: string;
    reason: string | null;
  }>;
  forensicInventory: Json;
}

export const getAdminRawAuditForensics = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }): Promise<AdminRawAuditForensics> => {
    await requireMaster(context as Ctx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: artifact, error: artifactError } = await supabaseAdmin
      .from("raw_evidence_artifacts")
      .select(
        "id, job_id, upload_id, attempt_number, demo_sha256, root_digest, manifest_storage_path, status, raw_status, audit_status",
      )
      .eq("job_id", data.jobId)
      .order("attempt_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (artifactError || !artifact) throw new Error(UNAVAILABLE);
    if (artifact.status !== "ready" || artifact.raw_status !== "ready")
      throw new Error(UNAVAILABLE);

    const { compatDownload } = await import("@/lib/storage/storageCompat.server");
    const { data: blob, error: blobError } = await compatDownload(
      supabaseAdmin,
      "cs2-raw-evidence",
      artifact.manifest_storage_path,
    );
    if (blobError || !blob) throw new Error(UNAVAILABLE);

    let manifest: Record<string, unknown>;
    try {
      const parsed = JSON.parse(await blob.text());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw new Error("invalid manifest");
      manifest = parsed as Record<string, unknown>;
    } catch {
      throw new Error(UNAVAILABLE);
    }

    const {
      deriveRawArtifactAuditStatus,
      rawArtifactSha256,
      stableRawArtifactJson,
      validateRawAuditMappingInventory,
    } = await import("@/lib/pipeline/rawArtifactContract");
    const auditEvidence = manifest["audit_evidence"];
    const auditEvidenceDigest = manifest["audit_evidence_digest"];
    if (
      !auditEvidence ||
      typeof auditEvidence !== "object" ||
      Array.isArray(auditEvidence) ||
      typeof auditEvidenceDigest !== "string" ||
      rawArtifactSha256(stableRawArtifactJson(auditEvidence)) !== auditEvidenceDigest
    ) {
      throw new Error(UNAVAILABLE);
    }

    const evidence = auditEvidence as Record<string, unknown>;
    if (
      manifest["job_id"] !== artifact.job_id ||
      manifest["upload_id"] !== artifact.upload_id ||
      manifest["attempt_number"] !== artifact.attempt_number ||
      manifest["demo_sha256"] !== artifact.demo_sha256 ||
      manifest["root_digest"] !== artifact.root_digest
    ) {
      throw new Error(UNAVAILABLE);
    }
    const rawBlockReasons = Array.isArray(evidence["raw_block_reasons"])
      ? evidence["raw_block_reasons"].filter((v): v is string => typeof v === "string")
      : [];
    const topLevelReasons = Array.isArray(manifest["raw_block_reasons"])
      ? manifest["raw_block_reasons"].filter((v): v is string => typeof v === "string")
      : [];
    if (stableRawArtifactJson(rawBlockReasons) !== stableRawArtifactJson(topLevelReasons)) {
      throw new Error(UNAVAILABLE);
    }
    const gates = Array.isArray(evidence["gates"])
      ? evidence["gates"]
          .filter(
            (v): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v),
          )
          .map((v) => ({
            gate: typeof v["gate"] === "string" ? v["gate"] : "unknown",
            status: typeof v["status"] === "string" ? v["status"] : "unknown",
            reasons: Array.isArray(v["reasons"])
              ? v["reasons"].filter((r): r is string => typeof r === "string")
              : [],
          }))
      : [];
    const validatedMappings = validateRawAuditMappingInventory(evidence["field_mappings"]);
    if (validatedMappings.length === 0) throw new Error(UNAVAILABLE);
    const mappingInventory = validatedMappings.map((v) => ({
      rawField: typeof v["raw_field"] === "string" ? v["raw_field"] : "",
      appField: typeof v["app_field"] === "string" ? v["app_field"] : null,
      canonicalField: typeof v["canonical_field"] === "string" ? v["canonical_field"] : null,
      status: typeof v["status"] === "string" ? v["status"] : "unknown",
      reason: typeof v["reason"] === "string" ? v["reason"] : null,
    }));
    const derivedAuditStatus = deriveRawArtifactAuditStatus(manifest);
    if (artifact.audit_status !== derivedAuditStatus) throw new Error(UNAVAILABLE);
    const parser =
      manifest["parser"] &&
      typeof manifest["parser"] === "object" &&
      !Array.isArray(manifest["parser"])
        ? (manifest["parser"] as Record<string, unknown>)
        : {};
    return {
      jobId: artifact.job_id,
      artifactId: artifact.id,
      manifestStoragePath: artifact.manifest_storage_path,
      auditStatus: derivedAuditStatus,
      auditEvidenceDigest,
      contractVersion:
        typeof manifest["contract_version"] === "number" ? manifest["contract_version"] : 0,
      parser: {
        name: typeof parser["name"] === "string" ? parser["name"] : null,
        version: typeof parser["version"] === "string" ? parser["version"] : null,
        revision: typeof parser["revision"] === "string" ? parser["revision"] : null,
        semanticRevision:
          typeof parser["semantic_revision"] === "string" ? parser["semantic_revision"] : null,
        buildRevision:
          typeof parser["build_revision"] === "string" ? parser["build_revision"] : null,
      },
      rawBlockReasons,
      gates,
      eventCoverage: Array.isArray(evidence["event_coverage"])
        ? evidence["event_coverage"]
            .filter(
              (v): v is Record<string, unknown> =>
                !!v && typeof v === "object" && !Array.isArray(v),
            )
            .map((v) => ({
              event: typeof v["event"] === "string" ? v["event"] : "unknown",
              status: typeof v["status"] === "string" ? v["status"] : "unknown",
              observedRows: typeof v["observed_rows"] === "number" ? v["observed_rows"] : null,
              reason: typeof v["reason"] === "string" ? v["reason"] : null,
            }))
        : [],
      unmapped: mappingInventory.filter((item) => item.status === "UNMAPPED_BUT_AVAILABLE"),
      mappingInventory,
      forensicInventory:
        evidence["forensic_inventory"] &&
        typeof evidence["forensic_inventory"] === "object" &&
        !Array.isArray(evidence["forensic_inventory"])
          ? (evidence["forensic_inventory"] as Json)
          : {},
    };
  });

export interface AdminPipelineOverview {
  parserAvailable: boolean;
  adapter: string;
  counts: { pending: number; processing: number; processed: number; failed: number };
  jobs: AdminDemoJob[];
}

export const getAdminPipelineOverview = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }): Promise<AdminPipelineOverview> => {
    await requireMaster(context as Ctx);
    const { supabase } = context as Ctx;

    const statuses = ["pending", "processing", "processed", "failed"] as const;
    const counts = { pending: 0, processing: 0, processed: 0, failed: 0 };
    await Promise.all(
      statuses.map(async (status) => {
        const { count, error } = await supabase
          .from("demo_jobs")
          .select("id", { count: "exact", head: true })
          .eq("status", status);
        if (error) throw new Error(`PIPELINE_COUNT_FAILED:${error.code ?? "UNKNOWN"}`);
        counts[status] = count ?? 0;
      }),
    );

    const { data, error: listError } = await supabase
      .from("demo_jobs")
      .select(
        "id, upload_id, user_id, status, stage, error_code, retry_count, max_retries, duration_ms, parser_version, schema_version, extraction_confidence, partial_parse, rounds_detected, rounds_valid, identity_status, attachment_method, attachment_source, attachment_confidence_label, attachment_confirmation_status, storage_deleted_at, queued_at, finished_at, uploads!demo_jobs_upload_id_fkey(file_name)",
      )
      .order("queued_at", { ascending: false })
      .limit(50);
    // An empty list must mean no job, never a failed query (the counters above would disagree).
    if (listError) throw new Error(`PIPELINE_LIST_FAILED:${listError.code ?? "UNKNOWN"}`);

    const { resolveParserAdapter } = await import("@/lib/pipeline/parser/remoteParser.server");
    const adapter = resolveParserAdapter();

    return {
      parserAvailable: adapter.isAvailable(),
      adapter: adapter.id,
      counts,
      jobs: (data ?? []).map((row) => ({
        id: row.id,
        uploadId: row.upload_id,
        userId: row.user_id,
        fileName: row.uploads?.file_name ?? "",
        status: row.status,
        stage: row.stage,
        errorCode: row.error_code,
        retryCount: row.retry_count,
        maxRetries: row.max_retries,
        durationMs: row.duration_ms,
        parserVersion: row.parser_version,
        schemaVersion: row.schema_version,
        extractionConfidence: row.extraction_confidence,
        partialParse: row.partial_parse,
        roundsDetected: row.rounds_detected,
        roundsValid: row.rounds_valid,
        identityStatus: row.identity_status,
        attachmentMethod: row.attachment_method,
        attachmentSource: row.attachment_source,
        attachmentConfidence: row.attachment_confidence_label,
        attachmentConfirmationStatus: row.attachment_confirmation_status,
        storageDeletedAt: row.storage_deleted_at,
        queuedAt: row.queued_at,
        finishedAt: row.finished_at,
      })),
    };
  });

/** Master-triggered reprocessing of a single job. */
export const adminRetryDemoJob = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => z.object({ jobId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await requireMaster(context as Ctx);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: job, error: jobError } = await supabaseAdmin
      .from("demo_jobs")
      .select("id, user_id")
      .eq("id", data.jobId)
      .maybeSingle();
    if (jobError || !job) throw new Error(UNAVAILABLE);
    const { data: retryResult, error: retryError } = await supabaseAdmin.rpc("retry_demo_job", {
      _job_id: job.id,
      _user_id: job.user_id,
      _allow_permanent: false,
      _reason: "admin_e2e",
    });
    if (retryError || !retryResult) throw new Error(retryError?.message ?? UNAVAILABLE);

    const { error: auditError } = await (context as Ctx).supabase.from("admin_audit_logs").insert({
      admin_user_id: (context as Ctx).userId,
      action: "DEMO_JOB_RETRIED",
      target_user_id: null,
      metadata: { job_id: data.jobId },
    });
    if (auditError) throw new Error("AUDIT_FAILED");

    // Re-queue only: the worker/cron layer performs the processing.
    return { status: "queued" as const, errorCode: null, lifecycle: retryResult };
  });

const controlledReplayInput = z.object({
  sourceJobId: z.string().uuid(),
  provenanceId: z.string().uuid(),
  expectedAttempt: z.literal(8),
  expectedSize: z.literal(473_748_061),
  expectedSha256: z.literal("0caa7c9744deec106095895d2dacd19cbfdae689f99e29b0dd4d446b4ec8ae3d"),
});

/** Reserves attempt 9, copies the preserved attempt-8 DEM, verifies it, then enqueues. */
export const adminCreateControlledDemoReplay = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .inputValidator((input: unknown) => controlledReplayInput.parse(input))
  .handler(async ({ data, context }) => {
    await requireMaster(context as Ctx);
    const { assertParserWorkerReady } = await import("@/lib/pipeline/parser/remoteParser.server");
    await assertParserWorkerReady();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: sourceJob, error: sourceError } = await supabaseAdmin
      .from("demo_jobs")
      .select(
        "id, upload_id, user_id, status, attempt_number, demo_sha256, file_size, storage_path",
      )
      .eq("id", data.sourceJobId)
      .maybeSingle();
    if (sourceError || !sourceJob) throw new Error("SOURCE_JOB_NOT_FOUND");
    if (
      sourceJob.attempt_number !== data.expectedAttempt ||
      sourceJob.demo_sha256 !== data.expectedSha256 ||
      sourceJob.file_size !== data.expectedSize ||
      sourceJob.status !== "failed"
    ) {
      throw new Error("SOURCE_JOB_MISMATCH");
    }

    const { data: sourceUpload, error: uploadError } = await supabaseAdmin
      .from("uploads")
      .select("id, file_name, file_size, storage_path, status, attempt_number, demo_sha256")
      .eq("id", sourceJob.upload_id)
      .eq("user_id", sourceJob.user_id)
      .maybeSingle();
    if (uploadError || !sourceUpload) throw new Error("SOURCE_UPLOAD_NOT_FOUND");
    if (
      sourceUpload.attempt_number !== data.expectedAttempt ||
      sourceUpload.demo_sha256 !== data.expectedSha256 ||
      sourceUpload.file_size !== data.expectedSize ||
      !sourceJob.storage_path ||
      sourceUpload.storage_path !== sourceJob.storage_path
    ) {
      throw new Error("SOURCE_UPLOAD_MISMATCH");
    }

    const requestedUploadId = crypto.randomUUID();
    const requestedReservationId = crypto.randomUUID();
    const { data: reservation, error: reserveError } = await supabaseAdmin.rpc(
      "reserve_controlled_demo_replay_attempt_9",
      {
        _user_id: sourceJob.user_id,
        _source_job_id: sourceJob.id,
        _source_upload_id: sourceJob.upload_id,
        _expected_attempt: data.expectedAttempt,
        _expected_sha256: data.expectedSha256,
        _expected_size: data.expectedSize,
        _replay_reason: "g6r-real-demo-replay",
        _new_upload_id: requestedUploadId,
        _provenance_id: data.provenanceId,
        _admin_user_id: (context as Ctx).userId,
        _reservation_id: requestedReservationId,
      },
    );
    if (
      reserveError ||
      !reservation ||
      typeof reservation !== "object" ||
      Array.isArray(reservation)
    ) {
      throw new Error(reserveError?.message ?? "RESERVATION_FAILED");
    }
    const reserved = reservation as Record<string, Json | undefined>;
    const uploadId = typeof reserved["upload_id"] === "string" ? reserved["upload_id"] : null;
    const destinationPath =
      typeof reserved["storage_path"] === "string" ? reserved["storage_path"] : null;
    const reservationId =
      typeof reserved["reservation_id"] === "string" ? reserved["reservation_id"] : null;
    if (
      !uploadId ||
      !destinationPath ||
      !reservationId ||
      Number(reserved["attempt_number"]) !== 9 ||
      reserved["supersedes_job_id"] !== sourceJob.id ||
      reserved["replacement_reason"] !== "g6r-real-demo-replay"
    ) {
      throw new Error("ATTEMPT_9_RESERVATION_MISMATCH");
    }
    const reservationStatus = reserved["reservation_status"];
    const existingJobId = typeof reserved["job_id"] === "string" ? reserved["job_id"] : null;
    if (reservationStatus === "ENQUEUED" && existingJobId) {
      return {
        status: "queued" as const,
        uploadId,
        jobId: existingJobId,
        attemptNumber: 9,
        copyOutcome: "ALREADY_VERIFIED" as const,
      };
    }
    if (reservationStatus !== "CREATED" && reservationStatus !== "RESERVED") {
      throw new Error("ATTEMPT_9_RESERVATION_STATE_MISMATCH");
    }

    const { copyDemoVerified } = await import("@/lib/pipeline/storage.server");
    const copyOutcome = await copyDemoVerified({
      sourcePath: sourceJob.storage_path,
      sourceUserId: sourceJob.user_id,
      sourceUploadId: sourceJob.upload_id,
      destinationPath,
      destinationUserId: sourceJob.user_id,
      destinationUploadId: uploadId,
      expectedSize: data.expectedSize,
      expectedSha256: data.expectedSha256,
    });
    const { data: enqueue, error: enqueueError } = await supabaseAdmin.rpc(
      "finalize_controlled_demo_replay_attempt_9",
      {
        _user_id: sourceJob.user_id,
        _upload_id: uploadId,
        _source_job_id: sourceJob.id,
        _admin_user_id: (context as Ctx).userId,
        _provenance_id: data.provenanceId,
        _reservation_id: reservationId,
        _source_sha256: copyOutcome.sourceSha256,
        _destination_sha256: copyOutcome.destinationSha256,
        _source_size: copyOutcome.sourceSize,
        _destination_size: copyOutcome.destinationSize,
        _copy_outcome: copyOutcome.outcome,
      },
    );
    if (enqueueError || !enqueue || typeof enqueue !== "object" || Array.isArray(enqueue)) {
      throw new Error(enqueueError?.message ?? "ENQUEUE_FAILED");
    }
    const queued = enqueue as Record<string, Json | undefined>;
    const jobId = typeof queued["job_id"] === "string" ? queued["job_id"] : null;
    if (
      !jobId ||
      Number(queued["attempt_number"]) !== 9 ||
      queued["supersedes_job_id"] !== sourceJob.id ||
      queued["replacement_reason"] !== "g6r-real-demo-replay" ||
      queued["audit_status"] !== "RECORDED"
    ) {
      throw new Error("ATTEMPT_9_ENQUEUE_MISMATCH");
    }
    return { status: "queued" as const, uploadId, jobId, attemptNumber: 9, copyOutcome };
  });

/**
 * FASE 2.7.2 GATE 1E — parser worker diagnostic (`/health` + `/version`).
 *
 * Master-only, never on the parse hot path, never returns the token or the
 * private endpoint URL beyond its origin.
 */
export const getAdminParserWorkerStatus = createServerFn({ method: "GET" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    await requireMaster(context as Ctx);
    const { probeParserWorker, resolveParserAdapter } =
      await import("@/lib/pipeline/parser/remoteParser.server");
    const { PARSER_CONTRACT_VERSION } = await import("@/config/pipeline");
    const { expectedParserContract } = await import("@/lib/pipeline/parser/adapter");
    const { classifyParserRuntime, parseRuntimeSnapshot } =
      await import("@/lib/pipeline/parserRuntimeStatus");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // W6/F3: the durable parser pulls work, so its state comes from the database (polls, queue,
    // heartbeats). The HTTP probe only runs where a push endpoint is configured, as a diagnostic.
    const rpc = supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as (
      name: string,
    ) => Promise<{ data: unknown; error: { message: string } | null }>;
    const { data, error } = await rpc("parser_runtime_status");
    const snapshot = error ? null : parseRuntimeSnapshot(data);
    const runtime = snapshot
      ? classifyParserRuntime(snapshot, expectedParserContract().revision ?? null)
      : null;
    const probe = resolveParserAdapter().isAvailable() ? await probeParserWorker() : null;
    return {
      runtime,
      runtimeError: snapshot ? null : "RUNTIME_STATUS_UNAVAILABLE",
      probe,
      appContractVersion: PARSER_CONTRACT_VERSION,
    };
  });

/**
 * Reports the G.6 cleanup authority; it never removes a DEM itself. Deletion runs only from the
 * pipeline cron batch (demo-retention-v2), through the database gate.
 */
export const adminCleanupDemos = createServerFn({ method: "POST" })
  .middleware([requireActiveAccount])
  .handler(async ({ context }) => {
    await requireMaster(context as Ctx);
    const { recoverStaleJobs } = await import("@/lib/pipeline/jobs.server");
    const { DEMO_CLEANUP_EXECUTION_ENABLED, DEMO_RETENTION_POLICY_VERSION } =
      await import("@/config/pipeline");
    const recovered = await recoverStaleJobs();
    return {
      recovered,
      demoCleanup: {
        authority: "G6_VERIFIED_DELETE_ONLY" as const,
        executionEnabled: DEMO_CLEANUP_EXECUTION_ENABLED,
        policyVersion: DEMO_RETENTION_POLICY_VERSION,
        runsFrom: "pipeline-cron" as const,
      },
    };
  });
