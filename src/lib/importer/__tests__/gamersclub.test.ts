import { syntheticDemo } from "@/test-fixtures/syntheticDemo";
import { describe, expect, it, vi } from "vitest";

import { CompanionError, type Companion } from "@/lib/steam/autoimport/companion";
import { gcIdentityDecision } from "@/lib/gcImport.functions";

import {
  acquireGamersClubDemos,
  gcUrls,
  parseBoxInitMatchIds,
  parseGcDate,
  parseGcDemoDownload,
  parseGcMatch,
  parseGcMe,
  parseLobbyResultsMatchIds,
  scanGamersClub,
} from "../gamersclub";

const STEAM = "76561198000000001";
const DEMO = syntheticDemo(); // SIMULATED
const demoUrl = (id: string) =>
  `https://demos.gamersclub.com.br/2026-11-29__2106__1__${id}__de_dust2__team-a__vs__team-b.dem`;

/** Answers shaped exactly like the ones observed on gamersclub.com.br on 2026-12-02. */
function fakeGc(opts: {
  me?: object | null;
  last?: Array<{ id: number; type?: string }>;
  lista?: unknown[];
  matches: Record<string, { demoAvailable: boolean; map?: string; data?: string }>;
  file?: (url: string) => Promise<Uint8Array>;
  finalUrlForMe?: string;
}) {
  const texts: string[] = [];
  const files: string[] = [];
  const c: Companion & { texts: string[]; files: string[] } = {
    version: "0.2.0",
    texts,
    files,
    async fetchText(url) {
      texts.push(url);
      const p = new URL(url).pathname;
      let body: unknown = {};
      if (p === "/api/v1/user/me") {
        if (opts.me === null) return { status: 401, finalUrl: url, text: "{}" };
        body = opts.me ?? { id: 2846216, steamid: STEAM };
      } else if (p.startsWith("/api/box/init/")) body = { lastMatches: opts.last ?? [] };
      else if (p.startsWith("/players/get_playerLobbyResults/")) {
        body = {
          success: true,
          lista: opts.lista ?? [],
          pagination: {
            current_page: "1",
            pages_total: opts.lista?.length ? 1 : 0,
            total: String(opts.lista?.length ?? 0),
          },
        };
      } else if (/^\/lobby\/match\/\d+\/1$/.test(p)) {
        const id = p.split("/")[3]!;
        const m = opts.matches[id];
        body = m
          ? {
              success: true,
              data: m.data ?? "29/11/2026 18:01",
              demoAvailable: m.demoAvailable,
              jogos: { map_name: m.map ?? "de_dust2", demo: "x.dem" },
            }
          : { success: false };
      } else if (p.startsWith("/lobby/demoDownload/")) {
        const id = p.split("/")[3]!;
        body = { success: true, message: null, demo: demoUrl(id) };
      }
      return {
        status: 200,
        finalUrl: opts.finalUrlForMe && p === "/api/v1/user/me" ? opts.finalUrlForMe : url,
        text: JSON.stringify(body),
      };
    },
    async fetchFile(url) {
      files.push(url);
      return opts.file ? opts.file(url) : DEMO;
    },
    async fetchReplay(url) {
      return this.fetchFile(url);
    },
  };
  return c;
}

const NOW = new Date("2026-12-02T06:00:00Z");

