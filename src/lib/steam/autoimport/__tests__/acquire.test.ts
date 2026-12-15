import { syntheticDemo } from "@/test-fixtures/syntheticDemo";
import { describe, expect, it, vi } from "vitest";

import { acquireSteamDemos, scanGcpd } from "../acquire";
import { CompanionError, type Companion } from "../companion";
import { cell } from "./fixtures/gcpdCell";

const STEAM = "76561198000000001";
const DEMO = syntheticDemo(); // SIMULATED
const URL_A = "http://replay183.valve.net/730/003741234567890123456_1234567890.dem.bz2";
const URL_B = "http://replay12.valve.net/730/003741234567890123999_99.dem.bz2";

function companion(
  pages: Record<string, { html: string; token?: string }>,
  opts: { finalUrl?: string; replay?: (u: string) => Promise<Uint8Array> } = {},
): Companion & { texts: string[]; replays: string[] } {
  const texts: string[] = [];
  const replays: string[] = [];
  return {
    version: "0.1.0",
    texts,
    replays,
    async fetchText(url) {
      texts.push(url);
      const tab = new URL(url).searchParams.get("tab") ?? "";
      const p = pages[tab] ?? { html: "" };
      return {
        status: 200,
        finalUrl:
          opts.finalUrl ?? `https://steamcommunity.com/profiles/${STEAM}/gcpd/730?tab=${tab}`,
        text: JSON.stringify({
          success: true,
          html: p.html,
          ...(p.token ? { continue_token: p.token } : {}),
        }),
      };
    },
    async fetchReplay(url) {
      replays.push(url);
      return opts.replay ? opts.replay(url) : new Uint8Array([0x42, 0x5a, 0x68]);
    },
    async fetchFile(url) {
      return this.fetchReplay(url);
    },
  };
}

const PAGES = {
  matchhistorypremier: {
    html:
      cell({ map: "Premier Mirage", time: "2026-11-30 21:04:11 GMT", url: URL_A }) +
      cell({ map: "Premier Nuke", time: "2026-10-01 10:00:00 GMT" }),
  },
  matchhistorycompetitive: {
    html: cell({ map: "Competitive Inferno", time: "2026-11-29 18:00:00 GMT", url: URL_B }),
  },
  matchhistorywingman: { html: "" },
};

function deps(c: Companion, over: Partial<Parameters<typeof acquireSteamDemos>[0]> = {}) {
  return {
    companion: c,
    report: vi.fn(async () => ({
      ok: true as const,
      acquire: ["3741234567890123456", "3741234567890123999"],
    })),
    decompress: vi.fn(async () => [DEMO]),
    submit: vi.fn(async (_f: File) => ({ jobId: "11111111-1111-4111-8111-111111111111" })),
    link: vi.fn(async () => ({ ok: true as const })),
    fail: vi.fn(async () => undefined),
    ...over,
  };
}

describe("scanGcpd", () => {
  it("reads all three tabs, identifies the logged-in SteamID and marks the scan complete", async () => {
    const c = companion(PAGES);
    const scan = await scanGcpd(c);
    expect(scan).toMatchObject({ steamId64: STEAM, complete: true });
    if ("error" in scan) throw new Error("unexpected");
    expect(scan.matches.map((m) => m.valveMatchId).sort()).toEqual([
      "3741234567890123456",
      "3741234567890123999",
    ]);
    expect(
      c.texts.every((u) => u.startsWith("https://steamcommunity.com/my/gcpd/730?ajax=1&tab=")),
    ).toBe(true);
  });

  it("requires a Steam login in this browser", async () => {
    const scan = await scanGcpd(
      companion(PAGES, { finalUrl: "https://steamcommunity.com/login/home/?goto=x" }),
    );
    expect(scan).toEqual({ error: "STEAM_LOGIN_REQUIRED" });
  });

  it("falls back to the profile XML for vanity URLs and never guesses the account", async () => {
    const c = companion(PAGES, { finalUrl: "https://steamcommunity.com/id/vanity/gcpd/730" });
    c.fetchText = vi.fn(async (url: string) =>
      url.includes("?xml=1")
        ? { status: 200, finalUrl: "https://steamcommunity.com/id/vanity/?xml=1", text: "<x/>" }
        : {
            status: 200,
            finalUrl: "https://steamcommunity.com/id/vanity/gcpd/730",
            text: JSON.stringify({ html: "" }),
          },
    );
    expect(await scanGcpd(c)).toEqual({ error: "STEAM_ID_UNKNOWN" });
  });

  it("follows continue tokens with a hard page limit (incomplete scan is reported)", async () => {
    const endless = companion({
      matchhistorypremier: {
        html: cell({ map: "Premier Mirage", time: "2026-11-30 21:04:11 GMT", url: URL_A }),
        token: "t1",
      },
    });
    const scan = await scanGcpd(endless);
    if ("error" in scan) throw new Error("unexpected");
    expect(scan.complete).toBe(false);
    expect(endless.texts.filter((u) => u.includes("matchhistorypremier")).length).toBe(6);
  });
});

