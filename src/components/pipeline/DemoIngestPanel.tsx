import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Loader2, RefreshCw, Square, Upload } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { UploadBox } from "@/components/common/UploadBox";
import { HistorySkeleton } from "@/components/common/AppLoaders";
import { EmptyState } from "@/components/common/States";
import { ShowMoreButton, useShowMore } from "@/components/common/ShowMore";
import { DemoFlowModal, type FlowDismissReason } from "@/components/pipeline/DemoFlowModal";
import { DemoProcessingStatus } from "@/components/pipeline/DemoProcessingStatus";
import { DemoPlayerIdentity } from "@/components/pipeline/DemoPlayerIdentity";
import { identityActionFor } from "@/lib/pipeline/identityRecovery";
import {
  STOPPED_GUIDANCE,
  classifyDemoJob,
  pendingIdentityJobs,
} from "@/lib/pipeline/errorGuidance";
import { emitDemoFlowEvent } from "@/lib/pipeline/flowEvents";
import { DemoGuidancePanel } from "@/components/pipeline/DemoGuidancePanel";
import { ReportProblem } from "@/components/pipeline/ReportProblem";
import { getDemoUploadFeedback } from "@/components/pipeline/demoUploadFeedback";
import { JobTimesSummary } from "@/components/pipeline/JobTimesSummary";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { TranslationKey } from "@/i18n/config";
import {
  cancelMyDemoJob,
  getDemoJobStatus,
  getPipelineStatus,
  listMyDemoJobs,
  reprocessDemoWithCurrentParser,
  retryMyDemoJob,
  type DemoJobView,
} from "@/lib/pipeline.functions";
import { DemoUploadError, submitDemo, type SubmitDemoResult } from "@/lib/pipeline/client";
import {
  EMPTY_FLOW_MEMORY,
  FLOW_STORAGE_KEY,
  decideResume,
  parseFlowMemory,
  type FlowMemory,
  type FlowUpload,
} from "@/lib/pipeline/demoFlow";
import {
  PIPELINE_ERROR_CODES,
  isPermanentError,
  type PipelineErrorCode,
} from "@/lib/pipeline/errors";
import { cn } from "@/lib/utils";

/** True only for failures where re-running the same bytes cannot help. */
function isPermanentCode(code: string | null): boolean {
  if (!code) return false;
  const candidate = code as PipelineErrorCode;
  return PIPELINE_ERROR_CODES.includes(candidate) && isPermanentError(candidate);
}

const STATUS_KEY: Record<DemoJobView["status"], TranslationKey> = {
  pending: "pipeline.status.pending",
  processing: "pipeline.status.processing",
  processed: "pipeline.status.processed",
  failed: "pipeline.status.failed",
  cancel_requested: "pipeline.status.cancelRequested",
  cancelled: "pipeline.status.cancelled",
  blocked_raw_audit: "pipeline.status.rawAuditBlocked",
};

