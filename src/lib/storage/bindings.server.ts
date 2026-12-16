/**
 * W3 — access to the Worker's R2 bindings.
 *
 * The nitro/Lovable entry (`runtime/fetch-entry.mjs`) calls the app with the request only, so `env`
 * never reaches app code. The outermost Worker entry (staging: `scripts/cloudflare/staging-gate.mjs`;
 * production: its own entry at the cutover) publishes the bindings on a process-wide registry before
 * the app runs. In Lovable there is no registry: the app keeps Supabase Storage until the cutover.
 */
import type { R2BucketLike } from "./r2Types";

export const BINDINGS_REGISTRY_KEY = "__CS2PRO_BINDINGS__";
export type R2BindingName = "DEMOS" | "MEDIA" | "EVIDENCE";

type Registry = Record<string, unknown>;

function registry(): Registry | null {
  const value = (globalThis as Record<string, unknown>)[BINDINGS_REGISTRY_KEY];
  return value && typeof value === "object" ? (value as Registry) : null;
}

function isBucket(value: unknown): value is R2BucketLike {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["head"] === "function" &&
    typeof v["get"] === "function" &&
    typeof v["put"] === "function" &&
    typeof v["delete"] === "function"
  );
}

/** The R2 bucket bound under `name`, or null outside the Worker (Lovable, tests without a fake). */
export function r2Bucket(name: R2BindingName): R2BucketLike | null {
  const value = registry()?.[name];
  return isBucket(value) ? value : null;
}

/** Storage backend of this runtime: R2 when the Worker published all three buckets. */
export function objectBackend(): "r2" | "supabase" {
  return r2Bucket("DEMOS") && r2Bucket("MEDIA") && r2Bucket("EVIDENCE") ? "r2" : "supabase";
}

/** Test/entry helper: publish (or clear with null) the bindings registry. */
export function publishBindings(env: Registry | null): void {
  (globalThis as Record<string, unknown>)[BINDINGS_REGISTRY_KEY] = env ?? undefined;
}
