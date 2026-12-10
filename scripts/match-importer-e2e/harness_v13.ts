/**
 * Match Importer 1.3.0 harness page (served as https://gamepro.network/upload by run_v13.py).
 * Runs the REAL direct-import bridge (src/lib/importer/directBridge.ts → directImport.ts → the real
 * Steam / Gamers Club / FACEIT importers, companion.ts, demoFile.ts, bunzip2.ts) inside a page the
 * REAL packaged extension talks to. Only CS2 PRO server calls are stubbed: the identity rule is the
 * server's comparison (verified SteamID), "submit" hashes the exact file it would upload (SHA-256
 * dedup like the pipeline) and the job becomes "processed" after two polls.
 * Not signed in (no "signed" cookie): a login page without the bridge, like the real auth gate.
 */
import { startDirectBridge } from "../../src/lib/importer/directBridge";
import type { DirectDeps } from "../../src/lib/importer/directImport";
import { bunzip2 } from "../../src/lib/steam/autoimport/bunzip2";

const VERIFIED = "76561198000000001";
type Rec = Record<string, unknown>;
const log: Rec[] = ((window as unknown as { __e2e: Rec[] }).__e2e = []);
const hashes = new Map<string, string>(); // sha256 → jobId
const polls = new Map<string, number>();
const SLOW = location.hash.includes("slow");

async function sha256(file: File): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const bz = (bytes: Uint8Array, onProgress?: (f: number) => void) =>
  bunzip2(bytes, {
    maxOutputBytes: 1_200_000_000,
    onBlock: ({ inputBytes }) => onProgress?.(inputBytes / bytes.length),
  });

const deps = (companion: DirectDeps["companion"]): DirectDeps => ({
  companion,
  steam: {
    report: async (input) => {
      log.push({ kind: "steam.report", steamId64: input.steamId64, n: input.matches.length });
      if (input.steamId64 !== VERIFIED) return { ok: false, reason: "STEAM_ACCOUNT_MISMATCH" };
      return {
        ok: true,
        acquire: input.matches.filter((m) => m.demoAvailable).map((m) => m.valveMatchId),
      };
    },
    link: async () => ({ ok: true }),
    fail: async (x) => void log.push({ kind: "steam.fail", ...x }),
    decompress: bz,
  },
  gc: {
    report: async (input) => {
      log.push({ kind: "gc.report", gcSteamId64: input.gcSteamId64, n: input.matches.length });
      if (input.gcSteamId64 !== VERIFIED) return { ok: false, reason: "GC_ACCOUNT_MISMATCH" };
      return {
        ok: true,
        acquire: input.matches.filter((m) => m.demoAvailable).map((m) => m.gcMatchId),
      };
    },
    link: async () => ({ ok: true }),
    fail: async (x) => void log.push({ kind: "gc.fail", ...x }),
  },
  bunzip: bz,
  submit: async (file, onProgress, signal) => {
    const h = await sha256(file);
    const dup = hashes.get(h);
    log.push({
      kind: "submit",
      name: file.name,
      size: file.size,
      sha256: h,
      duplicate: Boolean(dup),
    });
    if (dup) return { jobId: dup, duplicate: true };
    for (const p of [10, 35, 60, 85, 100]) {
      if (signal.aborted) throw Object.assign(new Error("CANCELLED"), { code: "CANCELLED" });
      await new Promise((r) => setTimeout(r, SLOW ? 900 : 120));
      onProgress(p);
    }
    const jobId = crypto.randomUUID();
    hashes.set(h, jobId);
    log.push({ kind: "committed", jobId });
    return { jobId, duplicate: false };
  },
  pollJob: async (jobId) => {
    const n = (polls.get(jobId) ?? 0) + 1;
    polls.set(jobId, n);
    return {
      jobId,
      uploadId: jobId,
      fileName: "x.dem",
      status: n >= 2 ? "processed" : "processing",
      stage: "parse",
      errorCode: null,
      retryCount: 0,
      maxRetries: 3,
      matchId: n >= 2 ? "0f0e0d0c-0b0a-4908-8706-050403020100" : null,
      demoAvailable: true,
      parserCurrent: true,
    } as unknown as Awaited<ReturnType<DirectDeps["pollJob"]>>;
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 300))),
});

if (document.cookie.includes("signed=1")) {
  document.body.innerHTML = "<h1>CS2 PRO (signed in)</h1>";
  startDirectBridge({
    deps,
    confirm: async (req) => {
      log.push({ kind: "confirm", requestId: req.requestId, n: req.keys.length });
      return true;
    },
  });
} else {
  document.body.innerHTML =
    '<h1>CS2 PRO — Entrar</h1><button id="signin" onclick="document.cookie=\'signed=1; path=/\'; location.reload()">Entrar</button>';
}
