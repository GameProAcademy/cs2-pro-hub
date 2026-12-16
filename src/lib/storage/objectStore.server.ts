/**
 * W3 — R2 object primitives used by the app once it runs on the Worker (`objectBackend() === "r2"`).
 *
 * Rules: keys are relative, never contain `..`, `//`, a leading `/` or control characters; demos are
 * streamed (never buffered whole); deletion is proven by a `head` afterwards; copies are verified by
 * size. Callers keep their own ownership checks (e.g. `assertDemoStoragePath`).
 */
import type { R2BucketLike } from "./r2Types";

export class ObjectStoreError extends Error {
  constructor(
    readonly code:
      | "INVALID_KEY"
      | "NOT_FOUND"
      | "WRITE_FAILED"
      | "DELETE_NOT_VERIFIED"
      | "COPY_NOT_VERIFIED"
      | "TOO_LARGE",
    message?: string,
  ) {
    super(message ? `${code}: ${message}` : code);
    this.name = "ObjectStoreError";
  }
}

const MAX_KEY_LENGTH = 1024;

export function assertObjectKey(key: string): void {
  if (
    typeof key !== "string" ||
    key.length === 0 ||
    key.length > MAX_KEY_LENGTH ||
    key.startsWith("/") ||
    key.endsWith("/") ||
    key.includes("//") ||
    key.split("/").some((part) => part === "." || part === "..") ||
    // eslint-disable-next-line no-control-regex
    /[\u0000-\u001f\u007f\\]/.test(key)
  ) {
    throw new ObjectStoreError("INVALID_KEY");
  }
}

export interface ObjectInfo {
  size: number;
  etag: string;
  contentType: string | null;
  metadata: Record<string, string>;
}

export async function headObject(bucket: R2BucketLike, key: string): Promise<ObjectInfo | null> {
  assertObjectKey(key);
  const obj = await bucket.head(key);
  if (!obj) return null;
  return {
    size: obj.size,
    etag: obj.etag,
    contentType: obj.httpMetadata?.contentType ?? null,
    metadata: obj.customMetadata ?? {},
  };
}

/** Reads `length` bytes from `offset` (e.g. the 8-byte demo magic). Null when absent. */
export async function readRange(
  bucket: R2BucketLike,
  key: string,
  offset: number,
  length: number,
): Promise<Uint8Array | null> {
  assertObjectKey(key);
  const obj = await bucket.get(key, { range: { offset, length } });
  if (!obj) return null;
  return new Uint8Array(await obj.arrayBuffer());
}

export async function readStream(
  bucket: R2BucketLike,
  key: string,
): Promise<{ stream: ReadableStream<Uint8Array>; size: number } | null> {
  assertObjectKey(key);
  const obj = await bucket.get(key);
  if (!obj) return null;
  return { stream: obj.body, size: obj.size };
}

export async function readText(bucket: R2BucketLike, key: string): Promise<string | null> {
  assertObjectKey(key);
  const obj = await bucket.get(key);
  if (!obj) return null;
  return new TextDecoder().decode(await obj.arrayBuffer());
}

export async function putObject(
  bucket: R2BucketLike,
  key: string,
  body: ArrayBuffer | Uint8Array | string,
  options: { contentType?: string; metadata?: Record<string, string>; maxBytes?: number } = {},
): Promise<ObjectInfo> {
  assertObjectKey(key);
  const size =
    typeof body === "string" ? new TextEncoder().encode(body).byteLength : body.byteLength;
  if (options.maxBytes !== undefined && size > options.maxBytes) {
    throw new ObjectStoreError("TOO_LARGE");
  }
  const written = await bucket.put(key, body, {
    ...(options.contentType ? { httpMetadata: { contentType: options.contentType } } : {}),
    ...(options.metadata ? { customMetadata: options.metadata } : {}),
  });
  if (!written) throw new ObjectStoreError("WRITE_FAILED");
  const check = await headObject(bucket, key);
  if (!check || check.size !== size)
    throw new ObjectStoreError("WRITE_FAILED", "SIZE_NOT_VERIFIED");
  return check;
}

/** Deletes and proves absence. Idempotent: an absent object is reported, not an error. */
export async function deleteObjectVerified(
  bucket: R2BucketLike,
  key: string,
): Promise<"DELETE_VERIFIED" | "ALREADY_ABSENT"> {
  assertObjectKey(key);
  if (!(await bucket.head(key))) return "ALREADY_ABSENT";
  await bucket.delete(key);
  if (await bucket.head(key)) throw new ObjectStoreError("DELETE_NOT_VERIFIED");
  return "DELETE_VERIFIED";
}

/**
 * Server-side copy inside one bucket (R2 bindings have no copy call): streams source → destination
 * with a fixed length, then verifies the destination size. The source is never modified.
 */
export async function copyObjectVerified(
  bucket: R2BucketLike,
  sourceKey: string,
  destinationKey: string,
): Promise<{ size: number }> {
  assertObjectKey(sourceKey);
  assertObjectKey(destinationKey);
  if (sourceKey === destinationKey)
    throw new ObjectStoreError("INVALID_KEY", "COPY_PATH_COLLISION");
  const source = await bucket.get(sourceKey);
  if (!source) throw new ObjectStoreError("NOT_FOUND");
  const size = source.size;
  const Fixed = (globalThis as { FixedLengthStream?: new (n: number) => TransformStream })
    .FixedLengthStream;
  const body = Fixed
    ? source.body.pipeThrough(new Fixed(size) as TransformStream<Uint8Array, Uint8Array>)
    : source.body;
  const written = await bucket.put(destinationKey, body, {
    ...(source.httpMetadata ? { httpMetadata: source.httpMetadata } : {}),
    ...(source.customMetadata ? { customMetadata: source.customMetadata } : {}),
  });
  if (!written) throw new ObjectStoreError("WRITE_FAILED");
  const check = await bucket.head(destinationKey);
  if (!check || check.size !== size) throw new ObjectStoreError("COPY_NOT_VERIFIED");
  return { size };
}
