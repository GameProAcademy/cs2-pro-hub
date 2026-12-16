/** In-memory R2 bucket for tests (same contract as the subset in r2Types.ts). */
import type {
  R2BucketLike,
  R2MultipartUploadLike,
  R2ObjectBodyLike,
  R2ObjectLike,
  R2UploadedPartLike,
} from "../r2Types";

type Stored = { bytes: Uint8Array; meta: Omit<R2ObjectLike, "key" | "size" | "etag"> };

async function toBytes(
  value: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array | string,
): Promise<Uint8Array> {
  if (typeof value === "string") return new TextEncoder().encode(value);
  if (value instanceof Uint8Array) return value.slice();
  if (value instanceof ArrayBuffer) return new Uint8Array(value.slice(0));
  const chunks: Uint8Array[] = [];
  const reader = value.getReader();
  for (;;) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    chunks.push(chunk);
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export class FakeR2 implements R2BucketLike {
  readonly objects = new Map<string, Stored>();
  readonly uploads = new Map<string, { key: string; parts: Map<number, Uint8Array> }>();
  failNextPut = false;
  deleteIsNoop = false;
  private seq = 0;

  private info(key: string, s: Stored): R2ObjectLike {
    return { key, size: s.bytes.length, etag: `e${s.bytes.length}-${key.length}`, ...s.meta };
  }

  async head(key: string): Promise<R2ObjectLike | null> {
    const s = this.objects.get(key);
    return s ? this.info(key, s) : null;
  }

  async get(
    key: string,
    options?: { range?: { offset: number; length?: number } },
  ): Promise<R2ObjectBodyLike | null> {
    const s = this.objects.get(key);
    if (!s) return null;
    const start = options?.range?.offset ?? 0;
    const end = options?.range?.length !== undefined ? start + options.range.length : undefined;
    const bytes = s.bytes.slice(start, end);
    return {
      ...this.info(key, s),
      body: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(bytes);
          c.close();
        },
      }),
      arrayBuffer: async () =>
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
    };
  }

  async put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> },
  ): Promise<R2ObjectLike | null> {
    if (this.failNextPut) {
      this.failNextPut = false;
      throw new Error("simulated R2 write failure");
    }
    const bytes = await toBytes(value);
    const stored: Stored = {
      bytes,
      meta: {
        ...(options?.httpMetadata ? { httpMetadata: options.httpMetadata } : {}),
        ...(options?.customMetadata ? { customMetadata: options.customMetadata } : {}),
      },
    };
    this.objects.set(key, stored);
    return this.info(key, stored);
  }

  async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
    const limit = options?.limit ?? 1000;
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(options?.prefix ?? "")).sort();
    const start = options?.cursor ? Number(options.cursor) : 0;
    const slice = keys.slice(start, start + limit);
    const truncated = start + limit < keys.length;
    return {
      objects: await Promise.all(slice.map(async (k) => (await this.head(k))!)),
      truncated,
      ...(truncated ? { cursor: String(start + limit) } : {}),
    };
  }

  async delete(keys: string | string[]): Promise<void> {
    if (this.deleteIsNoop) return;
    for (const k of Array.isArray(keys) ? keys : [keys]) this.objects.delete(k);
  }

  async createMultipartUpload(key: string): Promise<R2MultipartUploadLike> {
    const uploadId = `mpu-${++this.seq}`;
    this.uploads.set(uploadId, { key, parts: new Map() });
    return this.resumeMultipartUpload(key, uploadId);
  }

  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUploadLike {
    return {
      key,
      uploadId,
      uploadPart: async (partNumber, value): Promise<R2UploadedPartLike> => {
        const u = this.uploads.get(uploadId);
        if (!u || u.key !== key) throw new Error("NoSuchUpload");
        u.parts.set(partNumber, await toBytes(value));
        return { partNumber, etag: `p${partNumber}` };
      },
      complete: async (parts): Promise<R2ObjectLike> => {
        const u = this.uploads.get(uploadId);
        if (!u || u.key !== key) throw new Error("NoSuchUpload");
        const ordered = [...parts].sort((a, b) => a.partNumber - b.partNumber);
        const chunks = ordered.map((p) => {
          const c = u.parts.get(p.partNumber);
          if (!c) throw new Error("InvalidPart");
          return c;
        });
        const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
        let o = 0;
        for (const c of chunks) {
          out.set(c, o);
          o += c.length;
        }
        this.uploads.delete(uploadId);
        const stored: Stored = { bytes: out, meta: {} };
        this.objects.set(key, stored);
        return this.info(key, stored);
      },
      abort: async () => {
        this.uploads.delete(uploadId);
      },
    };
  }
}
