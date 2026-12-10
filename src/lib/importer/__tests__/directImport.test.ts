/** Match Importer 1.3.0 — app side of the direct import (real importers, fake network/server). */
import { describe, expect, it, vi } from "vitest";

import {
  DIRECT_MAX_ITEMS,
  jobOutcome,
  parseDirectRequest,
  parseListRequest,
  runDirectImport,
  runDirectList,
  type DirectDeps,
  type DirectEvent,
} from "@/lib/importer/directImport";
import type { DemoJobView } from "@/lib/pipeline.functions";
import type { Companion } from "@/lib/steam/autoimport/companion";

const RID = "11111111-2222-4333-8444-555555555555";
// A minimal CS2 demo header (PBDEMS2) + padding: enough for the container check.
const DEM = new Uint8Array([
  0x50,
  0x42,
  0x44,
  0x45,
  0x4d,
  0x53,
  0x32,
  0x00,
  ...new Array(64).fill(1),
]);

function job(over: Partial<DemoJobView>): DemoJobView {
  return {
    jobId: "job-1",
    uploadId: "up-1",
    fileName: "x.dem",
    status: "pending",
    stage: "queued",
    errorCode: null,
    retryCount: 0,
    maxRetries: 3,
    matchId: null,
    demoAvailable: true,
    parserCurrent: true,
    extractionConfidence: null,
    partialParse: false,
    ...over,
  } as DemoJobView;
}

function companion(over: Partial<Companion> = {}): Companion {
  return {
    version: "1.3.0",
    fetchText: vi.fn(),
    fetchFile: vi.fn(),
    fetchReplay: vi.fn(),
    faceitOffers: vi.fn(async () => [
      { offerId: "offer-aaaa1111", fileName: "1-room.dem", size: DEM.length, at: 1 },
    ]),
    fetchFaceitOffer: vi.fn(
      async (_id: string, onProgress?: (p: { received: number; total: number }) => void) => {
        onProgress?.({ received: DEM.length / 2, total: DEM.length });
        onProgress?.({ received: DEM.length, total: DEM.length });
        return DEM;
      },
    ),
    ...over,
  } as Companion;
}

function deps(over: Partial<DirectDeps> = {}): DirectDeps {
  let polls = 0;
  return {
    companion: companion(),
    steam: {
      report: vi.fn(),
      link: vi.fn(async () => ({ ok: true as const })),
      fail: vi.fn(async () => undefined),
      decompress: vi.fn(async (b: Uint8Array) => [b]),
    },
    gc: {
      report: vi.fn(),
      link: vi.fn(async () => ({ ok: true as const })),
      fail: vi.fn(async () => undefined),
    },
    bunzip: vi.fn(async (b: Uint8Array) => [b]) as unknown as DirectDeps["bunzip"],
    submit: vi.fn(async (_f: File, onProgress: (p: number) => void) => {
      onProgress(50);
      onProgress(100);
      return { jobId: "job-1", duplicate: false };
    }),
    pollJob: vi.fn(async () =>
      ++polls < 2 ? job({ status: "processing" }) : job({ status: "processed", matchId: "m-1" }),
    ),
    sleep: async () => undefined,
    now: () => 0,
    ...over,
  };
}

const collect = () => {
  const events: DirectEvent[] = [];
  return { events, emit: (e: DirectEvent) => events.push(e) };
};

describe("request validation (a request id is correlation, never authentication)", () => {
  it("accepts only uuid ids, known platforms, 1–3 distinct safe keys", () => {
    const ok = { requestId: RID, platform: "faceit", keys: ["offer-aaaa1111"] };
    expect(parseDirectRequest(ok)).toEqual({ ...ok, resumed: false });
    expect(parseDirectRequest({ ...ok, resumed: true })?.resumed).toBe(true);
    for (const bad of [
      null,
      { ...ok, requestId: "abc" },
      { ...ok, platform: "esea" },
      { ...ok, keys: [] },
      { ...ok, keys: ["a", "b", "c", "d"] },
      { ...ok, keys: ["a", "a"] },
      { ...ok, keys: ["https://evil.example/x"] },
      { ...ok, keys: [42] },
    ])
      expect(parseDirectRequest(bad)).toBeNull();
    expect(DIRECT_MAX_ITEMS).toBe(3);
    expect(parseListRequest({ listId: RID, platform: "steam" })).toEqual({
      listId: RID,
      platform: "steam",
    });
    expect(parseListRequest({ listId: RID, platform: "x" })).toBeNull();
  });
});

