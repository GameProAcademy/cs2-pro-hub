/**
 * W3 — browser side of the chunked R2 demo upload (Worker runtime only; Lovable keeps TUS).
 * Parts are sent in order; a failed part is retried up to MAX_PART_ATTEMPTS times with backoff (network
 * drop, transient 5xx). Permanent refusals (not a CS2 demo, upload no longer pending, path not owned)
 * stop at once. Abort cancels the multipart upload server-side.
 */
import type { ResumableUploadOptions } from "@/lib/pipeline/resumableUpload";

export const MAX_PART_ATTEMPTS = 4;
const PERMANENT = new Set([
  "INVALID_DEMO_FORMAT",
  "UPLOAD_NOT_PENDING",
  "UPLOAD_PATH_NOT_OWNED",
  "UPLOAD_NOT_FOUND",
  "UPLOAD_PART_SIZE",
  "UPLOAD_PART_NUMBER",
]);

type Fail = { ok: false; error?: string };
export interface R2UploadDeps {
  start(i: {
    data: { storagePath: string };
  }): Promise<
    | { ok: true; complete: true }
    | { ok: true; complete: false; mpuId: string; partSize: number; parts: number }
    | Fail
  >;
  part(i: { data: FormData }): Promise<{ ok: true; partNumber: number; etag: string } | Fail>;
  complete(i: {
    data: { storagePath: string; mpuId: string; parts: { partNumber: number; etag: string }[] };
  }): Promise<{ ok: true; size: number } | Fail>;
  abort(i: { data: { storagePath: string; mpuId: string } }): Promise<unknown>;
  sleep(ms: number): Promise<void>;
}

export class R2UploadError extends Error {
  constructor(readonly code: string) {
    super(code === "INVALID_DEMO_FORMAT" ? "INVALID_DEMO_FORMAT" : `STORAGE_ERROR: ${code}`);
    this.name = "R2UploadError";
  }
}

function aborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException("Upload aborted", "AbortError");
}

export async function uploadDemoToR2(
  file: Blob,
  storagePath: string,
  options: ResumableUploadOptions,
  deps: R2UploadDeps,
): Promise<void> {
  aborted(options.signal);
  const started = await deps.start({ data: { storagePath } });
  if (!started.ok) throw new R2UploadError(started.error ?? "UPLOAD_START_FAILED");
  if (started.complete) {
    options.onProgress?.({ bytesSent: file.size, bytesTotal: file.size });
    return;
  }
  const { mpuId, partSize, parts: total } = started;
  const done: { partNumber: number; etag: string }[] = [];
  try {
    for (let n = 1; n <= total; n += 1) {
      const chunk = file.slice((n - 1) * partSize, Math.min(n * partSize, file.size));
      let lastError = "UPLOAD_PART_FAILED";
      let sent = false;
      for (let attempt = 1; attempt <= MAX_PART_ATTEMPTS && !sent; attempt += 1) {
        aborted(options.signal);
        const form = new FormData();
        form.set("storagePath", storagePath);
        form.set("mpuId", mpuId);
        form.set("partNumber", String(n));
        form.set("chunk", chunk, "part.bin");
        const r = await deps
          .part({ data: form })
          .catch(() => ({ ok: false, error: "NETWORK" }) as Fail);
        if (r.ok) {
          done.push({ partNumber: r.partNumber, etag: r.etag });
          sent = true;
          break;
        }
        lastError = r.error ?? "UPLOAD_PART_FAILED";
        if (PERMANENT.has(lastError)) throw new R2UploadError(lastError);
        if (attempt < MAX_PART_ATTEMPTS) await deps.sleep(1000 * 2 ** (attempt - 1));
      }
      if (!sent) throw new R2UploadError(lastError);
      options.onProgress?.({ bytesSent: Math.min(n * partSize, file.size), bytesTotal: file.size });
    }
    aborted(options.signal);
    const fin = await deps.complete({ data: { storagePath, mpuId, parts: done } });
    if (!fin.ok) throw new R2UploadError(fin.error ?? "UPLOAD_COMPLETE_FAILED");
  } catch (error) {
    await deps.abort({ data: { storagePath, mpuId } }).catch(() => undefined);
    throw error;
  }
}
