import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import {
  AUTH_CODE_RE,
  classifyHistoryResponse,
  fetchNextShareCode,
  walkHistory,
} from "../historyApi.server";
import { decodeShareCode, encodeShareCode, isShareCode, maskShareCode } from "../shareCode";

const API_KEY = "DEVKEY0123456789ABCDEF0123456789";
const AUTH = "AB12-CD34E-FG56";
const STEAM = "76561198000000001";
const code = (n: number) =>
  encodeShareCode({
    matchId: String(3230642215713767580n + BigInt(n)),
    reservationId: "3230647599192768866",
    tvPort: 55788,
  });

describe("share code codec", () => {
  it("decodes the public reference vector (matchId and tvPort of akiver/csgo-sharecode's example)", () => {
    const d = decodeShareCode("CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK")!;
    expect(d.matchId).toBe("3230642215713767580");
    expect(d.tvPort).toBe(55788);
    // Pinned from this implementation (round-trips below); confirmed against a real code in Phase 1.
    expect(d.reservationId).toBe("3230647599455273103");
  });
  it("round-trips encode/decode", () => {
    for (const n of [0, 1, 999, 123456]) {
      const c = code(n);
      expect(isShareCode(c)).toBe(true);
      expect(encodeShareCode(decodeShareCode(c)!)).toBe(c);
    }
  });
  it.each([
    "",
    "CSGO-abc",
    "CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2x0",
    "csgo-GADqf-jjyJ8-cSP2r-smZRo-TO2xK",
    "CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xKK",
  ])("rejects malformed %j", (c) => {
    expect(isShareCode(c)).toBe(false);
    expect(decodeShareCode(c)).toBeNull();
  });
  it("masks a code for reports", () => {
    expect(maskShareCode("CSGO-GADqf-jjyJ8-cSP2r-smZRo-TO2xK")).toBe("CSGO-GADqf-…-TO2xK");
  });
});

describe("response classification (Valve contract)", () => {
  it("200 + nextcode → next; 202 or n/a → end of chain", () => {
    expect(classifyHistoryResponse(200, { result: { nextcode: code(1) } })).toEqual({
      kind: "next",
      httpStatus: 200,
      nextCode: code(1),
    });
    expect(classifyHistoryResponse(202, { result: { nextcode: "n/a" } }).kind).toBe("end_of_chain");
    expect(classifyHistoryResponse(200, { result: { nextcode: "n/a" } }).kind).toBe("end_of_chain");
  });
  it("200 without a code is an error, never a match nor the end", () => {
    expect(classifyHistoryResponse(200, {})).toMatchObject({
      kind: "error",
      reason: "provider_error",
    });
    expect(classifyHistoryResponse(200, { result: { nextcode: "CSGO-bad" } })).toMatchObject({
      kind: "error",
    });
  });
  it.each([
    [403, "authorization_invalid"],
    [412, "invalid_cursor"],
    [400, "invalid_cursor"],
    [401, "config_error"],
    [429, "rate_limited"],
    [500, "provider_error"],
    [503, "provider_error"],
  ])("%i → %s", (status, reason) => {
    expect(classifyHistoryResponse(status, null)).toMatchObject({ kind: "error", reason });
  });
});

