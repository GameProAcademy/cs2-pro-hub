// gamepro-r2-gateway — the only path to the GamePro R2 buckets (no S3 keys distributed).
// v1 (/v1/{backups|evidence}/...): bearer tokens, used by backups and the M6 copy.
// v2 (/v2/o/{stg|prd}/{demos|evidence}/...): short-lived HMAC-signed URLs for the CS2 PRO parser:
//   demos GET only (the gateway still never STORES a demo), evidence PUT only (demo magic refused).
import { verifySignedRequest } from "./signed.mjs";
// Rules: private buckets; one bearer token per role; never stores a CS2 demo (.dem key or PBDEMS2 magic);
// PUT requires the client SHA-256, which R2 verifies on write; DELETE is not exposed (retention = lifecycle).
const BUCKETS = {
  backups: {
    binding: "BACKUPS",
    write: "HASH_BACKUPS_RW",
    read: "HASH_BACKUPS_RW",
    maxBytes: 95 * 1024 * 1024,
  },
  evidence: {
    binding: "EVIDENCE",
    write: "HASH_EVIDENCE_RW",
    read: "HASH_EVIDENCE_READ",
    maxBytes: 95 * 1024 * 1024,
  },
};
const DEMO_MAGIC = [0x50, 0x42, 0x44, 0x45, 0x4d, 0x53, 0x32, 0x00]; // "PBDEMS2\0"
const enc = new TextEncoder();

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}
// The Worker only knows SHA-256(token) (hex); tokens live with their callers (GitHub Secrets, app env).
async function safeEqual(token, storedHashHex) {
  if (typeof token !== "string" || token.length < 32 || !/^[0-9a-f]{64}$/.test(storedHashHex || ""))
    return false;
  const got = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(token)));
  const want = new Uint8Array(storedHashHex.match(/../g).map((h) => parseInt(h, 16)));
  return crypto.subtle.timingSafeEqual(got, want);
}
// Scoped write-only tokens (env SCOPED_TOKENS, JSON [{bucket, prefix, hash}]): PUT only, only keys under
// the prefix; they cannot LIST or GET. Used for one-way copies whose tokens are generated and kept
// inside the source database (only the hash ever leaves it).
async function scopedWrite(env, bucketName, key, token) {
  let list;
  try {
    list = JSON.parse(env.SCOPED_TOKENS || "[]");
  } catch {
    return false;
  }
  if (!Array.isArray(list)) return false;
  for (const s of list) {
    if (
      s &&
      s.bucket === bucketName &&
      typeof s.prefix === "string" &&
      s.prefix.length > 0 &&
      s.prefix.endsWith("/") &&
      key.startsWith(s.prefix) &&
      (await safeEqual(token, s.hash))
    )
      return true;
  }
  return false;
}
function bearer(req) {
  const h = req.headers.get("authorization") || "";
  return h.startsWith("Bearer ") ? h.slice(7).trim() : "";
}
function validKey(key) {
  return (
    /^[A-Za-z0-9][A-Za-z0-9._\-\/]{0,511}$/.test(key) &&
    !key.includes("..") &&
    !/\.dem($|\.)/i.test(key)
  );
}

const SIGNED_PUT_MAX_BYTES = 95 * 1024 * 1024;

function demoGuard() {
  let first = true;
  return new TransformStream({
    transform(chunk, ctrl) {
      if (first) {
        first = false;
        const head = new Uint8Array(chunk.buffer, chunk.byteOffset, Math.min(8, chunk.byteLength));
        if (head.length >= 8 && DEMO_MAGIC.every((b, i) => head[i] === b)) {
          ctrl.error(new Error("demo_rejected"));
          return;
        }
      }
      ctrl.enqueue(chunk);
    },
  });
}