describe("Gamers Club parsers", () => {
  it("reads only id and SteamID64 of the logged-in account", () => {
    expect(
      parseGcMe(JSON.stringify({ id: 2846216, steamid: STEAM, email: "x@y.z", name: "N" })),
    ).toEqual({ gcPlayerId: "2846216", steamId64: STEAM });
    expect(parseGcMe(JSON.stringify({ id: 5, steamid: "STEAM_0:1:2" }))).toEqual({
      gcPlayerId: "5",
      steamId64: null,
    });
    expect(parseGcMe("<html>")).toBeNull();
  });

  it("extracts match ids from box/init and the lobby results list", () => {
    expect(
      parseBoxInitMatchIds(
        JSON.stringify({
          lastMatches: [
            { id: 28365598, type: "lobby" },
            { id: 1, type: "championship" },
          ],
        }),
      ),
    ).toEqual(["28365598"]);
    const lista = [
      { idlobby_game: 28390000, mapa: "de_dust2" },
      { link: "https://gamersclub.com.br/lobby/match/28390001" },
      { id: 12, nested: { id: "abc" } },
    ];
    expect(
      parseLobbyResultsMatchIds(JSON.stringify({ lista, pagination: { pages_total: 2 } })),
    ).toEqual({ ids: ["28390000", "28390001"], pagesTotal: 2 });
  });

  it("parses match facts and Brasília dates", () => {
    expect(parseGcDate("29/11/2026 18:01")).toBe("2026-11-29T21:01:00.000Z");
    expect(parseGcDate("2026-11-29")).toBeNull();
    expect(
      parseGcMatch(
        "28390000",
        JSON.stringify({
          success: true,
          data: "29/11/2026 18:01",
          demoAvailable: true,
          jogos: { map_name: "de_dust2" },
        }),
      ),
    ).toEqual({
      gcMatchId: "28390000",
      demoAvailable: true,
      mapName: "de_dust2",
      playedAt: "2026-11-29T21:01:00.000Z",
    });
    expect(parseGcMatch("1", JSON.stringify({ success: false }))).toBeNull();
  });

  it("accepts demo links only on the observed demo host", () => {
    expect(parseGcDemoDownload(JSON.stringify({ success: true, demo: demoUrl("28390000") }))).toBe(
      demoUrl("28390000"),
    );
    expect(
      parseGcDemoDownload(JSON.stringify({ success: true, demo: "https://evil.example/x.dem" })),
    ).toBeNull();
    expect(
      parseGcDemoDownload(
        JSON.stringify({ success: true, demo: "http://demos.gamersclub.com.br/abcdefgh.dem" }),
      ),
    ).toBeNull();
    expect(parseGcDemoDownload(JSON.stringify({ success: false }))).toBeNull();
  });

  it("builds only well-formed URLs", () => {
    expect(gcUrls.match("28390000")).toBe("https://gamersclub.com.br/lobby/match/28390000/1");
    expect(() => gcUrls.match("1/../x")).toThrow();
    expect(() => gcUrls.lobbyResults("2026-1", 1)).toThrow();
  });
});

describe("Gamers Club identity rule (server)", () => {
  it("requires the GC session's SteamID to equal the OpenID-verified SteamID", () => {
    expect(gcIdentityDecision(STEAM, STEAM)).toBe("OK");
    expect(gcIdentityDecision(null, STEAM)).toBe("NO_VERIFIED_STEAM");
    expect(gcIdentityDecision(STEAM, null)).toBe("GC_STEAM_NOT_LINKED");
    expect(gcIdentityDecision(STEAM, "76561198000000002")).toBe("GC_ACCOUNT_MISMATCH");
  });
});

describe("scanGamersClub", () => {
  it("merges box/init and month lists, de-duplicates and reads every match", async () => {
    const c = fakeGc({
      last: [{ id: 28390000, type: "lobby" }],
      lista: [{ idlobby_game: 28390000 }, { idlobby_game: 28390005 }],
      matches: { "28390000": { demoAvailable: true }, "28390005": { demoAvailable: false } },
    });
    const scan = await scanGamersClub(c, NOW);
    if ("error" in scan) throw new Error("unexpected");
    expect(scan.gcPlayerId).toBe("2846216");
    expect(scan.steamId64).toBe(STEAM);
    expect(scan.matches.map((m) => m.gcMatchId)).toEqual(["28390000", "28390005"]);
    expect(c.texts.filter((u) => u.includes("get_playerLobbyResults"))).toEqual([
      "https://gamersclub.com.br/players/get_playerLobbyResults/2026-12/1",
      "https://gamersclub.com.br/players/get_playerLobbyResults/2026-11/1",
    ]);
  });

  it("reports a logged-out Gamers Club session", async () => {
    expect(await scanGamersClub(fakeGc({ me: null, matches: {} }), NOW)).toEqual({
      error: "GC_LOGIN_REQUIRED",
    });
  });
});

