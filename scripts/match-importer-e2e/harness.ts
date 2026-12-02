import { acquireSteamDemos } from "../../src/lib/steam/autoimport/acquire";
import { bunzip2 } from "../../src/lib/steam/autoimport/bunzip2";
import { CompanionError, detectCompanion } from "../../src/lib/steam/autoimport/companion";

const VERIFIED = "76561198000000001";
type Rec = Record<string, unknown>;
const out: Rec = { log: [] as string[] };
const log = (m: string) => (out.log as string[]).push(m);

async function sha256(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const d = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function main() {
  const t0 = performance.now();
  const companion = await detectCompanion(window, 3000);
  out.detected = companion ? companion.version : null;
  if (!companion) return;

  // URL restriction, enforced by the extension itself
  const refusals: Rec = {};
  for (const url of [
    "https://steamcommunity.com/my/inventory",
    "https://steamcommunity.com/profiles/76561198000000001/gcpd/730?ajax=1&tab=matchhistorypremier",
    "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=accountmain",
  ]) {
    try {
      await companion.fetchText(url);
      refusals[url] = "ALLOWED?!";
    } catch (e) {
      refusals[url] = (e as CompanionError).code;
    }
  }
  for (const url of [
    "http://evil.example/730/1_2.dem.bz2",
    "http://replay183.valve.net/730/1_2.dem",
    "https://steamcommunity.com/my/gcpd/730?ajax=1&tab=matchhistorypremier",
  ]) {
    try {
      await companion.fetchReplay(url);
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
  const events: string[] = [];
  const summary = await acquireSteamDemos({
    companion,
    report: async (input) => {
      reports.push({
        steamId64: input.steamId64,
        scanComplete: input.scanComplete,
        matches: input.matches,
      });
      if (input.steamId64 !== VERIFIED)
        return { ok: false as const, reason: "STEAM_ACCOUNT_MISMATCH" };
      return {
        ok: true as const,
        acquire: input.matches.filter((m) => m.demoAvailable).map((m) => m.valveMatchId),
      };
    },
    decompress: (bytes, onProgress) =>
      bunzip2(bytes, {
        maxOutputBytes: 1_500 * 1024 * 1024,
        onBlock: async ({ inputBytes }) => {
          onProgress(inputBytes / bytes.length);
          await new Promise((r) => setTimeout(r, 0));
        },
      }),
    submit: async (file) => {
      submitted.push({ name: file.name, size: file.size, sha256: await sha256(file) });
      return { jobId: "11111111-1111-4111-8111-111111111111" };
    },
    link: async (x) => {
      links.push(x);
      return { ok: true as const };
    },
    fail: async (x) => {
      fails.push(x);
    },
    onEvent: (e) => {
      if (e.kind !== "download" && e.kind !== "decompress" && e.kind !== "upload")
        events.push(JSON.stringify(e));
    },
  });
  Object.assign(out, {
    summary,
    reports,
    submitted,
    links,
    fails,
    events,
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
