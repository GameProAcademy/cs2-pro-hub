/**
 * Private demo storage helpers (server-only).
 *
 * Demos live in the private `demos` bucket under `{user_id}/{upload_id}.dem`
 * and are TEMPORARY: they are deleted after the retention window because only
 * the derived, normalised data is permanent.
 */
import { DEMO_BUCKET, DEMO_RETENTION_HOURS, FAILED_DEMO_RETENTION_HOURS } from "@/config/pipeline";
import { PipelineError } from "@/lib/pipeline/errors";
import { objectBackend, r2Bucket } from "@/lib/storage/bindings.server";
import {
  copyObjectVerified,
  deleteObjectVerified,
  headObject,
  putObject,
  readRange,
  readStream,
} from "@/lib/storage/objectStore.server";
import type { R2BucketLike } from "@/lib/storage/r2Types";

/**
 * W3 — on the Worker (bindings published) demos and RAW evidence live in R2; in Lovable they stay in
 * Supabase Storage until the cutover. R2 keys keep the old layout: demos `{user}/{upload}.dem` in the
 * DEMOS bucket; RAW evidence `cs2-raw-evidence/{path}` in the EVIDENCE bucket (the layout used by the
 * M6 copy of the 4,866 existing objects, so they are read in place).
 */
function demosBucket(): R2BucketLike | null {
  return objectBackend() === "r2" ? r2Bucket("DEMOS") : null;
}
function evidenceBucket(): R2BucketLike | null {
  return objectBackend() === "r2" ? r2Bucket("EVIDENCE") : null;
}
export function rawEvidenceR2Key(storagePath: string): string {
  return `${RAW_EVIDENCE_BUCKET}/${storagePath}`;
}
async function r2Call<T>(
  code: "PERSISTENCE_ERROR" | "CLEANUP_ERROR" | "DEMO_NOT_FOUND",
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof PipelineError) throw error;
    throw new PipelineError(code, error instanceof Error ? error.message : "R2_ERROR");
  }
}

const SIGNED_URL_TTL_SECONDS = 60 * 15;
export const RAW_EVIDENCE_BUCKET = "cs2-raw-evidence";

export function demoStoragePath(userId: string, uploadId: string): string {
  return `${userId}/${uploadId}.dem`;
}

export function retainUntil(success: boolean): string {
  const hours = success ? DEMO_RETENTION_HOURS : FAILED_DEMO_RETENTION_HOURS;
  return new Date(Date.now() + hours * 3600_000).toISOString();
}