function errorKey(code: string | null): TranslationKey {
  const known: TranslationKey[] = [
    "pipeline.error.DEMO_TOO_LARGE",
    "pipeline.error.DEMO_TOO_SMALL",
    "pipeline.error.DEMO_EMPTY",
    "pipeline.error.INVALID_DEMO_FORMAT",
    "pipeline.error.CORRUPTED_DEMO",
    "pipeline.error.UNSUPPORTED_DEMO",
    "pipeline.error.DEMO_NOT_FOUND",
    "pipeline.error.PARSER_UNAVAILABLE",
    "pipeline.error.PARSER_ERROR",
    "pipeline.error.PARSER_TIMEOUT",
    "pipeline.error.PARSER_CONFIG_ERROR",
    "pipeline.error.PARSER_UNAUTHORIZED",
    "pipeline.error.PARSER_FORBIDDEN",
    "pipeline.error.PARSER_CONTRACT_MISMATCH",
    "pipeline.error.PARSER_INVALID_RESPONSE",
    "pipeline.error.PARSER_DOWNLOAD_ERROR",
    "pipeline.error.PARSER_HASH_MISMATCH",
    "pipeline.error.PARSER_FILE_SIZE_MISMATCH",
    "pipeline.error.PARSER_IDENTITY_MISMATCH",
    "pipeline.error.VALIDATION_ERROR",
    "pipeline.error.PLAYER_IDENTITY_UNRESOLVED",
    "pipeline.error.IDENTITY_RESOLUTION_ERROR",
    "pipeline.error.CANONICAL_RESOLUTION_CONFLICT",
    "pipeline.error.CANONICAL_PERSISTENCE_ERROR",
    "pipeline.error.CANONICAL_MATCH_QUARANTINED",
    "pipeline.error.METRICS_ERROR",
    "pipeline.error.FEATURES_ERROR",
    "pipeline.error.JOB_TIMEOUT",
    "pipeline.error.JOB_STALE",
    "pipeline.error.RESOURCE_LIMIT",
    "pipeline.error.STORAGE_ERROR",
    "pipeline.error.DEMO_INSUFFICIENT_SAMPLE",
    "pipeline.error.JOB_DEADLINE_EXCEEDED",
    "pipeline.error.PARSER_PAYLOAD_TOO_LARGE",
    "pipeline.error.RAW_AUDIT_BLOCKED",
    "pipeline.error.UPLOAD_RATE_LIMITED",
    "pipeline.error.UPLOAD_CONCURRENCY_LIMIT",
    "pipeline.error.PROCESSING_ERROR",
  ];
  const candidate = `pipeline.error.${code ?? "PROCESSING_ERROR"}` as TranslationKey;
  return known.includes(candidate) ? candidate : "pipeline.error.PROCESSING_ERROR";
}

/** UI-only memory of the upload modal (per browser). The backend stays the source of truth. */
function readFlowMemory(): FlowMemory {
  try {
    return parseFlowMemory(window.localStorage.getItem(FLOW_STORAGE_KEY), Date.now());
  } catch {
    return EMPTY_FLOW_MEMORY;
  }
}

