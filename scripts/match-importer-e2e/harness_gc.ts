/**
 * Gamers Club harness page: the REAL extension + the REAL page code (companion.ts → gamersclub.ts →
 * demoFile.ts → bunzip2.ts). Only the CS2 PRO server calls are stubbed: the identity rule is the same
 * comparison the server applies (gcIdentityDecision), and "submit" hashes the file it would upload.
 */
import { CompanionError, detectCompanion } from "../../src/lib/steam/autoimport/companion";
import { bunzip2 } from "../../src/lib/steam/autoimport/bunzip2";
import { acquireGamersClubDemos } from "../../src/lib/importer/gamersclub";

const VERIFIED = "76561198000000001";
type Rec = Record<string, unknown>;
const out: Rec = {};

async function sha256(file: File): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function main() {
  const t0 = performance.now();
  const companion = await detectCompanion(window, 3000);
  out.detected = companion ? companion.version : null;
  if (!companion) return;

  // What actually crosses from the extension for the account endpoint (e-mail/name must be gone).
  try {
    const me = await companion.fetchText("https://gamersclub.com.br/api/v1/user/me");
    out.meKeys = Object.keys(JSON.parse(me.text || "{}")).sort();
  } catch (e) {
    out.meKeys = (e as CompanionError).code;
  }
  const refusals: Rec = {};
  for (const url of [
    "https://gamersclub.com.br/api/v1/user/token?service=coins",
    "https://gamersclub.com.br/carteira",
    "https://coins-api.gamersclub.com.br/v1/wallet/balance",
  ]) {
    try {
      await companion.fetchText(url);
      refusals[url] = "ALLOWED?!";
    } catch (e) {
      refusals[url] = (e as CompanionError).code;
    }
  }
  for (const url of [
    "https://demos.gamersclub.com.br/../../etc/passwd.dem",
    "https://demos.gamersclub.com.br/x.exe",
    "https://evil.example/abcdefgh.dem",
  ]) {
    try {
      await companion.fetchFile(url);
      refusals[url] = "ALLOWED?!";
    } catch (e) {
      refusals[url] = (e as CompanionError).code;
    }
  }
  out.refusals = refusals;

  const reports: Rec[] = [];
  const submitted: Rec[] = [];
  const links: Rec[] = [];
  const fails: Rec[] = [];
  const summary = await acquireGamersClubDemos({
    companion,
    now: new Date("2026-12-02T06:00:00Z"),
    report: async (input) => {
      reports.push({
        gcPlayerId: input.gcPlayerId,
        gcSteamId64: input.gcSteamId64,
        matches: input.matches,
      });
      if (!input.gcSteamId64) return { ok: false as const, reason: "GC_STEAM_NOT_LINKED" };
      if (input.gcSteamId64 !== VERIFIED)
        return { ok: false as const, reason: "GC_ACCOUNT_MISMATCH" };
      return {
        ok: true as const,
        acquire: input.matches.filter((m) => m.demoAvailable).map((m) => m.gcMatchId),
      };
    },
    bunzip: (bytes) => bunzip2(bytes, { maxOutputBytes: 1_500 * 1024 * 1024 }),
    submit: async (file) => {
      submitted.push({ name: file.name, size: file.size, sha256: await sha256(file) });
      return { jobId: "11111111-1111-4111-8111-111111111111", duplicate: false };
    },
    link: async (x) => {
      links.push(x);
      return { ok: true as const };
    },
    fail: async (x) => {
      fails.push(x);
    },
  });
  Object.assign(out, {
    summary,
    reports,
    submitted,
    links,
    fails,
    ms: Math.round(performance.now() - t0),
  });
}
main()
  .catch((e) => {
    out.error = String(e);
  })
  .finally(() => {
    (window as unknown as Rec).__result = out;
  });
