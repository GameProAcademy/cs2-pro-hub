/**
 * Player Initialization — the demos the player picked that are still on their way to the server
 * (waiting, hashing, registering or uploading). The multi-demo uploader publishes them here so the
 * "analyzing your matches" overlay can open as soon as enough demos are on the way, without
 * waiting for the uploads to finish (owner, 18/12). UX only: the server's activation state stays
 * the only authority on what counts.
 */
import { useSyncExternalStore } from "react";

export interface PendingUpload {
  key: string;
  name: string;
  /** 0–100 while uploading; 0 before. */
  percent: number;
  phase: "waiting" | "hashing" | "registering" | "uploading";
}

let current: ReadonlyArray<PendingUpload> = [];
const listeners = new Set<() => void>();

function same(a: ReadonlyArray<PendingUpload>, b: ReadonlyArray<PendingUpload>) {
  return (
    a.length === b.length &&
    a.every((x, i) => x.key === b[i]?.key && x.percent === b[i]?.percent && x.phase === b[i]?.phase)
  );
}

export function publishPendingUploads(next: ReadonlyArray<PendingUpload>) {
  if (same(current, next)) return;
  current = next;
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const EMPTY: ReadonlyArray<PendingUpload> = [];

export function usePendingUploads(): ReadonlyArray<PendingUpload> {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => EMPTY,
  );
}