function writeFlowMemory(update: (memory: FlowMemory) => FlowMemory): void {
  try {
    const next = update(readFlowMemory());
    window.localStorage.setItem(FLOW_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage unavailable (private mode, blocked): the modal still works for this page view.
  }
}

/**
 * Real demo ingestion surface: upload -> queued job -> server-side processing.
 * The active submission is polled by its attempt-scoped job id. A replacement
 * therefore moves polling to the new job without mutating the old history row.
 */
/** Processing history: cards shown before "See more". */
export const HISTORY_INITIAL = 4;

export function DemoIngestPanel({
  identifyJobId,
}: {
  /** PR5: a pending identification the player asked to resolve (menu, Dashboard, card). */
  identifyJobId?: string | undefined;
} = {}) {
  const t = useT();
  const queryClient = useQueryClient();
  const [localError, setLocalError] = useState<string | null>(null);
  const [uploadPercent, setUploadPercent] = useState(0);
  const [submissionResult, setSubmissionResult] = useState<SubmitDemoResult | null>(null);
  const uploadRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();
  // Upload modal: which job it follows, the browser upload it shows, and recovery state.
  const [flowOpen, setFlowOpen] = useState(false);
  const [flowJobId, setFlowJobId] = useState<string | null>(null);
  const [flowUpload, setFlowUpload] = useState<FlowUpload | null>(null);
  const [flowInterrupted, setFlowInterrupted] = useState<{
    fileName: string;
    fileSize: number;
  } | null>(null);
  const [flowResumed, setFlowResumed] = useState(false);
  // Jobs the modal already handled on this page: their card must not pop its own dialog
  // right after the player closed the modal (e.g. "decide later").
  const [flowHandled, setFlowHandled] = useState<string[]>([]);
  const resumeChecked = useRef(false);

  const focusUpload = () => {
    uploadRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    uploadRef.current?.querySelector<HTMLElement>("input,button")?.focus();
  };

  const pipeline = useQuery({
    queryKey: ["pipeline", "status"],
    queryFn: () => getPipelineStatus(),
  });

  const jobs = useQuery({
    queryKey: ["pipeline", "jobs"],
    queryFn: () => listMyDemoJobs(),
    refetchInterval: (query) =>
      (query.state.data ?? []).some(
        (job) =>
          job.status === "pending" ||
          job.status === "processing" ||
          job.status === "cancel_requested",
      )
        ? 4000
        : false,
  });

  // The normal history poll stops when its last snapshot says FAILED/CANCELLED.
  // For a duplicate retry, the same job id has just been requeued, so keep an
  // authoritative short poll on that exact job until it reaches a terminal state.
  const activeSubmissionJobId = submissionResult?.jobId ?? null;
  const activeSubmission = useQuery({
    queryKey: ["pipeline", "submission", activeSubmissionJobId],
    queryFn: () => {
      if (!activeSubmissionJobId) return Promise.resolve(null);
      return getDemoJobStatus({ data: { jobId: activeSubmissionJobId } });
    },
    enabled: Boolean(activeSubmissionJobId),
    refetchInterval: (query) => {
      const job = query.state.data;
      if (!job) return 1500;
      return job.status === "pending" ||
        job.status === "processing" ||
        job.status === "cancel_requested"
        ? 1500
        : false;
    },
  });

  const visibleJobs = useMemo(() => {
    const base = jobs.data ?? [];
    const current = activeSubmission.data;
    if (!current) return base;
    const index = base.findIndex((job) => job.jobId === current.jobId);
    if (index < 0) return [current, ...base];
    return base.map((job, i) => (i === index ? current : job));
  }, [jobs.data, activeSubmission.data]);
  // Mission 2: the four most recent cards first; the rest behind "See more" (order unchanged).
  const historyMore = useShowMore(visibleJobs, HISTORY_INITIAL);

  const upload = useMutation({
    mutationFn: (file: File) =>
      submitDemo(file, {
        onProgress: ({ state, percent, bytesSent }) => {
          if (state === "uploading" || state === "completed") setUploadPercent(percent);
          // The modal shows only measured progress: no share before the first byte.
          setFlowUpload((current) =>
            current
              ? {
                  ...current,
                  state,
                  percent: state === "uploading" && bytesSent > 0 ? percent : null,
                }
              : current,
          );
        },
      }),
    onMutate: () => {
      setLocalError(null);
      setUploadPercent(0);
      setSubmissionResult(null);
    },
    onError: (error) => {
      const code = error instanceof DemoUploadError ? error.code : "PROCESSING_ERROR";
      setLocalError(code);
      setFlowUpload((current) => (current ? { ...current, error: code } : current));
      writeFlowMemory((memory) => ({ ...memory, upload: null }));
    },
    onSuccess: async (result) => {
      setSubmissionResult(result);
      emitDemoFlowEvent("job_followed", { jobId: result.jobId });
      // The modal now follows the real job (a duplicate points at the existing job).
      setFlowJobId(result.jobId);
      setFlowUpload(null);
      writeFlowMemory((memory) => ({ ...memory, upload: null, trackedJobId: result.jobId }));
      await queryClient.refetchQueries({ queryKey: ["pipeline", "jobs"], type: "active" });
    },
  });

  const retry = useMutation({
    mutationFn: (jobId: string) => retryMyDemoJob({ data: { jobId } }),
    onSuccess: async (result) => {
      setSubmissionResult({
        jobId: result.jobId,
        duplicate: true,
        duplicateStatus: "failed",
        newAttempt: false,
      });
      await queryClient.refetchQueries({ queryKey: ["pipeline", "jobs"], type: "active" });
    },
  });

  // D24: a demo analysed by an older parser starts a NEW attempt (never an in-place re-run).
  const reprocess = useMutation({
    mutationFn: (jobId: string) => reprocessDemoWithCurrentParser({ data: { jobId } }),
    onSuccess: async (result) => {
      setSubmissionResult({
        jobId: result.jobId,
        duplicate: true,
        duplicateStatus: null,
        newAttempt: true,
      });
      await queryClient.refetchQueries({ queryKey: ["pipeline", "jobs"], type: "active" });
    },
  });

  // W3: the server found no original file to copy (a demo already deleted or never stored in the
  // current storage). Show the existing "send the file again" state instead of a retry that can
  // never succeed.
  const reprocessSourceGone = (jobId: string) =>
    reprocess.isError &&
    reprocess.variables === jobId &&
    reprocess.error instanceof Error &&
    reprocess.error.message.includes("DEMO_SOURCE_UNAVAILABLE");

  const cancel = useMutation({
    mutationFn: (jobId: string) => cancelMyDemoJob({ data: { jobId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["pipeline", "jobs"] }),
  });

  const startUpload = (file: File) => {
    setFlowJobId(null);
    setFlowInterrupted(null);
    setFlowResumed(false);
    setFlowUpload({
      state: "hashing",
      percent: null,
      fileName: file.name,
      fileSize: file.size,
      error: null,
    });
    setFlowOpen(true);
    writeFlowMemory((memory) => ({
      ...memory,
      trackedJobId: null,
      upload: { fileName: file.name, fileSize: file.size, startedAt: Date.now() },
    }));
    emitDemoFlowEvent("upload_started");
    upload.mutate(file);
  };

  // PR5: the player asked to identify a specific pending demo: open the modal on that job's
  // selection step (only while the backend still reports it as pending).
  const identifyChecked = useRef<string | null>(null);
  useEffect(() => {
    if (!identifyJobId || identifyChecked.current === identifyJobId || !jobs.isSuccess) return;
    if (flowOpen || upload.isPending) return;
    identifyChecked.current = identifyJobId;
    const target = pendingIdentityJobs(jobs.data ?? []).find((job) => job.jobId === identifyJobId);
    if (!target) return;
    resumeChecked.current = true;
    setFlowJobId(target.jobId);
    setFlowResumed(true);
    setFlowOpen(true);
  }, [identifyJobId, jobs.isSuccess, jobs.data, flowOpen, upload.isPending]);

  // After a reload: follow the job this browser was following (or an active one) again.
  // Never starts anything; it only points the modal at an existing job.
  useEffect(() => {
    if (resumeChecked.current || !jobs.isSuccess || flowOpen || upload.isPending) return;
    resumeChecked.current = true;
    const decision = decideResume(readFlowMemory(), jobs.data ?? []);
    if (decision.kind === "job") {
      setSubmissionResult({ jobId: decision.jobId, duplicate: true, duplicateStatus: null });
      setFlowJobId(decision.jobId);
      setFlowResumed(true);
      setFlowOpen(true);
    } else if (decision.kind === "upload_interrupted") {
      setFlowInterrupted({ fileName: decision.fileName, fileSize: decision.fileSize });
      setFlowOpen(true);
    }
  }, [jobs.isSuccess, jobs.data, flowOpen, upload.isPending]);

  const dismissFlow = useCallback((reason: FlowDismissReason, jobId: string | null) => {
    setFlowOpen(false);
    if (jobId) setFlowHandled((ids) => (ids.includes(jobId) ? ids : [...ids, jobId]));
    setFlowUpload(null);
    setFlowInterrupted(null);
    setFlowResumed(false);
    writeFlowMemory((memory) => {
      const keepAside = reason === "background" || reason === "later";
      return {
        trackedJobId: null,
        upload: null,
        dismissed:
          keepAside && jobId
            ? [...memory.dismissed.filter((id) => id !== jobId), jobId]
            : memory.dismissed,
      };
    });
  }, []);

  const chooseFileAgain = () => {
    dismissFlow("closed", null);
    focusUpload();
    uploadRef.current?.querySelector<HTMLInputElement>('input[type="file"]')?.click();
  };

  const viewAnalysis = () => {
    dismissFlow("completed", flowJobId);
    void navigate({ to: "/matches" });
  };

  const parserAvailable = pipeline.data?.parserAvailable ?? false;
  const uploadFeedback = upload.data ? getDemoUploadFeedback(upload.data) : null;

  return (
    <div className="space-y-5">
      {pipeline.isSuccess && !parserAvailable ? (
        <p className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/8 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
          <span>
            <span className="font-medium text-warning">{t("pipeline.workerOfflineTitle")}</span>{" "}
            {t("pipeline.workerOfflineBody")}
          </span>
        </p>
      ) : null}

      <div ref={uploadRef}>
        <UploadBox kind="demo" onFileSelected={(file) => startUpload(file)} />
      </div>

      {upload.isPending ? (
        <div
          className="space-y-2 rounded-lg border border-primary/25 bg-primary/5 p-4"
          aria-live="polite"
        >
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
            {t("pipeline.uploading")} {uploadPercent > 0 ? `${uploadPercent}%` : ""}
          </p>
          <progress
            className="h-1.5 w-full overflow-hidden rounded-full accent-primary"
            value={uploadPercent}
            max={100}
          />
        </div>
      ) : null}

      {upload.isSuccess && uploadFeedback ? (
        <div
          className={cn(
            "rounded-lg border px-4 py-3",
            uploadFeedback.tone === "success"
              ? "border-success/30 bg-success/8"
              : "border-primary/30 bg-primary/5",
          )}
          role="status"
          aria-live="polite"
        >
          <p
            className={cn(
              "text-sm font-semibold",
              uploadFeedback.tone === "success" ? "text-success" : "text-primary",
            )}
          >
            {t(uploadFeedback.titleKey)}
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t(uploadFeedback.bodyKey)}
          </p>
          {uploadFeedback.showContinueBrowsing ? (
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {t("pipeline.processing.continueBrowsing")}
            </p>
          ) : null}
        </div>
      ) : null}

      {localError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/35 bg-destructive/8 px-4 py-3 text-sm"
        >
          {t(errorKey(localError))}
        </p>
      ) : null}

      <div className="space-y-3">
        <h3 className="font-display text-sm font-semibold uppercase tracking-[0.14em] text-foreground">
          {t("pipeline.historyTitle")}
        </h3>

        {jobs.isLoading ? (
          <HistorySkeleton />
        ) : jobs.isError ? (
          <p
            role="alert"
            className="rounded-lg border border-destructive/35 bg-destructive/8 px-4 py-3 text-sm text-destructive"
          >
            {t("common.errorDescription")}
          </p>
        ) : visibleJobs.length === 0 ? (
          <EmptyState
            title={t("pipeline.history.emptyTitle")}
            description={t("pipeline.history.emptyBody")}
          />
        ) : (
          <ul className="space-y-3" id="demo-history-list" data-demo-history>
            {historyMore.visible.map((job) => (
              <li
                key={job.jobId}
                className="min-w-0 rounded-lg border border-border bg-card/40 p-4 sm:p-5"
              >
                <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-semibold text-foreground">
                      {job.fileName || job.uploadId}
                    </p>
                    <p className="mt-1 break-words font-mono text-xs uppercase tracking-wider text-muted-foreground">
                      {t("pipeline.history.attempt").replace("{number}", String(job.attemptNumber))}
                      {job.roundsValid != null
                        ? ` · ${job.roundsValid} ${t("pipeline.rounds")}`
                        : ""}
                      {job.extractionConfidence != null
                        ? ` · ${Math.round(job.extractionConfidence * 100)}% ${t("pipeline.confidence")}`
                        : ""}
                    </p>
                    <JobTimesSummary job={job} />
                  </div>
                  <span
                    className={cn(
                      "w-fit shrink-0 rounded-sm border px-2 py-1 font-mono text-xs uppercase tracking-wider",
                      job.status === "processed" && "border-success/30 bg-success/8 text-success",
                      // Red only for a definitive failure; a review or a recoverable
                      // failure is amber (same severity as the guidance block).
                      job.status === "failed" &&
                        classifyDemoJob(job).severity === "error" &&
                        "border-destructive/30 bg-destructive/8 text-destructive",
                      job.status === "failed" &&
                        classifyDemoJob(job).severity !== "error" &&
                        "border-warning/30 bg-warning/8 text-warning",
                      job.status === "blocked_raw_audit" &&
                        "border-warning/30 bg-warning/8 text-warning",
                      (job.status === "pending" || job.status === "processing") &&
                        "border-primary/30 bg-primary/8 text-primary",
                      job.status === "cancel_requested" &&
                        "border-warning/30 bg-warning/8 text-warning",
                      job.status === "cancelled" &&
                        "border-border bg-secondary text-muted-foreground",
                    )}
                  >
                    {t(STATUS_KEY[job.status])}
                  </span>
                </div>

                <div className="min-w-0">
                  {job.status === "failed" && job.errorCode === "CORRUPTED_DEMO" ? (
                    <div className="mt-2 rounded-lg border border-destructive/35 bg-destructive/8 px-3 py-2.5">
                      <p className="text-sm font-semibold text-destructive">
                        {t("pipeline.corrupted.title")}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {t("pipeline.corrupted.body")}
                      </p>
                      <Button size="sm" variant="outline" className="mt-2.5" onClick={focusUpload}>
                        <Upload className="mr-1.5 size-3.5" aria-hidden />
                        {t("pipeline.corrupted.cta")}
                      </Button>
                    </div>
                  ) : (job.status === "failed" || job.status === "blocked_raw_audit") &&
                    STOPPED_GUIDANCE.has(classifyDemoJob(job).category) ? (
                    // One classifier for the card and the modal: same text, same actions.
                    <DemoGuidancePanel
                      guidance={classifyDemoJob(job)}
                      onChooseAnother={focusUpload}
                    >
                      <ReportProblem jobId={job.jobId} />
                    </DemoGuidancePanel>
                  ) : null}
                  {job.partialParse && job.status !== "failed" ? (
                    <p className="mt-1 text-xs text-warning">{t("pipeline.partial")}</p>
                  ) : null}
                  {job.supersedesJobId ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("pipeline.history.replacement")}
                    </p>
                  ) : null}
                  {job.supersededByJobId ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {t("pipeline.history.superseded")}
                    </p>
                  ) : null}
                  {identityActionFor(job) === "identity" ? (
                    <>
                      {classifyDemoJob(job).category === "identity_pending" ? (
                        <p
                          className="mt-1 text-xs font-semibold text-warning"
                          data-pending-identity={job.jobId}
                        >
                          {t("guidance.identity_pending.title")}
                        </p>
                      ) : null}
                      {job.attachmentState !== "attached" ? (
                        <p className="mt-1 text-xs text-warning">{t("pipeline.unattached")}</p>
                      ) : null}
                      <DemoPlayerIdentity
                        jobId={job.jobId}
                        autoOpen={!flowOpen && !flowHandled.includes(job.jobId)}
                      />
                    </>
                  ) : identityActionFor(job) === "select_and_retry" ? (
                    <DemoPlayerIdentity jobId={job.jobId} recover />
                  ) : identityActionFor(job) === "reprocess_current_parser" &&
                    !reprocessSourceGone(job.jobId) ? (
                    <div className="mt-2 rounded-lg border border-warning/35 bg-warning/8 px-3 py-2.5">
                      <p className="text-sm font-semibold text-warning">
                        {t("pipeline.identify.reprocessTitle")}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {t("pipeline.identify.reprocessBody")}
                      </p>
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-2.5"
                        onClick={() => reprocess.mutate(job.jobId)}
                        disabled={reprocess.isPending}
                      >
                        <RefreshCw
                          className={cn(
                            "mr-1.5 size-3.5",
                            reprocess.isPending && "animate-spin motion-reduce:animate-none",
                          )}
                          aria-hidden
                        />
                        {reprocess.isPending
                          ? t("pipeline.identify.reprocessPending")
                          : t("pipeline.identify.reprocessCta")}
                      </Button>
                      {reprocess.isError && reprocess.variables === job.jobId ? (
                        <p role="alert" className="mt-2 text-xs text-destructive">
                          {t("pipeline.identify.reprocessError")}
                        </p>
                      ) : null}
                    </div>
                  ) : identityActionFor(job) === "reupload_required" ||
                    reprocessSourceGone(job.jobId) ? (
                    <div className="mt-2 rounded-lg border border-warning/35 bg-warning/8 px-3 py-2.5">
                      <p className="text-sm font-semibold text-warning">
                        {t("pipeline.identify.reuploadTitle")}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {t("pipeline.identify.reuploadBody")}
                      </p>
                      <Button size="sm" variant="outline" className="mt-2.5" onClick={focusUpload}>
                        <Upload className="mr-1.5 size-3.5" aria-hidden />
                        {t("pipeline.identify.reuploadCta")}
                      </Button>
                    </div>
                  ) : null}
                  <DemoProcessingStatus job={job} />
                </div>

                {job.status === "failed" &&
                // One recovery action per card: an analysed job is retried through
                // "select player and try again", which also starts the new attempt.
                identityActionFor(job) !== "select_and_retry" &&
                // D24: an older-parser job is reprocessed as a new attempt, never retried in place.
                job.parserCurrent !== false &&
                !isPermanentCode(job.errorCode) &&
                job.retryCount < job.maxRetries &&
                // The guidance never offers retry for gates, reviews or service failures.
                classifyDemoJob(job).retryAllowed ? (
                  <div className="mt-4 border-t border-border/70 pt-4">
                    <Button
                      className="min-h-11 w-full sm:w-auto"
                      variant="outline"
                      onClick={() => retry.mutate(job.jobId)}
                      disabled={retry.isPending}
                    >
                      <RefreshCw
                        className={cn(
                          "mr-1.5 size-3.5",
                          retry.isPending && "animate-spin motion-reduce:animate-none",
                        )}
                        aria-hidden
                      />
                      {retry.isPending ? t("pipeline.retrying") : t("pipeline.retry")}
                    </Button>
                  </div>
                ) : null}

                {job.status === "pending" || job.status === "processing" ? (
                  <div className="mt-4 border-t border-border/70 pt-4">
                    <Button
                      className="min-h-11 w-full sm:w-auto"
                      variant="outline"
                      onClick={() => cancel.mutate(job.jobId)}
                      disabled={cancel.isPending}
                    >
                      {cancel.isPending ? (
                        <Loader2
                          className="mr-1.5 size-3.5 animate-spin motion-reduce:animate-none"
                          aria-hidden
                        />
                      ) : (
                        <Square className="mr-1.5 size-3.5" aria-hidden />
                      )}
                      {cancel.isPending ? t("pipeline.cancelling") : t("pipeline.cancel")}
                    </Button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <ShowMoreButton
          hidden={historyMore.hidden}
          expanded={historyMore.expanded}
          onToggle={historyMore.toggle}
          controls="demo-history-list"
          id="demo-history"
        />
      </div>

      <DemoFlowModal
        open={flowOpen}
        jobId={flowJobId}
        upload={flowUpload}
        interrupted={flowInterrupted}
        resumed={flowResumed}
        errorKeyFor={errorKey}
        onDismiss={dismissFlow}
        onChooseFileAgain={chooseFileAgain}
        onViewAnalysis={viewAnalysis}
      />
    </div>
  );
}