export async function createDemoSignedUrl(storagePath: string): Promise<string> {
  if (demosBucket()) {
    const { signedObjectUrl } = await import("@/lib/storage/signedUrls.server");
    return signedObjectUrl({
      method: "GET",
      bucket: "demos",
      key: storagePath,
      ttlSeconds: SIGNED_URL_TTL_SECONDS,
    });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage
    .from(DEMO_BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
  if (error || !data?.signedUrl) {
    throw new PipelineError("DEMO_NOT_FOUND", error?.message ?? "signed url unavailable");
  }
  return data.signedUrl;
}

export async function createRawEvidenceSignedUploadUrl(storagePath: string): Promise<string> {
  if (evidenceBucket()) {
    const { signedObjectUrl } = await import("@/lib/storage/signedUrls.server");
    return signedObjectUrl({
      method: "PUT",
      bucket: "evidence",
      key: rawEvidenceR2Key(storagePath),
      ttlSeconds: SIGNED_URL_TTL_SECONDS,
    });
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage
    .from(RAW_EVIDENCE_BUCKET)
    .createSignedUploadUrl(storagePath, { upsert: true });
  if (error || !data?.signedUrl) {
    throw new PipelineError("PERSISTENCE_ERROR", error?.message ?? "raw upload url unavailable");
  }
  return data.signedUrl;
}

export async function uploadRawEvidenceManifest(storagePath: string, body: string): Promise<void> {
  const r2 = evidenceBucket();
  if (r2) {
    await r2Call("PERSISTENCE_ERROR", () =>
      putObject(r2, rawEvidenceR2Key(storagePath), body, { contentType: "application/json" }),
    );
    return;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.storage
    .from(RAW_EVIDENCE_BUCKET)
    .upload(storagePath, body, { contentType: "application/json", upsert: true });
  if (error) throw new PipelineError("PERSISTENCE_ERROR", error.message);
}

export async function rawEvidenceObjectSha256(storagePath: string): Promise<string> {
  const r2 = evidenceBucket();
  if (r2) {
    const obj = await r2Call("PERSISTENCE_ERROR", () =>
      readStream(r2, rawEvidenceR2Key(storagePath)),
    );
    if (!obj) throw new PipelineError("PERSISTENCE_ERROR", "raw object unavailable");
    return sha256FromStream(obj.stream);
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage
    .from(RAW_EVIDENCE_BUCKET)
    .download(storagePath);
  if (error || !data)
    throw new PipelineError("PERSISTENCE_ERROR", error?.message ?? "raw object unavailable");
  return sha256FromStream(data.stream() as ReadableStream<Uint8Array>);
}

export async function demoExists(storagePath: string): Promise<{ size: number } | null> {
  const r2 = demosBucket();
  if (r2) {
    const info = await r2Call("PERSISTENCE_ERROR", () => headObject(r2, storagePath));
    return info ? { size: info.size } : null;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const slash = storagePath.lastIndexOf("/");
  const folder = storagePath.slice(0, slash);
  const name = storagePath.slice(slash + 1);
  const { data, error } = await supabaseAdmin.storage.from(DEMO_BUCKET).list(folder, {
    search: name,
    limit: 100,
  });
  if (error) throw new PipelineError("PERSISTENCE_ERROR", error.message);
  const found = data?.find((entry) => entry.name === name);
  if (!found) return null;
  const size = Number((found.metadata as { size?: number } | null)?.size ?? 0);
  return { size };
}

/** "PBDEMS2\0" — the first 8 bytes of every CS2 demo. */
export const CS2_DEMO_MAGIC = new Uint8Array([0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00]);

/**
 * Security Program Phase 6: reads ONLY the first 8 bytes of a stored demo (signed URL valid 60 s,
 * HTTP Range) so a renamed non-demo file is refused before a parser job is queued. Returns null
 * when the bytes cannot be read (the caller then leaves the decision to the worker, which checks
 * the same magic before parsing).
 */
export async function readDemoHeader(
  storagePath: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Uint8Array | null> {
  try {
    const r2 = demosBucket();
    if (r2) return await readRange(r2, storagePath, 0, 8);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin.storage
      .from(DEMO_BUCKET)
      .createSignedUrl(storagePath, 60);
    if (error || !data?.signedUrl) return null;
    const res = await fetchImpl(data.signedUrl, {
      headers: { Range: "bytes=0-7" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok || !res.body) return null;
    // Read just the first chunk (never the whole object), then stop the transfer.
    const reader = res.body.getReader();
    const { value } = await reader.read();
    await reader.cancel().catch(() => undefined);
    return value ? value.slice(0, 8) : null;
  } catch {
    return null;
  }
}

export function hasCs2DemoMagic(header: Uint8Array | null): boolean | null {
  if (!header) return null;
  if (header.length < CS2_DEMO_MAGIC.length) return false;
  return CS2_DEMO_MAGIC.every((b, i) => header[i] === b);
}

export type DemoDeletionOutcome = "DELETE_VERIFIED" | "ALREADY_ABSENT";

export function assertDemoStoragePath(storagePath: string, userId: string, uploadId: string): void {
  if (storagePath !== demoStoragePath(userId, uploadId)) {
    throw new PipelineError("CLEANUP_ERROR", "PATH_OWNERSHIP_MISMATCH");
  }
}

async function copyDemoObject(source: string, destination: string, failure: string): Promise<void> {
  const r2 = demosBucket();
  if (r2) {
    await r2Call("PERSISTENCE_ERROR", () => copyObjectVerified(r2, source, destination));
    return;
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.storage.from(DEMO_BUCKET).copy(source, destination);
  if (error)
    throw new PipelineError(
      "PERSISTENCE_ERROR",
      failure === "DEMO_COPY_FAILED" ? failure : error.message,
    );
}

/** Copies an owned DEM inside private storage and verifies the destination bytes. */
export async function copyDemoVerified(args: {
  sourcePath: string;
  sourceUserId: string;
  sourceUploadId: string;
  destinationPath: string;
  destinationUserId: string;
  destinationUploadId: string;
  expectedSize: number;
  expectedSha256: string;
}): Promise<{
  outcome: "COPIED" | "ALREADY_COPIED";
  sourceSize: number;
  destinationSize: number;
  sourceSha256: string;
  destinationSha256: string;
}> {
  assertDemoStoragePath(args.sourcePath, args.sourceUserId, args.sourceUploadId);
  assertDemoStoragePath(args.destinationPath, args.destinationUserId, args.destinationUploadId);
  if (args.sourcePath === args.destinationPath) {
    throw new PipelineError("PERSISTENCE_ERROR", "COPY_PATH_COLLISION");
  }

  const source = await demoExists(args.sourcePath);
  if (!source || source.size !== args.expectedSize) {
    throw new PipelineError("DEMO_NOT_FOUND", "SOURCE_SIZE_MISMATCH");
  }
  const sourceSha256 = await computeStoredDemoSha256(args.sourcePath);
  assertDemoIntegrity(sourceSha256, args.expectedSha256);
  const existing = await demoExists(args.destinationPath);
  let outcome: "COPIED" | "ALREADY_COPIED" = "ALREADY_COPIED";
  if (!existing) {
    await copyDemoObject(args.sourcePath, args.destinationPath, "PERSISTENCE_ERROR");
    outcome = "COPIED";
  } else if (existing.size !== args.expectedSize) {
    throw new PipelineError("PERSISTENCE_ERROR", "DESTINATION_ALREADY_EXISTS_MISMATCH");
  }

  const destination = await demoExists(args.destinationPath);
  if (!destination || destination.size !== args.expectedSize) {
    throw new PipelineError("PERSISTENCE_ERROR", "COPY_SIZE_NOT_VERIFIED");
  }
  const destinationSha256 = await computeStoredDemoSha256(args.destinationPath);
  assertDemoIntegrity(destinationSha256, args.expectedSha256);
  const preservedSource = await demoExists(args.sourcePath);
  if (!preservedSource || preservedSource.size !== args.expectedSize) {
    throw new PipelineError("PERSISTENCE_ERROR", "SOURCE_NOT_PRESERVED");
  }
  return {
    outcome,
    sourceSize: preservedSource.size,
    destinationSize: destination.size,
    sourceSha256,
    destinationSha256,
  };
}

/**
 * D24: copies an owned DEM to the path of the owner's NEW attempt (same user) without
 * downloading it here. Sizes are verified on both sides; the bytes' SHA-256 is verified by
 * the parser worker against the job's demo_sha256 before any parse (app.py refuses a
 * mismatch), so a wrong copy can never be analysed. The source object is never modified.
 */
export async function copyDemoForNewAttempt(args: {
  userId: string;
  sourcePath: string;
  sourceUploadId: string;
  destinationPath: string;
  destinationUploadId: string;
  expectedSize: number;
}): Promise<"COPIED" | "ALREADY_COPIED"> {
  assertDemoStoragePath(args.sourcePath, args.userId, args.sourceUploadId);
  assertDemoStoragePath(args.destinationPath, args.userId, args.destinationUploadId);
  if (args.sourcePath === args.destinationPath) {
    throw new PipelineError("PERSISTENCE_ERROR", "COPY_PATH_COLLISION");
  }
  const source = await demoExists(args.sourcePath);
  if (!source) throw new PipelineError("DEMO_NOT_FOUND", "SOURCE_MISSING");
  if (source.size !== args.expectedSize) {
    throw new PipelineError("DEMO_NOT_FOUND", "SOURCE_SIZE_MISMATCH");
  }
  const existing = await demoExists(args.destinationPath);
  let outcome: "COPIED" | "ALREADY_COPIED" = "ALREADY_COPIED";
  if (!existing) {
    await copyDemoObject(args.sourcePath, args.destinationPath, "DEMO_COPY_FAILED");
    outcome = "COPIED";
  }
  const destination = await demoExists(args.destinationPath);
  if (!destination || destination.size !== args.expectedSize) {
    throw new PipelineError("PERSISTENCE_ERROR", "COPY_SIZE_NOT_VERIFIED");
  }
  return outcome;
}

/** Removes only an owned temporary DEM and proves physical absence afterwards. */
export async function deleteDemoVerified(
  storagePath: string,
  userId: string,
  uploadId: string,
): Promise<DemoDeletionOutcome> {
  assertDemoStoragePath(storagePath, userId, uploadId);
  const r2 = demosBucket();
  if (r2) return r2Call("CLEANUP_ERROR", () => deleteObjectVerified(r2, storagePath));
  const before = await demoExists(storagePath);
  if (!before) return "ALREADY_ABSENT";
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { error } = await supabaseAdmin.storage.from(DEMO_BUCKET).remove([storagePath]);
  if (error) throw new PipelineError("CLEANUP_ERROR", error.message);
  const after = await demoExists(storagePath);
  if (after) throw new PipelineError("CLEANUP_ERROR", "DELETE_NOT_VERIFIED");
  return "DELETE_VERIFIED";
}

/**
 * Incremental SHA-256 over a byte stream.
 *
 * Demos can reach 1.5 GB, so the file is NEVER materialised in memory:
 * `crypto.subtle.digest` (which requires the whole buffer) is deliberately not
 * used. Chunks are hashed as they arrive and discarded.
 */
export async function sha256FromStream(stream: ReadableStream<Uint8Array>): Promise<string> {
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256");
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) hash.update(value);
    }
  } finally {
    reader.releaseLock();
  }
  return hash.digest("hex");
}

/**
 * Recomputes SHA-256 over the STORED bytes by streaming the private object
 * through a short-lived signed URL.
 *
 * The client-supplied hash is only an idempotency key; integrity is verified
 * server-side from the file actually present in the private bucket.
 */
export async function computeStoredDemoSha256(storagePath: string): Promise<string> {
  const r2 = demosBucket();
  if (r2) {
    const obj = await r2Call("DEMO_NOT_FOUND", () => readStream(r2, storagePath));
    if (!obj) throw new PipelineError("DEMO_NOT_FOUND", "download failed (404)");
    return sha256FromStream(obj.stream);
  }
  const signedUrl = await createDemoSignedUrl(storagePath);
  const response = await fetch(signedUrl);
  if (!response.ok || !response.body) {
    throw new PipelineError("DEMO_NOT_FOUND", `download failed (${response.status})`);
  }
  return sha256FromStream(response.body as ReadableStream<Uint8Array>);
}

/**
 * Verifies the stored bytes against the hash declared at submission time.
 * A mismatch is permanent corruption, never a transient failure.
 */
export function assertDemoIntegrity(storedSha256: string, declaredSha256: string | null): void {
  if (!declaredSha256) return;
  if (storedSha256.toLowerCase() !== declaredSha256.toLowerCase()) {
    throw new PipelineError("CORRUPTED_DEMO", "sha256 mismatch between upload and stored demo");
  }
}
