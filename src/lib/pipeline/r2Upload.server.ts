/**
 * W3 — chunked demo upload into R2 (Worker runtime). The CS2 demo signature is NOT checked here: as
 * with the TUS upload, enqueue (`readDemoHeader`, now reading R2) is the single place that refuses a
 * non-demo with INVALID_DEMO_FORMAT, so the protected /upload flow behaves exactly as before. Pure checks + R2 calls; the server functions in
 * r2Upload.functions.ts add authentication and the database lookup.
 *
 * Why chunked: a Worker request body is limited to 100 MB, demos reach 1.5 GB. R2 multipart: parts of
 * DEMO_PART_SIZE bytes (min 5 MiB except the last), at most 10,000 parts.
 */
import { PipelineError } from "@/lib/pipeline/errors";
import { CS2_DEMO_MAGIC, demoStoragePath } from "@/lib/pipeline/storage.server";
import type { R2BucketLike, R2UploadedPartLike } from "@/lib/storage/r2Types";

export const DEMO_PART_SIZE = 8 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface UploadRow {
  id: string;
  user_id: string;
  storage_path: string | null;
  file_size: number | string | null;
  status: string;
}

/**
 * Error code returned to the browser: the specific `UPLOAD_*` reason for storage refusals (so the
 * client can tell a permanent refusal from a transient failure), the pipeline code otherwise.
 */
export function uploadErrorCode(e: unknown): string {
  const code = (e as { code?: unknown })?.code;
  const detail = (e as { detail?: unknown })?.detail;
  if (code === "STORAGE_ERROR" && typeof detail === "string" && /^UPLOAD_[A-Z_]+$/.test(detail))
    return detail;
  return typeof code === "string" ? code : "STORAGE_ERROR";
}

export function totalParts(fileSize: number): number {
  return Math.max(1, Math.ceil(fileSize / DEMO_PART_SIZE));
}

/** The storage path must be exactly the caller's own `{uid}/{upload_id}.dem` and match a pending row. */
export function parseOwnedPath(storagePath: string, userId: string): { uploadId: string } {
  const m = /^([0-9a-f-]{36})\/([0-9a-f-]{36})\.dem$/.exec(storagePath);
  if (!m || !UUID.test(m[1]!) || !UUID.test(m[2]!) || m[1] !== userId) {
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_PATH_NOT_OWNED");
  }
  return { uploadId: m[2]! };
}

export function assertPendingRow(
  row: UploadRow | null,
  userId: string,
  storagePath: string,
): number {
  if (!row || row.user_id !== userId || row.storage_path !== storagePath) {
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_NOT_FOUND");
  }
  if (row.storage_path !== demoStoragePath(userId, row.id)) {
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_PATH_NOT_OWNED");
  }
  if (row.status !== "pending") throw new PipelineError("STORAGE_ERROR", "UPLOAD_NOT_PENDING");
  const size = Number(row.file_size);
  if (!Number.isSafeInteger(size) || size <= 0)
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_SIZE_INVALID");
  return size;
}

export function expectedPartLength(fileSize: number, partNumber: number): number {
  const parts = totalParts(fileSize);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > parts) {
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_PART_NUMBER");
  }
  return partNumber < parts ? DEMO_PART_SIZE : fileSize - DEMO_PART_SIZE * (parts - 1);
}

export function hasDemoMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && CS2_DEMO_MAGIC.every((b, i) => bytes[i] === b);
}

export async function startMultipart(
  bucket: R2BucketLike,
  key: string,
  fileSize: number,
): Promise<
  { complete: true } | { complete: false; mpuId: string; partSize: number; parts: number }
> {
  const existing = await bucket.head(key);
  if (existing && existing.size === fileSize) return { complete: true };
  if (existing) await bucket.delete(key); // a different, stale object at the owner's own key
  const mpu = await bucket.createMultipartUpload(key, {
    httpMetadata: { contentType: "application/octet-stream" },
  });
  return {
    complete: false,
    mpuId: mpu.uploadId,
    partSize: DEMO_PART_SIZE,
    parts: totalParts(fileSize),
  };
}

export async function uploadPart(
  bucket: R2BucketLike,
  key: string,
  mpuId: string,
  fileSize: number,
  partNumber: number,
  bytes: Uint8Array,
): Promise<R2UploadedPartLike> {
  if (bytes.length !== expectedPartLength(fileSize, partNumber)) {
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_PART_SIZE");
  }
  try {
    return await bucket.resumeMultipartUpload(key, mpuId).uploadPart(partNumber, bytes);
  } catch (e) {
    throw new PipelineError("STORAGE_ERROR", e instanceof Error ? e.message : "UPLOAD_PART_FAILED");
  }
}

export async function completeMultipart(
  bucket: R2BucketLike,
  key: string,
  mpuId: string,
  fileSize: number,
  parts: R2UploadedPartLike[],
): Promise<{ size: number }> {
  const n = totalParts(fileSize);
  const numbers = parts.map((p) => p.partNumber).sort((a, b) => a - b);
  if (numbers.length !== n || numbers.some((v, i) => v !== i + 1)) {
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_PARTS_INCOMPLETE");
  }
  try {
    await bucket.resumeMultipartUpload(key, mpuId).complete(parts);
  } catch (e) {
    // Idempotent: a retry after a lost answer finds the multipart gone but the object complete.
    const existing = await bucket.head(key).catch(() => null);
    if (existing && existing.size === fileSize) return { size: existing.size };
    throw new PipelineError(
      "STORAGE_ERROR",
      e instanceof Error ? e.message : "UPLOAD_COMPLETE_FAILED",
    );
  }
  const head = await bucket.head(key);
  if (!head || head.size !== fileSize) {
    await bucket.delete(key);
    throw new PipelineError("STORAGE_ERROR", "UPLOAD_SIZE_NOT_VERIFIED");
  }
  return { size: head.size };
}

export async function abortMultipart(
  bucket: R2BucketLike,
  key: string,
  mpuId: string,
): Promise<void> {
  await bucket
    .resumeMultipartUpload(key, mpuId)
    .abort()
    .catch(() => undefined);
}