async function handleSigned(req, env, url) {
  const v = await verifySignedRequest(url, req.method, env, Math.floor(Date.now() / 1000));
  if (!v.ok) return json(v.status, { error: v.reason === "expired" ? "expired" : "forbidden" });
  const bucket = env[v.route.binding];
  if (!bucket) return json(503, { error: "bucket_not_bound" });
  if (v.bucket === "demos" || v.bucket === "media") {
    const obj = req.method === "HEAD" ? await bucket.head(v.key) : await bucket.get(v.key);
    if (!obj) return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
    const isMedia = v.bucket === "media";
    const type = obj.httpMetadata?.contentType || "";
    const headers = new Headers({
      // Media: only the image types the app writes; private, short browser cache (URL expires anyway).
      "cache-control": isMedia ? "private, max-age=300" : "no-store",
      "content-type":
        isMedia && /^image\/(webp|png|jpeg)$/.test(type) ? type : "application/octet-stream",
      "content-length": String(obj.size),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    });
    return new Response(req.method === "HEAD" ? null : obj.body, { status: 200, headers });
  }
  // evidence: PUT only (checked by verifySignedRequest)
  if (/\.dem($|\.)/i.test(v.key)) return json(422, { error: "demo_rejected" });
  const len = Number(req.headers.get("content-length") || "0");
  if (!Number.isFinite(len) || len <= 0 || len > SIGNED_PUT_MAX_BYTES)
    return json(413, { error: "size_out_of_bounds" });
  if (!req.body) return json(400, { error: "empty_body" });
  try {
    // Overwrite allowed: a parser retry re-sends the same chunk; the app verifies the stored SHA-256.
    await bucket.put(
      v.key,
      req.body.pipeThrough(demoGuard()).pipeThrough(new FixedLengthStream(len)),
      {
        httpMetadata: {
          contentType: req.headers.get("content-type") || "application/octet-stream",
        },
      },
    );
  } catch (e) {
    return String(e?.message || "").includes("demo_rejected")
      ? json(422, { error: "demo_rejected" })
      : json(502, { error: "upload_failed" });
  }
  const done = await bucket.head(v.key);
  return done && done.size === len
    ? json(201, { size: done.size })
    : json(502, { error: "upload_not_verified" });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/v2/")) return handleSigned(req, env, url);
    const m = url.pathname.match(/^\/v1\/(backups|evidence)(?:\/(.*))?$/);
    if (!m) return json(404, { error: "not_found" });
    const cfg = BUCKETS[m[1]];
    const key = decodeURIComponent(m[2] || "");
    const bucket = env[cfg.binding];
    const token = bearer(req);
    const isWrite = req.method === "PUT";
    const allowed = isWrite
      ? (await safeEqual(token, env[cfg.write])) || (await scopedWrite(env, m[1], key, token))
      : (await safeEqual(token, env[cfg.read])) || (await safeEqual(token, env[cfg.write]));
    if (!allowed) return json(401, { error: "unauthorized" });

    if (req.method === "GET" && key === "") {
      const prefix = url.searchParams.get("prefix") || "";
      const cursor = url.searchParams.get("cursor") || undefined;
      const list = await bucket.list({ prefix, cursor, limit: 1000, include: ["customMetadata"] });
      return json(200, {
        objects: list.objects.map((o) => ({
          key: o.key,
          size: o.size,
          uploaded: o.uploaded,
          sha256: o.customMetadata?.sha256 ?? null,
        })),
        truncated: list.truncated,
        cursor: list.truncated ? list.cursor : null,
      });
    }
    if (!validKey(key)) return json(400, { error: "invalid_key" });

    if (req.method === "HEAD" || req.method === "GET") {
      const obj = req.method === "HEAD" ? await bucket.head(key) : await bucket.get(key);
      if (!obj) return new Response(null, { status: 404 });
      const headers = new Headers({
        "cache-control": "no-store",
        "x-sha256": obj.customMetadata?.sha256 ?? "",
      });
      headers.set("content-length", String(obj.size));
      return new Response(req.method === "HEAD" ? null : obj.body, { status: 200, headers });
    }
    if (req.method !== "PUT") return json(405, { error: "method_not_allowed" });

    const expected = (req.headers.get("x-sha256") || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(expected)) return json(400, { error: "sha256_required" });
    const len = Number(req.headers.get("content-length") || "0");
    if (!Number.isFinite(len) || len <= 0 || len > cfg.maxBytes)
      return json(413, { error: "size_out_of_bounds" });
    if (!req.body) return json(400, { error: "empty_body" });

    // Idempotent and never overwrites different content.
    const existing = await bucket.head(key);
    if (existing) {
      return existing.customMetadata?.sha256 === expected
        ? json(200, { key, size: existing.size, sha256: expected, verified: true, existed: true })
        : json(409, { error: "key_exists_with_different_content" });
    }
    // Reject a CS2 demo by its signature in the first bytes, whatever the key says.
    let first = true;
    const guard = new TransformStream({
      transform(chunk, ctrl) {
        if (first) {
          first = false;
          const head = new Uint8Array(
            chunk.buffer,
            chunk.byteOffset,
            Math.min(8, chunk.byteLength),
          );
          if (head.length >= 8 && DEMO_MAGIC.every((b, i) => head[i] === b)) {
            ctrl.error(new Error("demo_rejected"));
            return;
          }
        }
        ctrl.enqueue(chunk);
      },
    });
    try {
      // R2 verifies the SHA-256 itself: on mismatch the put fails and nothing is stored.
      await bucket.put(key, req.body.pipeThrough(guard).pipeThrough(new FixedLengthStream(len)), {
        sha256: expected,
        customMetadata: { sha256: expected },
      });
    } catch (e) {
      const msg = String(e?.message || "");
      if (msg.includes("demo_rejected")) return json(422, { error: "demo_rejected" });
      if (/sha-?256|checksum|digest/i.test(msg)) return json(422, { error: "sha256_mismatch" });
      return json(502, { error: "upload_failed" });
    }
    const done = await bucket.head(key);
    return json(201, { key, size: done.size, sha256: done.customMetadata?.sha256, verified: true });
  },
};