describe("acquireGamersClubDemos", () => {
  function deps(c: Companion, over: Record<string, unknown> = {}) {
    return {
      companion: c,
      now: NOW,
      report: vi.fn(
        async (input: { matches: Array<{ gcMatchId: string; demoAvailable: boolean }> }) => ({
          ok: true as const,
          acquire: input.matches.filter((m) => m.demoAvailable).map((m) => m.gcMatchId),
        }),
      ),
      bunzip: vi.fn(async () => [DEMO]),
      submit: vi.fn(async (_f: File) => ({
        jobId: "11111111-1111-4111-8111-111111111111",
        duplicate: false,
      })),
      link: vi.fn(async () => ({ ok: true as const })),
      fail: vi.fn(async () => undefined),
      ...over,
    };
  }

  it("imports the available demo through the existing upload flow and links it; skips expired ones", async () => {
    const c = fakeGc({
      last: [{ id: 28390000 }, { id: 28291656 }],
      matches: {
        "28390000": { demoAvailable: true },
        "28291656": { demoAvailable: false, map: "de_cache" },
      },
    });
    const d = deps(c);
    const out = await acquireGamersClubDemos(d);
    expect(out).toEqual({ ok: true, found: 2, attempted: 1, submitted: 1, failed: 0 });
    expect(c.files).toEqual([demoUrl("28390000")]);
    const file = d.submit.mock.calls[0]![0] as File;
    expect(file.name).toBe("gamersclub_28390000.dem");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(DEMO);
    expect(d.link).toHaveBeenCalledWith({
      gcMatchId: "28390000",
      jobId: "11111111-1111-4111-8111-111111111111",
    });
    expect(d.report).toHaveBeenCalledWith(
      expect.objectContaining({ gcPlayerId: "2846216", gcSteamId64: STEAM }),
    );
  });

  it("downloads nothing when the server refuses the identity", async () => {
    const c = fakeGc({
      last: [{ id: 28390000 }],
      matches: { "28390000": { demoAvailable: true } },
    });
    const d = deps(c, {
      report: vi.fn(async () => ({ ok: false as const, reason: "GC_ACCOUNT_MISMATCH" })),
    });
    expect(await acquireGamersClubDemos(d)).toEqual({ ok: false, code: "GC_ACCOUNT_MISMATCH" });
    expect(c.files).toHaveLength(0);
  });

  it("an expired / interrupted / invalid file is a recorded failure, never a submit", async () => {
    for (const [file, code] of [
      [
        async () => {
          throw new CompanionError("GC_DEMO_EXPIRED");
        },
        "GC_DEMO_EXPIRED",
      ],
      [
        async () => {
          throw new CompanionError("DOWNLOAD_INTERRUPTED");
        },
        "DOWNLOAD_INTERRUPTED",
      ],
      [async () => new TextEncoder().encode("<html>404</html>"), "NOT_A_CS2_DEMO"],
    ] as const) {
      const c = fakeGc({
        last: [{ id: 28390000 }],
        matches: { "28390000": { demoAvailable: true } },
        file,
      });
      const d = deps(c);
      const out = await acquireGamersClubDemos(d);
      expect(out).toMatchObject({ submitted: 0, failed: 1 });
      expect(d.submit).not.toHaveBeenCalled();
      expect(d.fail).toHaveBeenCalledWith({ gcMatchId: "28390000", code });
    }
  });

  it("a duplicate (same SHA-256 already uploaded) is linked to the existing job", async () => {
    const c = fakeGc({
      last: [{ id: 28390000 }],
      matches: { "28390000": { demoAvailable: true } },
    });
    const events: string[] = [];
    const d = deps(c, {
      submit: vi.fn(async () => ({
        jobId: "22222222-2222-4222-8222-222222222222",
        duplicate: true,
      })),
      onEvent: (e: { kind: string; duplicate?: boolean }) =>
        events.push(`${e.kind}${e.duplicate ? ":dup" : ""}`),
    });
    await acquireGamersClubDemos(d);
    expect(d.link).toHaveBeenCalledWith({
      gcMatchId: "28390000",
      jobId: "22222222-2222-4222-8222-222222222222",
    });
    expect(events).toContain("submitted:dup");
  });
});
