/**
 * W3 — media objects (avatars, team media) on R2 when running on the Worker.
 *
 * Keys keep the Supabase layout prefixed by the old bucket name, in the MEDIA bucket:
 *   avatars/{user_id}/avatar.webp, team-media/{...}
 * Reads are served by the gateway through short-lived signed URLs (GET only, image types only);
 * writes and deletions happen only in server functions, which keep the ownership rules of the old
 * Storage policies (avatars: owner writes `{uid}/avatar.webp`; owner or master admin reads).
 */
import { r2Bucket } from "./bindings.server";
import { deleteObjectVerified, putObject, type ObjectInfo } from "./objectStore.server";
import type { R2BucketLike } from "./r2Types";
import { signedObjectUrl } from "./signedUrls.server";

export type MediaBucket = "avatars" | "team-media";
export const MEDIA_SIGNED_URL_SECONDS = 15 * 60;
export const MEDIA_IMAGE_TYPES = ["image/webp", "image/png", "image/jpeg"] as const;

export function mediaKey(bucket: MediaBucket, path: string): string {
  return `${bucket}/${path}`;
}

function media(): R2BucketLike {
  const b = r2Bucket("MEDIA");
  if (!b) throw new Error("MEDIA_BUCKET_NOT_BOUND");
  return b;
}

/** Checks the first bytes against the declared image type (no SVG/HTML can be stored as media). */
export function imageMagicMatches(bytes: Uint8Array, contentType: string): boolean {
  const b = bytes;
  if (contentType === "image/png")
    return b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (contentType === "image/jpeg")
    return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (contentType === "image/webp")
    return (
      b.length > 12 &&
      String.fromCharCode(b[0]!, b[1]!, b[2]!, b[3]!) === "RIFF" &&
      String.fromCharCode(b[8]!, b[9]!, b[10]!, b[11]!) === "WEBP"
    );
  return false;
}

export async function putMedia(
  bucket: MediaBucket,
  path: string,
  bytes: Uint8Array,
  contentType: string,
  maxBytes: number,
): Promise<ObjectInfo> {
  if (!(MEDIA_IMAGE_TYPES as readonly string[]).includes(contentType))
    throw new Error("MEDIA_TYPE");
  if (!imageMagicMatches(bytes, contentType)) throw new Error("MEDIA_TYPE");
  return putObject(media(), mediaKey(bucket, path), bytes, { contentType, maxBytes });
}

export async function removeMedia(bucket: MediaBucket, paths: string[]): Promise<number> {
  let removed = 0;
  for (const path of paths) {
    if ((await deleteObjectVerified(media(), mediaKey(bucket, path))) === "DELETE_VERIFIED")
      removed += 1;
  }
  return removed;
}

/** Keys under `{bucket}/{prefix}` (prefix must end with "/"); paginated. */
export async function listMedia(bucket: MediaBucket, prefix: string): Promise<string[]> {
  if (!prefix.endsWith("/") || prefix.startsWith("/") || prefix.includes(".."))
    throw new Error("MEDIA_PREFIX");
  const b = media();
  const out: string[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 100; i += 1) {
    const page = await b.list({ prefix: mediaKey(bucket, prefix), ...(cursor ? { cursor } : {}) });
    for (const o of page.objects) out.push(o.key.slice(bucket.length + 1));
    if (!page.truncated) return out;
    cursor = page.cursor;
  }
  throw new Error("MEDIA_LIST_TOO_LARGE");
}

export async function signedMediaUrl(
  bucket: MediaBucket,
  path: string,
  ttlSeconds = MEDIA_SIGNED_URL_SECONDS,
): Promise<string | null> {
  try {
    return await signedObjectUrl({
      method: "GET",
      bucket: "media",
      key: mediaKey(bucket, path),
      ttlSeconds,
    });
  } catch {
    return null;
  }
}
