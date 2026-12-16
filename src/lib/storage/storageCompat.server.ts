/**
 * W3 — one switch for the Storage call sites that are not the demo pipeline (avatars, team media,
 * account deletion, retention). On the Worker (bindings published) the objects live in R2; in
 * Lovable the original Supabase Storage call runs unchanged. Return shapes mirror supabase-js
 * (`{ data, error }`) so call sites change by one line.
 *
 * Bucket → R2 mapping (old layout kept, so keys stay readable):
 *   demos            → DEMOS     "{path}"
 *   avatars          → MEDIA     "avatars/{path}"
 *   team-media       → MEDIA     "team-media/{path}"
 *   cs2-raw-evidence → EVIDENCE  "cs2-raw-evidence/{path}"
 */
import { objectBackend, r2Bucket, type R2BindingName } from "./bindings.server";
import { deleteObjectVerified, headObject, putObject } from "./objectStore.server";
import { imageMagicMatches, MEDIA_IMAGE_TYPES } from "./media.server";
import type { R2BucketLike } from "./r2Types";
import { signedObjectUrl } from "./signedUrls.server";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
type Result<T> = { data: T | null; error: { message: string } | null };

const R2_LOCATION: Record<string, { binding: R2BindingName; prefix: string }> = {
  demos: { binding: "DEMOS", prefix: "" },
  avatars: { binding: "MEDIA", prefix: "avatars/" },
  "team-media": { binding: "MEDIA", prefix: "team-media/" },
  "cs2-raw-evidence": { binding: "EVIDENCE", prefix: "cs2-raw-evidence/" },
};
const MEDIA_BUCKETS = new Set(["avatars", "team-media"]);

function r2(bucket: string): { b: R2BucketLike; prefix: string } | null {
  if (objectBackend() !== "r2") return null;
  const loc = R2_LOCATION[bucket];
  if (!loc) throw new Error(`STORAGE_BUCKET_NOT_MAPPED:${bucket}`);
  const b = r2Bucket(loc.binding);
  if (!b) throw new Error("STORAGE_BUCKET_NOT_BOUND");
  return { b, prefix: loc.prefix };
}

function fail<T>(message: string): Result<T> {
  return { data: null, error: { message } };
}

/** Short-lived URL an <img> can load. R2: media only (signed, GET-only, via the gateway). */
export async function compatSignedUrl(
  db: Db,
  bucket: string,
  path: string,
  ttlSeconds: number,
): Promise<Result<{ signedUrl: string }>> {
  const loc = r2(bucket);
  if (!loc) return db.storage.from(bucket).createSignedUrl(path, ttlSeconds);
  if (!MEDIA_BUCKETS.has(bucket)) return fail("SIGNED_URL_NOT_ALLOWED");
  try {
    const signedUrl = await signedObjectUrl({
      method: "GET",
      bucket: "media",
      key: `${loc.prefix}${path}`,
      ttlSeconds: Math.min(ttlSeconds, 15 * 60),
    });
    return { data: { signedUrl }, error: null };
  } catch {
    return fail("SIGNED_URL_UNAVAILABLE");
  }
}

/** Server-side upload of a media image (team media). `upsert:false` refuses an existing key. */
export async function compatUploadImage(
  db: Db,
  bucket: string,
  path: string,
  bytes: Uint8Array,
  options: { contentType: string; upsert: boolean; maxBytes: number },
): Promise<Result<{ path: string }>> {
  const loc = r2(bucket);
  if (!loc)
    return db.storage
      .from(bucket)
      .upload(path, bytes, { contentType: options.contentType, upsert: options.upsert });
  if (!MEDIA_BUCKETS.has(bucket)) return fail("UPLOAD_NOT_ALLOWED");
  if (!(MEDIA_IMAGE_TYPES as readonly string[]).includes(options.contentType))
    return fail("MEDIA_TYPE");
  if (!imageMagicMatches(bytes, options.contentType)) return fail("MEDIA_TYPE");
  const key = `${loc.prefix}${path}`;
  try {
    if (!options.upsert && (await headObject(loc.b, key)))
      return fail("The resource already exists");
    await putObject(loc.b, key, bytes, {
      contentType: options.contentType,
      maxBytes: options.maxBytes,
    });
    return { data: { path }, error: null };
  } catch (e) {
    return fail(e instanceof Error ? e.message : "UPLOAD_FAILED");
  }
}

/** Downloads one object as a Blob (RAW manifests/chunks are small). R2: any mapped bucket. */
export async function compatDownload(db: Db, bucket: string, path: string): Promise<Result<Blob>> {
  const loc = r2(bucket);
  if (!loc) return db.storage.from(bucket).download(path);
  try {
    const obj = await loc.b.get(`${loc.prefix}${path}`);
    if (!obj) return fail("Object not found");
    return { data: new Blob([await obj.arrayBuffer()]), error: null };
  } catch (e) {
    return fail(e instanceof Error ? e.message : "DOWNLOAD_FAILED");
  }
}

export async function compatRemove(
  db: Db,
  bucket: string,
  paths: string[],
): Promise<Result<unknown[]>> {
  const loc = r2(bucket);
  if (!loc) return db.storage.from(bucket).remove(paths);
  try {
    for (const p of paths) await deleteObjectVerified(loc.b, `${loc.prefix}${p}`);
    return { data: paths, error: null };
  } catch (e) {
    return fail(e instanceof Error ? e.message : "REMOVE_FAILED");
  }
}

/**
 * Deletes every object under `{bucket}/{prefix}/` (account deletion). R2: paginated list + verified
 * delete; returns null in Lovable so the caller keeps its Supabase walk.
 */
export async function compatRemovePrefixR2(bucket: string, prefix: string): Promise<number | null> {
  const loc = r2(bucket);
  if (!loc) return null;
  if (!prefix || prefix.includes("..") || prefix.startsWith("/")) throw new Error("STORAGE_PREFIX");
  const full = `${loc.prefix}${prefix.replace(/\/+$/, "")}/`;
  let removed = 0;
  for (let i = 0; i < 1000; i += 1) {
    const page = await loc.b.list({ prefix: full, limit: 1000 });
    if (page.objects.length === 0) return removed;
    for (const o of page.objects) {
      if ((await deleteObjectVerified(loc.b, o.key)) === "DELETE_VERIFIED") removed += 1;
    }
  }
  throw new Error("STORAGE_PREFIX_TOO_LARGE");
}
