/**
 * ONBOARDING 1.0 — the multi-demo upload queue model (pure). Uploads themselves go through the
 * official `submitDemo`; this only decides what starts when.
 */
import type { DemoUploadState } from "@/lib/pipeline/client";

export const UPLOAD_CONCURRENCY = 2;

type Phase = "waiting" | DemoUploadState | "done" | "error";

export interface UploadItem {
  key: string;
  name: string;
  size: number;
  phase: Phase;
  percent: number;
  error: string | null;
  /** The server answered with an already registered demo (same SHA-256). */
  duplicate: "processed" | "pending" | "failed" | "cancelled" | null;
}

/** Same file picked twice (name + size + mtime) is one item. */
export function fileKey(f: { name: string; size: number; lastModified: number }) {
  return `${f.name}::${f.size}::${f.lastModified}`;
}

/** Pure: which waiting items start now, given how many are running. */
export function nextToStart(items: ReadonlyArray<UploadItem>, concurrency = UPLOAD_CONCURRENCY) {
  const running = items.filter(
    (i) => i.phase === "hashing" || i.phase === "registering" || i.phase === "uploading",
  ).length;
  const free = Math.max(0, concurrency - running);
  return items.filter((i) => i.phase === "waiting").slice(0, free);
}
