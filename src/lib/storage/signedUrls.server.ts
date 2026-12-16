/**
 * W3/W4 — short-lived signed URLs for the Railway parser, served by the `gamepro-r2-gateway` Worker
 * (outside the staging gate). The parser contract does not change: it still receives an HTTPS URL and
 * performs a plain GET (demo) or PUT (RAW evidence chunk).
 *
 * Signature: HMAC-SHA256(key, "v1\n{kid}\n{METHOD}\n{bucket}\n{key}\n{exp}") in lowercase hex.
 * - `OBJECT_URL_BASE`        gateway origin (https)
 * - `OBJECT_URL_KEY_ID`      environment key id: "stg" on staging, "prd" on production
 * - `OBJECT_URL_SIGNING_KEY` secret (≥ 32 chars), different per environment
 * The gateway maps (kid, bucket) to its own R2 binding, so a staging key can never reach a production
 * bucket and vice versa. Missing or invalid config fails closed.
 */
import { PipelineError } from "@/lib/pipeline/errors";
import { assertObjectKey } from "./objectStore.server";

export type SignedBucket = "demos" | "evidence" | "media";
export type SignedMethod = "GET" | "PUT";

export const MAX_SIGNED_URL_TTL_SECONDS = 15 * 60;
const KEY_IDS = new Set(["stg", "prd"]);

export interface SignedUrlConfig {
  base: string;
  keyId: string;
  secret: string;
}

export function signedUrlConfig(
  env: Record<string, string | undefined> = process.env,
): SignedUrlConfig {
  const base = (env["OBJECT_URL_BASE"] ?? "").trim().replace(/\/+$/, "");
  const keyId = (env["OBJECT_URL_KEY_ID"] ?? "").trim();
  const secret = (env["OBJECT_URL_SIGNING_KEY"] ?? "").trim();
  let url: URL | null = null;
  try {
    url = new URL(base);
  } catch {
    url = null;
  }
  if (
    !url ||
    url.protocol !== "https:" ||
    url.pathname !== "/" ||
    url.search ||
    !KEY_IDS.has(keyId) ||
    secret.length < 32
  ) {
    throw new PipelineError("PARSER_CONFIG_ERROR", "SIGNED_URL_NOT_CONFIGURED");
  }
  return { base, keyId, secret };
}

export function canonicalString(parts: {
  keyId: string;
  method: SignedMethod;
  bucket: SignedBucket;
  key: string;
  exp: number;
}): string {
  return ["v1", parts.keyId, parts.method, parts.bucket, parts.key, String(parts.exp)].join("\n");
}

export async function hmacHex(secret: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(
    await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(message)),
  );
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function encodeObjectKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

export async function signedObjectUrl(
  input: { method: SignedMethod; bucket: SignedBucket; key: string; ttlSeconds: number },
  deps: { config?: SignedUrlConfig; now?: number } = {},
): Promise<string> {
  assertObjectKey(input.key);
  if (input.bucket === "media" && input.method !== "GET") {
    throw new PipelineError("PARSER_CONFIG_ERROR", "MEDIA_URL_READ_ONLY");
  }
  if (input.bucket === "demos" && input.method !== "GET") {
    throw new PipelineError("PARSER_CONFIG_ERROR", "DEMO_URL_READ_ONLY");
  }
  if (input.bucket === "evidence" && input.method !== "PUT") {
    throw new PipelineError("PARSER_CONFIG_ERROR", "EVIDENCE_URL_WRITE_ONLY");
  }
  const ttl = Math.min(Math.max(1, Math.floor(input.ttlSeconds)), MAX_SIGNED_URL_TTL_SECONDS);
  const config = deps.config ?? signedUrlConfig();
  const exp = Math.floor((deps.now ?? Date.now()) / 1000) + ttl;
  const sig = await hmacHex(
    config.secret,
    canonicalString({
      keyId: config.keyId,
      method: input.method,
      bucket: input.bucket,
      key: input.key,
      exp,
    }),
  );
  return `${config.base}/v2/o/${config.keyId}/${input.bucket}/${encodeObjectKey(input.key)}?m=${input.method}&e=${exp}&s=${sig}`;
}
