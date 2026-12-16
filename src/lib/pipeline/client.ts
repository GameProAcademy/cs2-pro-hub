/**
 * Browser-side demo ingestion flow.
 *
 * The browser NEVER parses the demo. It hashes the file (idempotency),
 * uploads it into the private bucket with the user's own session (RLS scoped to
 * `{user_id}/...`), enqueues the job and then polls the server for the status.
 */
import { MAX_DEMO_SIZE_BYTES, MIN_DEMO_SIZE_BYTES } from "@/config/pipeline";
import {
  createDemoUpload,
  enqueueDemoJob,
  getDemoJobStatus,
  type DemoJobView,
  type ReplacementReason,
} from "@/lib/pipeline.functions";
import { isSha256Hex, sha256HexFromBlob } from "@/lib/pipeline/sha256";
import { uploadDemoResumably, type ResumableUploadOptions } from "@/lib/pipeline/resumableUpload";
import { uploadDemoToR2 } from "@/lib/pipeline/r2Upload";
import {
  demoUploadAbort,
  demoUploadComplete,
  demoUploadPart,
  demoUploadStart,
  getDemoTransport,
} from "@/lib/pipeline/r2Upload.functions";

/** W3: chunked R2 upload on the Worker, TUS to Supabase Storage in Lovable (asked once per load). */
let transportPromise: Promise<"r2-multipart" | "supabase-tus"> | null = null;
function demoTransport() {
  transportPromise ??= getDemoTransport()
    .then((r) => r.transport)
    .catch(() => {
      transportPromise = null;
      return "supabase-tus" as const;
    });
  return transportPromise;
}

export type ClientUploadError =
  | "DEMO_TOO_LARGE"
  | "DEMO_TOO_SMALL"
  | "INVALID_DEMO_FORMAT"
  | "STORAGE_ERROR"
  | "CANONICAL_MATCH_QUARANTINED"
  | "UPLOAD_RATE_LIMITED"
  | "UPLOAD_CONCURRENCY_LIMIT"
  | "PROCESSING_ERROR";

export class DemoUploadError extends Error {
  constructor(
    readonly code: ClientUploadError,
    readonly detail?: string,
  ) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "DemoUploadError";
  }
}

export type DemoUploadState = "hashing" | "registering" | "uploading" | "completed";

export interface DemoUploadProgress {
  state: DemoUploadState;
  bytesSent: number;
  bytesTotal: number;
  percent: number;
}

export interface SubmitDemoOptions {
  signal?: AbortSignal;
  onProgress?: (progress: DemoUploadProgress) => void;
}

export type DuplicateStatus = "processed" | "pending" | "failed" | "cancelled" | null;

export interface SubmitDemoResult {
  jobId: string | null;
  duplicate: boolean;
  duplicateStatus: DuplicateStatus;
  newAttempt?: boolean;
  attemptNumber?: number;
  supersedesJobId?: string | null;
  replacementReason?: ReplacementReason;
}

export interface SubmitDemoDependencies {
  hash(file: Blob): Promise<string>;
  create(input: { data: { fileName: string; fileSize: number; demoSha256: string } }): Promise<{
    uploadId: string;
    storagePath: string;
    duplicate: boolean;
    duplicateStatus: DuplicateStatus;
    existingJobId: string | null;
    newAttempt: boolean;
    attemptNumber: number;
    supersedesJobId: string | null;
    replacementReason: ReplacementReason;
  }>;
  upload(file: File, storagePath: string, options: ResumableUploadOptions): Promise<void>;
  enqueue(input: { data: { uploadId: string } }): Promise<{ jobId: string }>;
}

const submitDemoDependencies: SubmitDemoDependencies = {
  hash: sha256Hex,
  create: createDemoUpload,
  upload: async (file, storagePath, options) => {
    if ((await demoTransport()) === "r2-multipart") {
      try {
        await uploadDemoToR2(file, storagePath, options, {
          start: demoUploadStart,
          part: demoUploadPart,
          complete: demoUploadComplete,
          abort: demoUploadAbort,
          sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        });
      } catch (error) {
        if (error instanceof Error && error.message === "INVALID_DEMO_FORMAT") {
          throw new DemoUploadError("INVALID_DEMO_FORMAT", "server_magic_check");
        }
        throw error;
      }
      return;
    }
    await uploadDemoResumably(file, storagePath, options);
  },
  enqueue: enqueueDemoJob,
};

