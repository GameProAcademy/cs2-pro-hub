/**
 * Infra migration (2026-12-15): one-way copy of non-demo Storage objects to Cloudflare R2 through
 * the private `gamepro-r2-gateway` Worker, plus the hand-off of the Lovable database export to the
 * migration runner (a short-lived signed URL, never the file contents and never logged).
 *
 * Invariants (tested in src/lib/__tests__/r2Transfer.test.ts):
 * - demo files are refused before any download (`.dem`, buckets `demos` / `r5-forensic-staging`);
 * - an item is finished as done only with the SHA-256 that the gateway verified on its side;
 * - failures release the claim with a short error code (no URLs, tokens or bodies in errors);
 * - nothing here deletes or rewrites a Storage object.
 */

export const R2_TRANSFER_BATCH = 8;
export const R2_TRANSFER_CLAIM_SECONDS = 240;
export const EXPORT_HANDOFF_TTL_SECONDS = 900;

const DEMO_BUCKETS = new Set(["demos", "r5-forensic-staging"]);
const EXPORT_BUCKET = /^database_export_[0-9_]+$/;

export interface TransferItem {
  id: number;
  source_bucket: string;
  source_name: string;
  dest: "evidence";
  dest_key: string;
}

export interface TransferConfig {
  gateway_url: string;
  tokens: Record<string, string>;
}