describe("fetchNextShareCode", () => {
  it("sends the documented parameters and never exposes them in the result", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ result: { nextcode: code(2) } }), { status: 200 }),
    );
    const step = await fetchNextShareCode({
      apiKey: API_KEY,
      steamId64: STEAM,
      authCode: AUTH,
      knownCode: code(1),
      fetchImpl,
    });
    expect(step).toEqual({ kind: "next", httpStatus: 200, nextCode: code(2) });
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const url = new URL(call[0]);
    expect(url.origin + url.pathname).toBe(
      "https://api.steampowered.com/ICSGOPlayers_730/GetNextMatchSharingCode/v1",
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      key: API_KEY,
      steamid: STEAM,
      steamidkey: AUTH,
      knowncode: code(1),
    });
    expect(call[1].redirect).toBe("error");
    expect(JSON.stringify(step)).not.toContain(AUTH);
    expect(JSON.stringify(step)).not.toContain(API_KEY);
  });
  it("network failure / timeout → provider_error without leaking the URL", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error(`boom https://api.steampowered.com/...steamidkey=${AUTH}`);
    });
    const step = await fetchNextShareCode({
      apiKey: API_KEY,
      steamId64: STEAM,
      authCode: AUTH,
      knownCode: code(1),
      fetchImpl,
    });
    expect(step).toEqual({
      kind: "error",
      reason: "provider_error",
      httpStatus: null,
      retryAfterSec: null,
    });
    expect(JSON.stringify(step)).not.toContain(AUTH);
  });
  it("respects Retry-After on 429", async () => {
    const fetchImpl = vi.fn(
      async () => new Response("", { status: 429, headers: { "retry-after": "30" } }),
    );
    expect(
      await fetchNextShareCode({
        apiKey: API_KEY,
        steamId64: STEAM,
        authCode: AUTH,
        knownCode: code(1),
        fetchImpl,
      }),
    ).toEqual({
      kind: "error",
      reason: "rate_limited",
      httpStatus: 429,
      retryAfterSec: 30,
    });
  });
  it("validates inputs before calling Valve", async () => {
    const fetchImpl = vi.fn();
    expect(
      (
        await fetchNextShareCode({
          apiKey: "",
          steamId64: STEAM,
          authCode: AUTH,
          knownCode: code(1),
          fetchImpl,
        })
      ).kind,
    ).toBe("error");
    expect(
      await fetchNextShareCode({
        apiKey: API_KEY,
        steamId64: STEAM,
        authCode: "nope",
        knownCode: code(1),
        fetchImpl,
      }),
    ).toMatchObject({ reason: "authorization_invalid" });
    expect(
      await fetchNextShareCode({
        apiKey: API_KEY,
        steamId64: "123",
        authCode: AUTH,
        knownCode: code(1),
        fetchImpl,
      }),
    ).toMatchObject({ reason: "authorization_invalid" });
    expect(
      await fetchNextShareCode({
        apiKey: API_KEY,
        steamId64: STEAM,
        authCode: AUTH,
        knownCode: "CSGO-x",
        fetchImpl,
      }),
    ).toMatchObject({ reason: "invalid_cursor" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(AUTH_CODE_RE.test(AUTH)).toBe(true);
  });
});