/**
 * FASE 2.7 — chunked hashing. `file.arrayBuffer()` would materialise up to
 * 1.5 GB in the tab and crash on exactly the demos this pipeline targets, so the
 * digest is accumulated chunk by chunk.
 */
export async function sha256Hex(file: Blob): Promise<string> {
  return sha256HexFromBlob(file);
}

/** Client-side pre-check. The server validates everything again. */
export function precheckDemo(file: File): void {
  if (!file.name.toLowerCase().endsWith(".dem")) throw new DemoUploadError("INVALID_DEMO_FORMAT");
  if (file.size < MIN_DEMO_SIZE_BYTES) throw new DemoUploadError("DEMO_TOO_SMALL");
  if (file.size > MAX_DEMO_SIZE_BYTES) throw new DemoUploadError("DEMO_TOO_LARGE");
}

export async function submitDemo(
  file: File,
  options: SubmitDemoOptions = {},
): Promise<SubmitDemoResult> {
  return submitDemoWithDependencies(file, options, submitDemoDependencies);
}

/** Enqueue, with the server's file checks (Phase 6) mapped to the player's messages. */
async function enqueueChecked(dependencies: SubmitDemoDependencies, uploadId: string) {
  try {
    return await dependencies.enqueue({ data: { uploadId } });
  } catch (error) {
    if (error instanceof Error && error.message.includes("INVALID_DEMO_FORMAT")) {
      throw new DemoUploadError("INVALID_DEMO_FORMAT", "server_magic_check");
    }
    if (error instanceof Error && error.message.includes("FILE_SIZE_MISMATCH")) {
      throw new DemoUploadError("STORAGE_ERROR", "FILE_SIZE_MISMATCH");
    }
    throw error;
  }
}