export interface TransferDb {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
  storage: {
    from(bucket: string): {
      download(path: string): PromiseLike<{ data: Blob | null; error: unknown }>;
      createSignedUrl(
        path: string,
        expiresIn: number,
      ): PromiseLike<{ data: { signedUrl: string } | null; error: unknown }>;
      list(
        prefix: string,
        options: { search: string; limit: number },
      ): PromiseLike<{
        data: Array<{ name: string; metadata?: { size?: number } | null }> | null;
        error: unknown;
      }>;
    };
  };
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export function isDemoLike(bucket: string, name: string): boolean {
  return DEMO_BUCKETS.has(bucket) || name.toLowerCase().endsWith(".dem");
}

export function encodeKey(key: string): string {
  if (!key || key.includes("..") || key.startsWith("/")) throw new Error("BAD_KEY");
  return key.split("/").map(encodeURIComponent).join("/");
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function loadConfig(db: TransferDb): Promise<TransferConfig> {
  const { data, error } = await db.rpc("r2_transfer_config_get");
  const cfg = data as TransferConfig | null;
  if (error || !cfg?.gateway_url || !cfg.tokens) throw new Error("CONFIG_MISSING");
  if (!/^https:\/\//.test(cfg.gateway_url)) throw new Error("CONFIG_INVALID");
  return cfg;
}

async function putToGateway(
  fetchImpl: FetchLike,
  cfg: TransferConfig,
  dest: string,
  key: string,
  bytes: Uint8Array<ArrayBuffer>,
  sha: string,
): Promise<"ok" | string> {
  const token = cfg.tokens[dest];
  if (!token) return "TOKEN_MISSING";
  const res = await fetchImpl(`${cfg.gateway_url}/v1/${dest}/${encodeKey(key)}`, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`,
      "x-sha256": sha,
      "content-type": "application/octet-stream",
    },
    body: bytes,
  });
  if (res.status !== 201 && res.status !== 200) return `GATEWAY_${res.status}`;
  const body = (await res.json().catch(() => null)) as {
    sha256?: string;
    verified?: boolean;
  } | null;
  if (body?.verified !== true || body.sha256 !== sha) return "GATEWAY_UNVERIFIED";
  return "ok";
}

export interface CopySummary {
  claimed: number;
  done: number;
  failed: number;
  refusedDemo: number;
}

export async function copyEvidenceBatch(
  db: TransferDb,
  fetchImpl: FetchLike,
  limit = R2_TRANSFER_BATCH,
): Promise<CopySummary> {
  const cfg = await loadConfig(db);
  const { data, error } = await db.rpc("r2_transfer_claim", {
    _limit: limit,
    _claim_seconds: R2_TRANSFER_CLAIM_SECONDS,
  });
  if (error) throw new Error("CLAIM_FAILED");
  const claim = data as { claim_token: string; items: TransferItem[] } | null;
  const items = claim?.items ?? [];
  const summary: CopySummary = { claimed: items.length, done: 0, failed: 0, refusedDemo: 0 };

  for (const item of items) {
    const finish = (ok: boolean, bytes: number | null, sha: string | null, err: string | null) =>
      db.rpc("r2_transfer_finish", {
        _id: item.id,
        _claim_token: claim!.claim_token,
        _ok: ok,
        _source_bytes: bytes,
        _sha256: sha,
        _error: err,
      });
    if (
      isDemoLike(item.source_bucket, item.source_name) ||
      item.dest_key.toLowerCase().endsWith(".dem")
    ) {
      summary.refusedDemo += 1;
      summary.failed += 1;
      await finish(false, null, null, "DEMO_REFUSED");
      continue;
    }
    try {
      const dl = await db.storage.from(item.source_bucket).download(item.source_name);
      if (dl.error || !dl.data) {
        summary.failed += 1;
        await finish(false, null, null, "DOWNLOAD_FAILED");
        continue;
      }
      const bytes = new Uint8Array(await dl.data.arrayBuffer());
      const sha = await sha256Hex(bytes);
      const put = await putToGateway(fetchImpl, cfg, item.dest, item.dest_key, bytes, sha);
      if (put !== "ok") {
        summary.failed += 1;
        await finish(false, bytes.byteLength, null, put);
        continue;
      }
      const fin = await finish(true, bytes.byteLength, sha, null);
      if (fin.error || fin.data !== true) {
        summary.failed += 1;
        continue;
      }
      summary.done += 1;
    } catch (e) {
      summary.failed += 1;
      await finish(false, null, null, e instanceof Error ? e.message.slice(0, 60) : "ERROR");
    }
  }
  return summary;
}

export interface HandoffSummary {
  key: string;
  sourceBytes: number;
}

/**
 * Publishes a hand-off document for the migration runner: a signed URL (TTL 15 min) to ONE
 * database export object. Only `database_export_*` buckets are accepted. The document lives in
 * the private backups bucket under `migration/handoff/`; the URL is never returned or logged.
 */
export async function handoffExport(
  db: TransferDb,
  fetchImpl: FetchLike,
  bucket: string,
  name: string,
  now: Date = new Date(),
): Promise<HandoffSummary> {
  if (!EXPORT_BUCKET.test(bucket)) throw new Error("EXPORT_BUCKET_REFUSED");
  if (!name || name.includes("/") || name.includes("..") || isDemoLike(bucket, name)) {
    throw new Error("EXPORT_NAME_REFUSED");
  }
  const cfg = await loadConfig(db);
  const listed = await db.storage.from(bucket).list("", { search: name, limit: 10 });
  const object = listed.data?.find((o) => o.name === name);
  const size = object?.metadata?.size;
  if (listed.error || typeof size !== "number" || size <= 0) throw new Error("EXPORT_NOT_FOUND");
  const signed = await db.storage.from(bucket).createSignedUrl(name, EXPORT_HANDOFF_TTL_SECONDS);
  if (signed.error || !signed.data?.signedUrl) throw new Error("SIGN_FAILED");

  const ts = now
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z");
  const doc = new TextEncoder().encode(
    JSON.stringify({
      format: "gamepro-export-handoff/v1",
      source: "lovable-cloud",
      bucket,
      name,
      source_bytes: size,
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + EXPORT_HANDOFF_TTL_SECONDS * 1000).toISOString(),
      signed_url: signed.data.signedUrl,
    }),
  );
  const key = `migration/handoff/${ts}.json`;
  const put = await putToGateway(fetchImpl, cfg, "backups", key, doc, await sha256Hex(doc));
  if (put !== "ok") throw new Error(put);
  return { key, sourceBytes: size };
}