describe("walkHistory (cursor safety)", () => {
  const chain = (n: number) => {
    // code(0) → code(1) → … → code(n) → end
    return vi.fn(async (url: string) => {
      const known = new URL(url).searchParams.get("knowncode")!;
      for (let i = 0; i < n; i++)
        if (known === code(i))
          return new Response(JSON.stringify({ result: { nextcode: code(i + 1) } }), {
            status: 200,
          });
      return new Response(JSON.stringify({ result: { nextcode: "n/a" } }), { status: 202 });
    });
  };
  const base = {
    apiKey: API_KEY,
    steamId64: STEAM,
    authCode: AUTH,
    sleep: async () => {},
    timeBudgetMs: 60_000,
  };

  it("walks to the end of the chain, persisting before advancing", async () => {
    const persisted: string[] = [];
    const r = await walkHistory({
      ...base,
      startCode: code(0),
      maxPages: 10,
      fetchImpl: chain(3) as never,
      onDiscovered: async (c) => void persisted.push(c),
    });
    expect(r).toMatchObject({
      discovered: [code(1), code(2), code(3)],
      lastConfirmedCode: code(3),
      stopReason: "end_of_chain",
      partial: false,
      pages: 4,
    });
    expect(persisted).toEqual(r.discovered);
  });

  it("page limit is PARTIAL and the cursor stays at the last confirmed code", async () => {
    const r = await walkHistory({
      ...base,
      startCode: code(0),
      maxPages: 2,
      fetchImpl: chain(5) as never,
      onDiscovered: async () => {},
    });
    expect(r).toMatchObject({
      discovered: [code(1), code(2)],
      lastConfirmedCode: code(2),
      stopReason: "page_limit",
      partial: true,
    });
  });

  it("a persistence failure (crash before persisting) never advances the cursor", async () => {
    let calls = 0;
    const r = await walkHistory({
      ...base,
      startCode: code(0),
      maxPages: 10,
      fetchImpl: chain(5) as never,
      onDiscovered: async () => {
        if (++calls === 2) throw new Error("db down");
      },
    });
    expect(r).toMatchObject({
      discovered: [code(1)],
      lastConfirmedCode: code(1),
      stopReason: "provider_error",
      partial: true,
    });
  });

  it("re-running from the confirmed cursor is idempotent (no lost or repeated match)", async () => {
    const seen = new Set<string>();
    const f = chain(4);
    const first = await walkHistory({
      ...base,
      startCode: code(0),
      maxPages: 2,
      fetchImpl: f as never,
      onDiscovered: async (c) => void seen.add(c),
    });
    const second = await walkHistory({
      ...base,
      startCode: first.lastConfirmedCode,
      maxPages: 10,
      fetchImpl: f as never,
      onDiscovered: async (c) => void seen.add(c),
    });
    expect([...first.discovered, ...second.discovered]).toEqual([
      code(1),
      code(2),
      code(3),
      code(4),
    ]);
    expect(seen.size).toBe(4);
    expect(second.stopReason).toBe("end_of_chain");
  });

  it("412 on the user's initial code → expired_initial_code; later → invalid_cursor", async () => {
    const f412 = vi.fn(async () => new Response("", { status: 412 }));
    expect(
      (
        await walkHistory({
          ...base,
          startCode: code(0),
          maxPages: 5,
          startIsInitialCode: true,
          fetchImpl: f412 as never,
          onDiscovered: async () => {},
        })
      ).stopReason,
    ).toBe("expired_initial_code");
    expect(
      (
        await walkHistory({
          ...base,
          startCode: code(0),
          maxPages: 5,
          fetchImpl: f412 as never,
          onDiscovered: async () => {},
        })
      ).stopReason,
    ).toBe("invalid_cursor");
  });

  it("stops on 403, rate limit, time budget, revocation and repeated pages", async () => {
    const f403 = vi.fn(async () => new Response("", { status: 403 }));
    expect(
      (
        await walkHistory({
          ...base,
          startCode: code(0),
          maxPages: 5,
          fetchImpl: f403 as never,
          onDiscovered: async () => {},
        })
      ).stopReason,
    ).toBe("authorization_invalid");
    const f429 = vi.fn(async () => new Response("", { status: 429 }));
    expect(
      (
        await walkHistory({
          ...base,
          startCode: code(0),
          maxPages: 5,
          fetchImpl: f429 as never,
          onDiscovered: async () => {},
        })
      ).stopReason,
    ).toBe("rate_limited");
    let t = 0;
    expect(
      (
        await walkHistory({
          ...base,
          startCode: code(0),
          maxPages: 50,
          timeBudgetMs: 5,
          now: () => (t += 3),
          fetchImpl: chain(50) as never,
          onDiscovered: async () => {},
        })
      ).stopReason,
    ).toBe("time_budget");
    let allowed = 2;
    const revoked = await walkHistory({
      ...base,
      startCode: code(0),
      maxPages: 50,
      shouldContinue: async () => allowed-- > 0,
      fetchImpl: chain(50) as never,
      onDiscovered: async () => {},
    });
    expect(revoked).toMatchObject({ stopReason: "revoked", discovered: [code(1), code(2)] });
    const loop = vi.fn(
      async () => new Response(JSON.stringify({ result: { nextcode: code(0) } }), { status: 200 }),
    );
    expect(
      (
        await walkHistory({
          ...base,
          startCode: code(0),
          maxPages: 5,
          fetchImpl: loop as never,
          onDiscovered: async () => {},
        })
      ).stopReason,
    ).toBe("provider_error");
  });

  it("never logs (no console calls) and the module never references console", async () => {
    const spy = vi.spyOn(console, "log");
    await walkHistory({
      ...base,
      startCode: code(0),
      maxPages: 3,
      fetchImpl: chain(2) as never,
      onDiscovered: async () => {},
    });
    expect(spy).not.toHaveBeenCalled();
    expect(readFileSync("src/lib/steam/autoimport/historyApi.server.ts", "utf8")).not.toMatch(
      /console\./,
    );
  });
});
