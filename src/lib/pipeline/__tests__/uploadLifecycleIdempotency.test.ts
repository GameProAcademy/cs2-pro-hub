import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = [
  "supabase/migrations/20260915071655_b9115773-c9d6-408a-993d-c2c022530b92.sql",
  "supabase/migrations/20260915072009_eea13ab7-de20-4697-9428-b7c9e2391746.sql",
  "supabase/migrations/20260915090000_phase_j_legacy_processing_and_processed_reconciliation.sql",
  "supabase/migrations/20260915100000_phase_j_lock_order_and_duplicate_contract.sql",
  "supabase/migrations/20260918235817_30712b60-cf57-4adc-89e5-3fbd7bdee5a4.sql",
  "supabase/migrations/20260919011719_62c1c4a0-6f2a-4675-a744-380268b3c69e.sql",
  "supabase/migrations/20260919011805_5beed5e8-e404-4d72-82d4-253fa8610171.sql",
]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
const functionsSource = readFileSync("src/lib/pipeline.functions.ts", "utf8");
const clientSource = readFileSync("src/lib/pipeline/client.ts", "utf8");
const ingestPanelSource = readFileSync("src/components/pipeline/DemoIngestPanel.tsx", "utf8");
const historySource = readFileSync("src/components/pipeline/DemoHistory.tsx", "utf8");

