/**
 * W3 — browser side of the chunked R2 demo upload (Worker runtime only; Lovable keeps TUS).
 * Parts are sent in order; a failed part is retried up to MAX_PART_ATTEMPTS times with backoff (network
 * drop, transient 5xx). Permanent refusals (not a CS2 demo, upload no longer pending, path not owned)
 * stop at once. Abort cancels the multipart upload server-side.
 */
import type { ResumableUploadOptions } from "@/lib/pipeline/resumableUpload";

export const MAX_PART_ATTEMPTS = 4;
/**
 * W3 (16/12 real test): a part request that never answered left the 385.6 MB upload "loading" with no
 * error and no retry. Every call now has a deadline; an expired part is retried like a network drop.
 * 8 MiB within 120 s still fits a ~0.6 Mbit/s uplink.
 */
export const PART_TIMEOUT_MS = 120_000;
export const CONTROL_TIMEOUT_MS = 45_000;
export const CONTROL_ATTEMPTS = 3;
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

const TIMEOUT = Symbol("timeout");

/** Resolves with the call's result, `TIMEOUT` after `ms`, or rejects with AbortError on abort. */
function deadline<T>(
  work: Promise<T>,
  ms: number,
  signal?: AbortSignal,
): Promise<T | typeof TIMEOUT> {
  return new Promise<T | typeof TIMEOUT>((resolve, reject) => {
    const onAbort = () => finish(() => reject(new DOMException("Upload aborted", "AbortError")));
    const timer = setTimeout(() => finish(() => resolve(TIMEOUT)), ms);
    let settled = false;
    function finish(action: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      action();
    }
    if (signal?.aborted) return onAbort();
    signal?.addEventListener("abort", onAbort, { once: true });
    work.then(
      (value) => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    );
  });
}

export async function uploadDemoToR2(
  file: Blob,
  storagePath: string,
  options: ResumableUploadOptions,
  deps: R2UploadDeps,
): Promise<void> {
  aborted(options.signal);
  type Started = Awaited<ReturnType<R2UploadDeps["start"]>>;
  let started: Started | null = null;
  let startError = "UPLOAD_START_FAILED";
  for (let attempt = 1; attempt <= CONTROL_ATTEMPTS && !started; attempt += 1) {
    const r = await deadline(
      deps.start({ data: { storagePath } }).catch(() => ({ ok: false, error: "NETWORK" }) as Fail),
      CONTROL_TIMEOUT_MS,
      options.signal,
    );
    if (r === TIMEOUT) startError = "UPLOAD_TIMEOUT";
    else if (r.ok) started = r;
    else {
      startError = r.error ?? "UPLOAD_START_FAILED";
      if (PERMANENT.has(startError)) break;
    }
    if (!started && attempt < CONTROL_ATTEMPTS) await deps.sleep(1000 * 2 ** (attempt - 1));
  }
  // A multipart opened by a start whose answer was lost is aborted by the bucket lifecycle (1 day).
  if (!started || !started.ok) throw new R2UploadError(startError);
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
        const answer = await deadline(
          deps.part({ data: form }).catch(() => ({ ok: false, error: "NETWORK" }) as Fail),
          PART_TIMEOUT_MS,
          options.signal,
        );
        // Re-sending a part number replaces it in R2, so a late answer to an expired call is harmless.
        const r: Awaited<ReturnType<R2UploadDeps["part"]>> =
          answer === TIMEOUT ? { ok: false, error: "UPLOAD_TIMEOUT" } : answer;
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
    let completeError = "UPLOAD_COMPLETE_FAILED";
    let completed = false;
    // Completion is idempotent on the server (an object already at the right size counts as done).
    for (let attempt = 1; attempt <= CONTROL_ATTEMPTS && !completed; attempt += 1) {
      aborted(options.signal);
      const fin = await deadline(
        deps
          .complete({ data: { storagePath, mpuId, parts: done } })
          .catch(() => ({ ok: false, error: "NETWORK" }) as Fail),
        CONTROL_TIMEOUT_MS,
        options.signal,
      );
      if (fin === TIMEOUT) completeError = "UPLOAD_TIMEOUT";
      else if (fin.ok) completed = true;
      else {
        completeError = fin.error ?? "UPLOAD_COMPLETE_FAILED";
        if (PERMANENT.has(completeError)) break;
      }
      if (!completed && attempt < CONTROL_ATTEMPTS) await deps.sleep(1000 * 2 ** (attempt - 1));
    }
    if (!completed) throw new R2UploadError(completeError);
  } catch (error) {
    // Bounded too: a hung abort must not hold the error the user is waiting for.
    await deadline(
      deps.abort({ data: { storagePath, mpuId } }).catch(() => undefined),
      CONTROL_TIMEOUT_MS,
    ).catch(() => undefined);
    throw error;
  }
}
