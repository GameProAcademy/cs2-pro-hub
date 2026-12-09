/**
 * MATCH IMPORTER — FACEIT (Missão 3 · F5).
 *
 * Compliance model (see docs/mission3/FACEIT_IMPORTER.md):
 *  - the player downloads the demo themselves, with FACEIT's own "Watch demo / Download" button;
 *  - the extension only notices that finished download (chrome.downloads), keeps the URL in session
 *    storage for 15 minutes and re-fetches the same public CDN file WITHOUT cookies;
 *  - no FACEIT Downloads API, no private FACEIT endpoint, no cookie, password or token, no automated login.
 *
 * Bytes then follow the EXISTING upload flow (`submitDemo` → SHA-256 → createDemoUpload → bucket →
 * enqueueDemoJob). Which player in the demo is the user is decided by the normal pipeline identity rules
 * (verified SteamID), never by the FACEIT nickname or the file name.
 */
import type { Companion, FaceitOffer } from "@/lib/steam/autoimport/companion";

import { prepareDemoBytes, type PrepareOptions } from "./demoFile";

export type FaceitImportEvent =
  | { kind: "download"; received: number; total: number }
  | { kind: "prepare"; fraction: number }
  | { kind: "upload"; percent: number };

export interface FaceitImportDeps {
  companion: Pick<Companion, "fetchFaceitOffer">;
  bunzip: PrepareOptions["bunzip"];
  submit: (
    file: File,
    onProgress: (percent: number) => void,
  ) => Promise<{ jobId: string | null; duplicate: boolean }>;
  onEvent?: (e: FaceitImportEvent) => void;
}

export type FaceitImportResult =
  { ok: true; jobId: string; duplicate: boolean } | { ok: false; code: string };

function codeOf(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const c = (error as { code: unknown }).code;
    if (typeof c === "string" && /^[A-Z0-9_]{2,48}$/.test(c)) return c;
  }
  return "IMPORT_ERROR";
}

/** Neutral upload name: never carries the FACEIT file name (which can include nicknames). */
export function faceitUploadName(offer: Pick<FaceitOffer, "at">): string {
  return `faceit_${new Date(offer.at || Date.now()).toISOString().slice(0, 19).replace(/[-:T]/g, "")}.dem`;
}

export async function importFaceitOffer(
  offer: FaceitOffer,
  deps: FaceitImportDeps,
): Promise<FaceitImportResult> {
  if (!deps.companion.fetchFaceitOffer) return { ok: false, code: "EXTENSION_OUTDATED" };
  try {
    const bytes = await deps.companion.fetchFaceitOffer(offer.offerId, ({ received, total }) =>
      deps.onEvent?.({ kind: "download", received, total }),
    );
    const { chunks } = await prepareDemoBytes(bytes, {
      bunzip: deps.bunzip,
      onProgress: (fraction) => deps.onEvent?.({ kind: "prepare", fraction }),
    });
    const file = new File(chunks as BlobPart[], faceitUploadName(offer), {
      type: "application/octet-stream",
    });
    const r = await deps.submit(file, (percent) => deps.onEvent?.({ kind: "upload", percent }));
    if (!r.jobId) return { ok: false, code: "NO_JOB" };
    return { ok: true, jobId: r.jobId, duplicate: r.duplicate };
  } catch (error) {
    return { ok: false, code: codeOf(error) };
  }
}