describe("demo upload lifecycle idempotency", () => {
  it("serialises reservations by owner and hash", () => {
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("uploads_user_demo_sha_active_key");
  });

  it("creates a distinct upload and job for terminal or stale replacement", () => {
    expect(migration).toContain("_replacement_reason := 'stale'");
    expect(migration).toContain("_replacement_reason := 'failed'");
    expect(migration).toContain("_replacement_reason := 'cancelled'");
    expect(migration).toContain("_replacement_reason := 'raw_audit_blocked'");
    expect(migration).toContain("INSERT INTO public.uploads");
    expect(migration).toContain("attempt_number, supersedes_job_id, replacement_reason");
  });

  it("reconciles legacy processing and pre-RAW processed attempts", () => {
    expect(migration).toContain("_replacement_reason := 'legacy_unvalidated'");
    expect(migration).toContain("AND r.approved_for_canonical = true");
    expect(migration).toContain("AND r.raw_audit_status = 'APPROVED'");
    expect(migration).toContain("_job.status = 'processing' AND NOT _stale");
    expect(migration).toContain("_job.status = 'processed' OR _upload.status = 'processed'");
  });

  it("keeps the active SHA uniqueness fence limited to current attempts", () => {
    expect(migration).toContain("status IN ('pending', 'processing', 'cancel_requested')");
    expect(migration).not.toContain(
      "status IN ('pending', 'processing', 'cancel_requested', 'processed')",
    );
  });

  it("keeps healthy and processed attempts idempotent", () => {
    expect(migration).toContain("_job.status IN ('pending', 'cancel_requested')");
    expect(migration).toContain("_job.status = 'processing' AND NOT _stale");
    expect(migration).toContain("AND j.status = 'processed'");
    expect(migration).not.toContain("ON CONFLICT (upload_id) DO UPDATE");
    expect(functionsSource).not.toContain(".upsert(\n        {\n          upload_id: upload.id");
  });

  it("fences stale workers and preserves retry count semantics", () => {
    expect(migration).toContain("_job.lease_expires_at < now()");
    expect(migration).toContain("COALESCE(_job.heartbeat_at, _job.started_at)");
    expect(migration).toContain("PERFORM pgmq.archive('demo_parse', _job.queue_message_id)");
    expect(migration).not.toContain("retry_count = 0");
    expect(functionsSource).toContain('if (job.status !== "failed")');
  });

  it("uses one consistent advisory-lock order for reservation and enqueue", () => {
    expect(migration).toContain("SELECT u.demo_sha256 INTO _demo_sha256");
    expect(migration).toContain(
      "PERFORM pg_advisory_xact_lock(hashtextextended(_user_id::text || ':' || _demo_sha256, 0));",
    );
    expect(migration).toContain("SELECT * INTO _upload");
  });

  it("keeps stale replacement represented as failed in the duplicate contract", () => {
    expect(migration).toContain(
      "WHEN _replacement_reason IN ('failed', 'stale', 'raw_audit_blocked') THEN 'failed'",
    );
  });

  it("creates a new logical attempt after a RAW audit block without reopening history", () => {
    expect(migration).toContain(
      "ELSIF _job.status = 'blocked_raw_audit' OR _upload.status = 'blocked_raw_audit' THEN",
    );
    expect(migration).toContain("_replacement_reason := 'raw_audit_blocked'");
    expect(migration).toContain(
      "GREATEST(COALESCE(_job.attempt_number, 1), COALESCE(_upload.attempt_number, 1)) + 1",
    );
    expect(migration).toContain(
      "CASE WHEN _job.id IS NOT NULL THEN _job.id ELSE NULL END,\n    _replacement_reason",
    );
    expect(migration).not.toMatch(/status\s*=\s*'pending'[\s\S]{0,160}WHERE\s+id\s*=\s*_job\.id/);
  });

  it("allows the blocked-audit reason in both immutable-attempt constraints", () => {
    expect(migration.match(/'raw_audit_blocked'/g)?.length).toBeGreaterThanOrEqual(4);
    expect(migration).toContain("uploads_replacement_reason_check");
    expect(migration).toContain("demo_jobs_replacement_reason_check");
  });

  it("allows at most one replacement and keeps both directions of the relationship", () => {
    expect(migration).toContain("CREATE UNIQUE INDEX IF NOT EXISTS demo_jobs_superseded_once_key");
    expect(migration).toContain("superseded_by_job_id = _job.id");
    expect(migration).toContain("ATTEMPT_ALREADY_SUPERSEDED");
  });

  it("keeps reservation and enqueue service-role only", () => {
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.reserve_demo_upload(uuid, uuid, text, bigint, text) FROM PUBLIC, anon, authenticated",
    );
    expect(migration).toContain(
      "REVOKE ALL ON FUNCTION public.enqueue_demo_job(uuid, uuid) FROM PUBLIC, anon, authenticated",
    );
  });

  it("distinguishes history query failures from an empty history", () => {
    expect(functionsSource).toContain(
      'if (jobsError) throw new Error("DEMO_HISTORY_QUERY_FAILED")',
    );
    expect(functionsSource).toContain(
      'if (matchesError) throw new Error("DEMO_HISTORY_MATCH_QUERY_FAILED")',
    );
    expect(ingestPanelSource).toContain("jobs.isError");
    expect(historySource).toContain("jobs.isError");
  });

  it("keeps the general history empty states free of upload actions", () => {
    expect(ingestPanelSource).toMatch(
      /<EmptyState\s+title=\{t\("pipeline\.history\.emptyTitle"\)\}\s+description=\{t\("pipeline\.history\.emptyBody"\)\}\s+\/>/,
    );
    expect(historySource).not.toContain('<Link to="/upload">');
    expect(ingestPanelSource).toContain('t("pipeline.corrupted.cta")');
  });

  it("preserves legacy unvalidated replacement reasons through server and client types", () => {
    expect(functionsSource).toContain('| "legacy_unvalidated"');
    expect(functionsSource).toContain('result["replacement_reason"] === "legacy_unvalidated"');
    expect(functionsSource).toContain('row.replacement_reason === "legacy_unvalidated"');
    expect(clientSource).toContain("type ReplacementReason");
  });

  it("preserves RAW-audit replacement reasons through server and client contracts", () => {
    expect(functionsSource).toContain('| "raw_audit_blocked"');
    expect(functionsSource).toContain('result["replacement_reason"] === "raw_audit_blocked"');
    expect(functionsSource).toContain('row.replacement_reason === "raw_audit_blocked"');
    expect(clientSource).toContain("replacementReason: ReplacementReason");
  });

  it("resolves a job-less pending reservation before reporting completion", () => {
    expect(clientSource).toContain(
      'slot.duplicate && slot.duplicateStatus === "pending" && !slot.existingJobId',
    );
    // Phase 6: every enqueue goes through the wrapper that maps the server's file checks.
    expect(clientSource).toContain("enqueueChecked(dependencies, slot.uploadId)");
    expect(clientSource).toContain("return await dependencies.enqueue({ data: { uploadId } });");
  });

  it("rejects malformed SHA values before database mutation", () => {
    expect(migration).toContain("RAISE EXCEPTION 'INVALID_DEMO_SHA256'");
    expect(migration).toContain("uploads_demo_sha256_format_check");
    expect(migration).toContain("demo_jobs_demo_sha256_format_check");
    expect(functionsSource).toContain("demoSha256: z.string().regex(/^[a-f0-9]{64}$/)");
    expect(clientSource).toContain("if (!isSha256Hex(demoSha256))");
  });

  it("reconciles only old job-less and object-less reservations under the same lock", () => {
    expect(migration).toContain("public.reconcile_orphan_demo_uploads");
    expect(migration).toContain("_older_than_minutes, 0) < 15");
    expect(migration).toContain("NOT EXISTS (SELECT 1 FROM public.demo_jobs");
    expect(migration).toContain("SELECT 1 FROM storage.objects");
    expect(migration).toContain("UPLOAD_RESERVATION_ABANDONED");
  });
});