/** Testable orchestration seam; production always uses the dependencies above. */
export async function submitDemoWithDependencies(
  file: File,
  options: SubmitDemoOptions,
  dependencies: SubmitDemoDependencies,
): Promise<SubmitDemoResult> {
  precheckDemo(file);
  options.onProgress?.({ state: "hashing", bytesSent: 0, bytesTotal: file.size, percent: 0 });
  const demoSha256 = await dependencies.hash(file);
  if (!isSha256Hex(demoSha256)) {
    throw new DemoUploadError("PROCESSING_ERROR", "INVALID_DEMO_SHA256");
  }

  options.onProgress?.({ state: "registering", bytesSent: 0, bytesTotal: file.size, percent: 0 });
  const slot = await dependencies
    .create({ data: { fileName: file.name, fileSize: file.size, demoSha256 } })
    .catch((error: unknown) => {
      // The only server refusal with its own player-facing message; everything else
      // keeps propagating unchanged.
      if (error instanceof Error && error.message.includes("CANONICAL_MATCH_QUARANTINED")) {
        throw new DemoUploadError("CANONICAL_MATCH_QUARANTINED");
      }
      // Security Program Phase 6 (G1): per-player reservation limits enforced by the database.
      for (const code of ["UPLOAD_RATE_LIMITED", "UPLOAD_CONCURRENCY_LIMIT"] as const) {
        if (error instanceof Error && error.message.includes(code)) {
          throw new DemoUploadError(code, /:(\d+)/.exec(error.message)?.[1]);
        }
      }
      throw error;
    });

  if (slot.duplicate && slot.duplicateStatus === "processed") {
    // A successfully processed demo is immutable from the user's perspective:
    // do not overwrite its storage object or create another job.
    options.onProgress?.({
      state: "completed",
      bytesSent: file.size,
      bytesTotal: file.size,
      percent: 100,
    });
    return {
      jobId: slot.existingJobId,
      duplicate: true,
      duplicateStatus: "processed",
      newAttempt: false,
      attemptNumber: slot.attemptNumber,
      supersedesJobId: null,
      replacementReason: null,
    };
  }

  if (slot.newAttempt) {
    // Every terminal/stale replacement receives a distinct upload path and job.
    // The previous bytes and job remain immutable historical evidence.
    try {
      await dependencies.upload(file, slot.storagePath, {
        ...(options.signal ? { signal: options.signal } : {}),
        onProgress: ({ bytesSent, bytesTotal }) =>
          options.onProgress?.({
            state: "uploading",
            bytesSent,
            bytesTotal,
            percent: bytesTotal > 0 ? Math.round((bytesSent / bytesTotal) * 100) : 0,
          }),
      });
    } catch (error) {
      if (error instanceof DemoUploadError) throw error;
      throw new DemoUploadError(
        "STORAGE_ERROR",
        error instanceof Error ? error.message : String(error),
      );
    }

    const job = await enqueueChecked(dependencies, slot.uploadId);
    options.onProgress?.({
      state: "completed",
      bytesSent: file.size,
      bytesTotal: file.size,
      percent: 100,
    });
    return {
      jobId: job.jobId,
      duplicate: true,
      duplicateStatus: slot.duplicateStatus,
      newAttempt: true,
      attemptNumber: slot.attemptNumber,
      supersedesJobId: slot.supersedesJobId,
      replacementReason: slot.replacementReason,
    };
  }

  if (slot.duplicate && slot.duplicateStatus === "pending" && !slot.existingJobId) {
    // Another request reserved this owner+SHA while its private object was
    // still uploading. Never overwrite that path. Enqueue safely resolves an
    // uploaded reservation, is idempotent if the first request already won,
    // and fails closed while the object is unavailable.
    try {
      const job = await enqueueChecked(dependencies, slot.uploadId);
      options.onProgress?.({
        state: "completed",
        bytesSent: file.size,
        bytesTotal: file.size,
        percent: 100,
      });
      return {
        jobId: job.jobId,
        duplicate: true,
        duplicateStatus: "pending",
        newAttempt: false,
        attemptNumber: slot.attemptNumber,
        supersedesJobId: slot.supersedesJobId,
        replacementReason: slot.replacementReason,
      };
    } catch (error) {
      throw new DemoUploadError(
        "PROCESSING_ERROR",
        error instanceof Error ? error.message : String(error),
      );
    }
  }

  if (slot.duplicate) {
    // Pending/processing duplicate: do not overwrite bytes or enqueue again.
    options.onProgress?.({
      state: "completed",
      bytesSent: file.size,
      bytesTotal: file.size,
      percent: 100,
    });
    return {
      jobId: slot.existingJobId,
      duplicate: true,
      duplicateStatus: slot.duplicateStatus,
      newAttempt: false,
      attemptNumber: slot.attemptNumber,
      supersedesJobId: slot.supersedesJobId,
      replacementReason: slot.replacementReason,
    };
  }

  try {
    await dependencies.upload(file, slot.storagePath, {
      ...(options.signal ? { signal: options.signal } : {}),
      onProgress: ({ bytesSent, bytesTotal }) =>
        options.onProgress?.({
          state: "uploading",
          bytesSent,
          bytesTotal,
          percent: bytesTotal > 0 ? Math.round((bytesSent / bytesTotal) * 100) : 0,
        }),
    });
  } catch (error) {
    if (error instanceof DemoUploadError) throw error;
    throw new DemoUploadError(
      "STORAGE_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }

  const job = await enqueueChecked(dependencies, slot.uploadId);
  options.onProgress?.({
    state: "completed",
    bytesSent: file.size,
    bytesTotal: file.size,
    percent: 100,
  });
  return {
    jobId: job.jobId,
    duplicate: false,
    duplicateStatus: null,
    newAttempt: false,
    attemptNumber: slot.attemptNumber,
    supersedesJobId: null,
    replacementReason: null,
  };
}

export async function pollJob(jobId: string): Promise<DemoJobView | null> {
  return getDemoJobStatus({ data: { jobId } });
}