describe("acquireSteamDemos", () => {
  it("downloads, decompresses, validates and submits through the existing upload flow, then links", async () => {
    const c = companion(PAGES);
    const d = deps(c);
    const out = await acquireSteamDemos(d);
    expect(out).toEqual({
      ok: true,
      found: 2,
      attempted: 2,
      submitted: 2,
      failed: 0,
      complete: true,
    });
    expect(d.report).toHaveBeenCalledWith(
      expect.objectContaining({
        steamId64: STEAM,
        scanComplete: true,
        matches: expect.arrayContaining([
          expect.objectContaining({
            valveMatchId: "3741234567890123456",
            demoAvailable: true,
            mapName: "Mirage",
            tab: "matchhistorypremier",
          }),
        ]),
      }),
    );
    const file = vi.mocked(d.submit).mock.calls[0]![0] as File;
    expect(file.name).toBe("steam_3741234567890123456.dem");
    expect(file.size).toBe(DEMO.length);
    expect(d.link).toHaveBeenCalledWith({
      valveMatchId: "3741234567890123456",
      jobId: "11111111-1111-4111-8111-111111111111",
    });
    expect(d.fail).not.toHaveBeenCalled();
  });

  it("downloads only what the server allows, at most 3 per run", async () => {
    const c = companion(PAGES);
    const d = deps(c, {
      report: vi.fn(async () => ({ ok: true as const, acquire: ["3741234567890123999", "999"] })),
    });
    await acquireSteamDemos(d);
    expect(c.replays).toEqual([URL_B]);
    const many = deps(companion(PAGES), { maxDownloads: 1 });
    expect((await acquireSteamDemos(many)) as { attempted: number }).toMatchObject({
      attempted: 1,
    });
  });

  it("stops before any download when the server refuses the report (e.g. another Steam account)", async () => {
    const c = companion(PAGES);
    const d = deps(c, {
      report: vi.fn(async () => ({ ok: false as const, reason: "STEAM_ACCOUNT_MISMATCH" })),
    });
    expect(await acquireSteamDemos(d)).toEqual({ ok: false, code: "STEAM_ACCOUNT_MISMATCH" });
    expect(c.replays).toHaveLength(0);
    expect(d.submit).not.toHaveBeenCalled();
  });

  it("never submits a file that is not a CS2 demo", async () => {
    const d = deps(companion(PAGES), {
      decompress: vi.fn(async () => [new TextEncoder().encode("not a demo")]),
    });
    const out = await acquireSteamDemos(d);
    expect(out).toMatchObject({ submitted: 0, failed: 2 });
    expect(d.submit).not.toHaveBeenCalled();
    expect(d.fail).toHaveBeenCalledWith({
      valveMatchId: "3741234567890123456",
      code: "NOT_A_CS2_DEMO",
    });
  });

  it("records an expired replay as an acquisition failure and continues with the next match", async () => {
    const c = companion(PAGES, {
      replay: async (u) => {
        if (u === URL_A) throw new CompanionError("REPLAY_EXPIRED");
        return new Uint8Array([0x42, 0x5a, 0x68]); // bzip2 signature (decoder mocked)
      },
    });
    const d = deps(c);
    const out = await acquireSteamDemos(d);
    expect(out).toMatchObject({ submitted: 1, failed: 1 });
    expect(d.fail).toHaveBeenCalledWith({
      valveMatchId: "3741234567890123456",
      code: "REPLAY_EXPIRED",
    });
  });

  it("a demo job that cannot be linked is reported as a failure (no silent success)", async () => {
    const d = deps(companion(PAGES), {
      link: vi.fn(async () => ({ ok: false as const, reason: "JOB_NOT_OWNED" })),
    });
    const out = await acquireSteamDemos(d);
    expect(out).toMatchObject({ submitted: 0, failed: 2 });
  });
});