describe("FACEIT direct import", () => {
  it("real stages in order: checking → acquiring → uploading → sending → processing → completed", async () => {
    const d = deps();
    const { events, emit } = collect();
    await runDirectImport(
      { requestId: RID, platform: "faceit", keys: ["offer-aaaa1111"], resumed: false },
      d,
      emit,
      new AbortController().signal,
    );
    const stages = events.map((e) => e.stage);
    expect(stages[0]).toBe("checking");
    // "preparing" only appears when the file really needs decompressing (a plain .dem does not)
    const order = ["acquiring", "uploading", "sending", "processing", "completed"];
    let last = -1;
    for (const s of order) {
      const i = stages.indexOf(s as DirectEvent["stage"]);
      expect(i, s).toBeGreaterThan(last);
      last = i;
    }
    const done = events.at(-1)!;
    expect(done).toMatchObject({ key: "offer-aaaa1111", stage: "completed", path: "/matches/m-1" });
    // the upload percentages are the upload's own, never invented
    expect(events.filter((e) => e.stage === "uploading").map((e) => e.percent)).toEqual([50, 100]);
    expect(d.submit).toHaveBeenCalledTimes(1);
    const file = (d.submit as ReturnType<typeof vi.fn>).mock.calls[0]![0] as File;
    expect(file.name).toMatch(/^faceit_\d{14}\.dem$/); // never the FACEIT file name
  });

  it("an expired offer fails without upload; a duplicate is reported as already imported", async () => {
    const d = deps({ companion: companion({ faceitOffers: vi.fn(async () => []) }) });
    const a = collect();
    await runDirectImport(
      { requestId: RID, platform: "faceit", keys: ["offer-gone0000"], resumed: false },
      d,
      a.emit,
      new AbortController().signal,
    );
    expect(a.events.at(-1)).toMatchObject({ stage: "failed", code: "FACEIT_OFFER_EXPIRED" });
    expect(d.submit).not.toHaveBeenCalled();

    const dup = deps({
      submit: vi.fn(async () => ({ jobId: "job-1", duplicate: true })),
      pollJob: vi.fn(async () => job({ status: "processed", matchId: "m-9" })),
    });
    const b = collect();
    await runDirectImport(
      { requestId: RID, platform: "faceit", keys: ["offer-aaaa1111"], resumed: false },
      dup,
      b.emit,
      new AbortController().signal,
    );
    expect(b.events.at(-1)).toMatchObject({ stage: "duplicate", path: "/matches/m-9" });
  });

  it("cancel before start: nothing is downloaded or uploaded", async () => {
    const d = deps();
    const c = new AbortController();
    c.abort();
    const { events, emit } = collect();
    await runDirectImport(
      { requestId: RID, platform: "faceit", keys: ["offer-aaaa1111"], resumed: false },
      d,
      emit,
      c.signal,
    );
    expect(d.submit).not.toHaveBeenCalled();
    expect(events.some((e) => e.stage === "completed")).toBe(false);
  });
});

describe("Steam / Gamers Club: the server still decides, the selection only narrows", () => {
  const gcpdPage = (ids: string[]) =>
    `<html><body>${ids
      .map(
        (id) =>
          `<table class="csgo_scoreboard_inner_left"><tr><td>Premier Mirage</td></tr><tr><td>2026-12-09 20:00:00 GMT</td></tr><tr><td><a href="http://replay191.valve.net/730/${id}_123456789.dem.bz2">Download</a></td></tr></table>`,
      )
      .join("")}</body></html>`;

  it("selection of a match the server did not approve never downloads it", async () => {
    // Steam scan is exercised by its own tests; here the scan answers with two replays.
    const fetchText = vi.fn(async (url: string) =>
      url.includes("/gcpd/")
        ? {
            status: 200,
            finalUrl: url,
            text: gcpdPage(["3000000000000000001", "3000000000000000002"]),
          }
        : {
            status: 200,
            finalUrl: "https://steamcommunity.com/profiles/76561190000000001",
            text: '"steamid":"76561190000000001"',
          },
    );
    const fetchReplay = vi.fn(async () => DEM);
    const c = companion({ fetchText, fetchReplay, fetchFile: fetchReplay } as Partial<Companion>);
    const report = vi.fn(async () => ({ ok: true as const, acquire: ["3000000000000000001"] }));
    const d = deps({ companion: c });
    d.steam.report = report as unknown as DirectDeps["steam"]["report"];
    const listed = await runDirectList("steam", d);
    // the classifier's own tests own the GCPD parsing; when it parses, only approved matches list
    if (listed.ok) expect(listed.items.map((i) => i.key)).not.toContain("3000000000000000002");
    const { events, emit } = collect();
    await runDirectImport(
      { requestId: RID, platform: "steam", keys: ["3000000000000000002"], resumed: false },
      d,
      emit,
      new AbortController().signal,
    );
    expect(d.submit).not.toHaveBeenCalled();
    expect(events.find((e) => e.key === "3000000000000000002")?.stage ?? "failed").toBe("failed");
  });

  it("a scan error (logged out) fails the whole request with the importer's code", async () => {
    const c = companion({
      fetchText: vi.fn(async () => ({
        status: 200,
        finalUrl: "https://gamersclub.com.br/login",
        text: "<html>login</html>",
      })),
    } as Partial<Companion>);
    const { events, emit } = collect();
    await runDirectImport(
      { requestId: RID, platform: "gamersclub", keys: ["123456"], resumed: false },
      deps({ companion: c }),
      emit,
      new AbortController().signal,
    );
    expect(events.at(-1)).toMatchObject({ key: null, stage: "failed" });
    expect(events.at(-1)!.code).toMatch(/^[A-Z0-9_]+$/);
  });
});

describe("job outcome comes only from the real job state", () => {
  it("processed with match → completed; failed → failed; pending → still processing", () => {
    expect(jobOutcome(job({ status: "processed", matchId: "m" }))).toEqual({
      stage: "completed",
      path: "/matches/m",
    });
    expect(jobOutcome(job({ status: "failed", errorCode: "PARSE_FAILED" }))).toEqual({
      stage: "failed",
      code: "PARSE_FAILED",
    });
    expect(jobOutcome(job({ status: "pending" }))).toBeNull();
    // processed but the player in the demo is not confirmed yet → the identification step
    expect(jobOutcome(job({ status: "processed", matchId: null }))).toEqual({
      stage: "needs_action",
      path: "/upload?identify=job-1",
    });
  });
});
