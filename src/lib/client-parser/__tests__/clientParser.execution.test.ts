/**
 * P1.1 Frente B/C — outcome state machine and list normalization, with a synthetic host.
 * These tests prove the decision logic only; they are not DEM or parity evidence.
 */
import { describe, expect, it } from "vitest";
import {
  CLIENT_REQUIRED_RESULTS,
  countValidatorNodes,
  executeClientParse,
  summarizeColumnTable,
  parserErrorKind,
  type ClientParseHost,
  type ClientParserApi,
} from "../clientParser.execution";
import { ClientParserError } from "../clientParser.errors";
import { buildClientParserManifest } from "../clientParser.manifest";
import {
  CLIENT_PARSER_ARTIFACT_PROVENANCE,
  CLIENT_REQUIRED_RUNTIME_EXPORTS,
  inspectRuntimeSurface,
} from "../clientParser.runtime";
import { validateClientParserResult } from "../clientParser.validator.server";
import {
  compareCodeUnits,
  normalizeParserNameList,
  toPlainParserValue,
} from "../clientParser.normalize";
import { stableClientJson } from "../clientParser.hash";

type Responses = Partial<Record<ClientParserApi, () => unknown>>;

function entityNotFound() {
  // wasm-bindgen JsError surfaces as an Error whose message is the Rust error name.
  return new Error("EntityNotFound");
}

function columns(rows = 3) {
  const make = (value: (i: number) => unknown) => Array.from({ length: rows }, (_, i) => value(i));
  return new Map<string, unknown[]>([
    ["grenade_entity_id", make((i) => 200 + i)],
    ["grenade_type", make(() => "CSmokeGrenadeProjectile")],
    ["name", make(() => "Player")],
    ["steamid", make(() => "76561198000000000")],
    ["tick", make((i) => 100 + i)],
    ["x", make((i) => (i === 0 ? null : 1.5))],
    ["y", make(() => 2.5)],
    ["z", make(() => 3.5)],
  ]);
}

function eventRow(name: string, tick: number, extra: Record<string, unknown> = {}) {
  return new Map<string, unknown>([["event_name", name], ["tick", tick], ...Object.entries(extra)]);
}

function healthy(): Required<Responses> {
  return {
    parseHeader: () =>
      new Map<string, unknown>([
        ["map_name", "de_cache"],
        ["patch_version", "14180"],
        ["demo_file_stamp", "PBDEMS2\u0000"],
      ]),
    listGameEvents: () => ["round_end", "player_death", "round_start", "round_end"],
    listUpdatedFields: () => ["m_iHealth", "m_ArmorValue"],
    parseEvents: () => [
      eventRow("round_start", 10, { round: 1 }),
      eventRow("player_death", 40, { attacker_steamid: "1" }),
      eventRow("round_end", 90, { winner: 2 }),
    ],
    parseGrenadesColumns: () => columns(),
    parseTicks: () => [
      new Map<string, unknown>([
        ["tick", 10],
        ["health", 100],
      ]),
    ],
  };
}

function host(responses: Responses, options: { cancelAfter?: number } = {}) {
  const calls: Array<{ api: ClientParserApi; args: unknown[] }> = [];
  let checks = 0;
  const value: ClientParseHost = {
    async call(api, args) {
      calls.push({ api, args });
      const respond = responses[api];
      if (!respond) throw new Error("NotMocked");
      return { value: respond(), durationMs: 1, wasmMemoryBytes: 65_536 };
    },
    progress() {},
    assertActive() {
      checks += 1;
      if (options.cancelAfter !== undefined && checks > options.cancelAfter)
        throw new ClientParserError("CLIENT_CANCELLED");
    },
    now: () => 0,
  };
  return { value, calls };
}

const SURFACE_EXPORTS = Object.fromEntries(
  CLIENT_REQUIRED_RUNTIME_EXPORTS.map((name) => [name, () => {}]),
);

function request() {
  const sha256 = "a".repeat(64);
  return {
    file: { name: "fixture.dem", size: 42, lastModified: 1 },
    authorization: {
      authorizedDemo: true as const,
      provenance: "LOCAL_USER_SELECTION" as const,
      filename: "fixture.dem",
      sha256,
      sizeBytes: 42,
      source: "LOCAL_FILE" as const,
      authorizationRef: "local-selection:test",
      receivedAt: "2026-12-11T00:00:00.000Z",
    },
    hashDurationMs: 1,
    wasmLoadMs: 1,
    runtimeSurface: inspectRuntimeSurface(SURFACE_EXPORTS),
    artifact: CLIENT_PARSER_ARTIFACT_PROVENANCE,
  };
}

async function run(responses: Responses, options?: { cancelAfter?: number }) {
  const h = host(responses, options);
  const result = await executeClientParse(h.value, request());
  return { result, calls: h.calls };
}

describe("P1.1 outcome state machine", () => {
  it("is COMPLETE only when every required result exists, and the server accepts it", async () => {
    const { result, calls } = await run(healthy());
    expect(result.processingStatus).toBe("COMPLETE");
    expect(result.failures).toEqual([]);
    expect(calls.map((call) => call.api)).toEqual([
      "parseHeader",
      "listGameEvents",
      "listUpdatedFields",
      "parseEvents",
      "parseTicks",
      "parseGrenadesColumns",
    ]);
    expect(result.grenadeEvidence).toMatchObject({
      status: "AVAILABLE",
      count: 3,
      semanticStatus: "PASS",
    });
    // Row-major sample shape: the null x of row 0 is omitted, not turned into 0.
    expect(result.grenadeEvidence.samples[0]).not.toHaveProperty("x");
    expect(result.playerInventory).toMatchObject({
      status: "UNAVAILABLE",
      identityAuthority: "SERVER",
    });
    const envelope = { result, manifest: buildClientParserManifest(result) };
    const decision = validateClientParserResult(envelope);
    expect(decision).toMatchObject({
      accepted: true,
      trustLevel: "UNTRUSTED_CLIENT_RESULT_VALIDATED",
    });
    expect(decision.reasonCode).toBeUndefined();
  });

  it("uses one parseEvents pass with the union of catalogue requests and a 5-argument tick call", async () => {
    const { calls } = await run(healthy());
    const events = calls.find((call) => call.api === "parseEvents");
    // Every catalogue event is requested (round_end is synthesized and never listed),
    // plus discovered events outside the catalogue, in catalogue order.
    const requested = events?.args[0] as string[];
    expect(requested).toEqual(expect.arrayContaining(["player_death", "round_start", "round_end"]));
    expect(new Set(requested).size).toBe(requested.length);
    const ticks = calls.find((call) => call.api === "parseTicks");
    expect(ticks?.args).toHaveLength(4);
    expect(ticks?.args[1]).toEqual(new Int32Array([10, 50, 90]));
    expect(ticks?.args[2]).toEqual([]);
    expect(ticks?.args[3]).toBe(false);
  });

  it("parses round_end even when listGameEvents does not list it (synthesized event)", async () => {
    const { result } = await run({
      ...healthy(),
      listGameEvents: () => ["player_death", "round_start"],
    });
    expect(result.processingStatus).toBe("COMPLETE");
    expect(result.parsedEventInventory.find((item) => item.name === "round_end")).toMatchObject({
      status: "PRESENT_AND_PARSED",
      count: 1,
    });
    expect(result.parsedEventInventory.find((item) => item.name === "bomb_planted")).toMatchObject({
      status: "NOT_PRESENT",
      count: null,
    });
  });

  it("turns EntityNotFound in parseEvents into PARTIAL with stage and parser error kind", async () => {
    const { result } = await run({
      ...healthy(),
      parseEvents: () => {
        throw entityNotFound();
      },
    });
    expect(result.processingStatus).toBe("PARTIAL");
    expect(result.failures).toContainEqual({
      stage: "PARSING_EVENTS",
      api: "parseEvents",
      requirement: "EVENTS",
      code: "CLIENT_PARSE_FAILED",
      parserErrorKind: "EntityNotFound",
      eventName: null,
    });
    // No silent empty table: present events are PRESENT_BUT_FAILED with no count.
    expect(result.parsedEventInventory.find((item) => item.name === "round_end")).toMatchObject({
      status: "PRESENT_BUT_FAILED",
      count: null,
    });
    expect(result.roundSummary).toEqual({ status: "UNAVAILABLE", count: null });
    const envelope = { result, manifest: buildClientParserManifest(result) };
    expect(validateClientParserResult(envelope)).toMatchObject({
      accepted: false,
      reasonCode: "CLIENT_PARSE_PARTIAL",
    });
  });

  it("fails (never COMPLETE) when parseHeader throws", async () => {
    await expect(
      run({
        ...healthy(),
        parseHeader: () => {
          throw entityNotFound();
        },
      }),
    ).rejects.toMatchObject({ code: "CLIENT_DEMO_PARSE_FAILED", stage: "PARSING_HEADER" });
  });

  it.each([
    ["an empty Map", () => new Map()],
    ["an empty object", () => ({})],
    ["a header without map_name", () => new Map([["patch_version", "14180"]])],
    ["a non-object", () => ["de_cache"]],
  ])("fails (never COMPLETE) on %s as header", async (_label, header) => {
    await expect(run({ ...healthy(), parseHeader: header })).rejects.toMatchObject({
      code: "CLIENT_DEMO_PARSE_FAILED",
      stage: "PARSING_HEADER",
    });
  });

  it("marks a grenade failure as PARTIAL instead of an empty table", async () => {
    const { result } = await run({
      ...healthy(),
      parseGrenadesColumns: () => {
        throw entityNotFound();
      },
    });
    expect(result.processingStatus).toBe("PARTIAL");
    expect(result.grenadeEvidence).toMatchObject({ status: "PARSE_FAILED", count: null });
    expect(result.failures.map((item) => item.requirement)).toEqual(["GRENADES"]);
  });

  it.each([
    ["listGameEvents returns a non-list", { listGameEvents: () => "round_end" }, "EVENT_INVENTORY"],
    [
      "listUpdatedFields fails",
      {
        listUpdatedFields: () => {
          throw entityNotFound();
        },
      },
      "UPDATED_FIELD_INVENTORY",
    ],
    [
      "parseEvents has no player_death rows",
      { parseEvents: () => [eventRow("round_end", 90), eventRow("round_start", 10)] },
      "ROUND_EVENTS",
    ],
    ["parseTicks returns no rows", { parseTicks: () => [] }, "TICK_PROBE"],
    [
      "grenade columns lack a required column",
      { parseGrenadesColumns: () => new Map([["tick", [1]]]) },
      "GRENADES",
    ],
    [
      "grenade columns have unequal lengths",
      {
        parseGrenadesColumns: () =>
          new Map([
            ["tick", [1, 2]],
            ["x", [1]],
          ]),
      },
      "GRENADES",
    ],
  ] as const)("is PARTIAL when %s", async (_label, override, requirement) => {
    const { result } = await run({ ...healthy(), ...(override as Responses) });
    expect(result.processingStatus).toBe("PARTIAL");
    expect(result.failures.map((item) => item.requirement)).toContain(requirement);
  });

  it("keeps every failure of a multi-failure run", async () => {
    const { result } = await run({
      ...healthy(),
      listUpdatedFields: () => {
        throw entityNotFound();
      },
      parseGrenadesColumns: () => {
        throw new Error("EntityNotFound: private detail /home/user/x.dem");
      },
    });
    expect(result.processingStatus).toBe("PARTIAL");
    expect(result.failures.map((item) => item.requirement)).toEqual([
      "UPDATED_FIELD_INVENTORY",
      "GRENADES",
    ]);
    // Only the identifier-shaped error name survives; no free text, no paths.
    expect(JSON.stringify(result.failures)).not.toContain("/home/user");
    expect(result.failures[1]?.parserErrorKind).toBe("EntityNotFound");
  });

  it("keeps cancellation distinct from failure", async () => {
    await expect(run(healthy(), { cancelAfter: 2 })).rejects.toMatchObject({
      code: "CLIENT_CANCELLED",
    });
  });

  it.each([
    [new WebAssembly.RuntimeError("unreachable"), "CLIENT_WASM_RUNTIME_TRAP"],
    [
      new RangeError("WebAssembly.Memory.grow(): Maximum memory size exceeded"),
      "CLIENT_WASM_MEMORY_FAILURE",
    ],
  ])("fails the whole parse on a fatal WASM error (%s)", async (error, code) => {
    await expect(
      run({
        ...healthy(),
        parseGrenadesColumns: () => {
          throw error;
        },
      }),
    ).rejects.toMatchObject({ code, stage: "BUILDING_RESULT" });
  });

  it("propagates a host-level WASM instantiation failure as FAILED with its stage", async () => {
    const h = host(healthy());
    h.value.call = async () => {
      throw new ClientParserError("CLIENT_WASM_INIT_FAILED");
    };
    await expect(executeClientParse(h.value, request())).rejects.toMatchObject({
      code: "CLIENT_WASM_INIT_FAILED",
      stage: "PARSING_HEADER",
    });
  });

  it("declares every required result", () => {
    expect(CLIENT_REQUIRED_RESULTS).toEqual([
      "HEADER",
      "EVENT_INVENTORY",
      "UPDATED_FIELD_INVENTORY",
      "EVENTS",
      "ROUND_EVENTS",
      "GRENADES",
      "TICK_PROBE",
    ]);
  });

  it("extracts only identifier-shaped parser error names", () => {
    expect(parserErrorKind(new Error("EntityNotFound"))).toBe("EntityNotFound");
    expect(parserErrorKind(new Error('UnknownPropName("x")'))).toBe("UnknownPropName");
    expect(parserErrorKind(new Error("https://private.test/x"))).toBeNull();
    expect(parserErrorKind(new Error(""))).toBeNull();
  });
});

describe("P1.1 bounded samples on real-sized tables", () => {
  it("keeps round boundaries, stays within the validator budget and is accepted", async () => {
    const wide = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [`f${i}`, i]));
    const { result } = await run({
      ...healthy(),
      parseEvents: () => [
        ...Array.from({ length: 5_000 }, (_, i) => eventRow("player_death", 100 + i, wide)),
        ...Array.from({ length: 30 }, (_, i) =>
          eventRow("round_start", 50 + i * 200, { round: i + 1 }),
        ),
        ...Array.from({ length: 30 }, (_, i) =>
          eventRow("round_end", 150 + i * 200, { winner: 2 }),
        ),
      ],
    });
    expect(result.processingStatus).toBe("COMPLETE");
    // Counts come from the full table, never from samples.
    expect(result.parsedEventInventory.find((item) => item.name === "player_death")?.count).toBe(
      5_000,
    );
    const sampled = new Set(result.selectedEventSamples.map((item) => item.eventName));
    expect(sampled).toEqual(new Set(["round_start", "round_end", "player_death"]));
    expect(result.roundEvidence).toHaveLength(30);
    expect(countValidatorNodes(result)).toBeLessThanOrEqual(19_000);
    const envelope = JSON.parse(
      JSON.stringify({ result, manifest: buildClientParserManifest(result) }),
    );
    expect(validateClientParserResult(envelope)).toEqual({
      accepted: true,
      trustLevel: "UNTRUSTED_CLIENT_RESULT_VALIDATED",
      canonicalAdmission: "BLOCKED",
      persisted: false,
    });
  });
});

describe("P1.1 G8 column summary inside the step Worker", () => {
  it("gives the same result as the raw table (only the summary crosses Workers)", async () => {
    const raw = await run(healthy());
    const summary = summarizeColumnTable(columns(), 256);
    expect(summary).toMatchObject({ kind: "COLUMN_TABLE_SUMMARY", rows: 3 });
    const viaSummary = await run({ ...healthy(), parseGrenadesColumns: () => summary });
    expect(viaSummary.result.resultDigest).toBe(raw.result.resultDigest);
    expect(viaSummary.result.grenadeEvidence).toEqual(raw.result.grenadeEvidence);
    expect(summarizeColumnTable({ kind: "COLUMN_TABLE_SUMMARY", digest: "x" }, 256)).toBeNull();
  });
});

describe("P1.1 parseEvents projection", () => {
  it("projects union fields back to each event's own request", async () => {
    const { result, calls } = await run({
      ...healthy(),
      parseEvents: () => [
        eventRow("round_start", 10, { round: 1 }),
        // A union-requested field that player_death did not request must not appear in its table.
        eventRow("player_death", 40, { attacker_steamid: "1", user_game_time: 1, game_time: 1 }),
        eventRow("round_end", 90, { winner: 2 }),
      ],
    });
    const union = [
      ...(calls.find((call) => call.api === "parseEvents")?.args[1] as string[]),
      ...(calls.find((call) => call.api === "parseEvents")?.args[2] as string[]),
    ];
    const death = result.parsedEventInventory.find((item) => item.name === "player_death");
    const requested = [
      ...(death?.requestedPlayerFields ?? []),
      ...(death?.requestedOtherFields ?? []),
    ];
    for (const field of death?.fields ?? [])
      expect(union.includes(field) && !requested.includes(field)).toBe(false);
  });
});

describe("P1.1 deterministic lists and digests (P1-F11)", () => {
  it("keeps call durations out of the semantic digest", async () => {
    const slow = host(healthy());
    const base = slow.value.call;
    slow.value.call = async (api, args) => ({ ...(await base(api, args)), durationMs: 999 });
    const first = await run(healthy());
    const second = await executeClientParse(slow.value, request());
    expect(second.parser.apiCalls[0]?.durationMs).toBe(999);
    expect(second.resultDigest).toBe(first.result.resultDigest);
  });

  it("normalizes the same items in any order to the same list, keeping duplicates", () => {
    const a = normalizeParserNameList(["round_end", "Player_death", "round_end", "_x", "bomb"]);
    const b = normalizeParserNameList(["bomb", "round_end", "_x", "round_end", "Player_death"]);
    expect(a).toEqual(b);
    expect(a).toEqual(["Player_death", "_x", "bomb", "round_end", "round_end"]);
    expect(normalizeParserNameList(["a", "b"])).not.toEqual(normalizeParserNameList(["a", "c"]));
    expect(normalizeParserNameList(["a", 1])).toBeNull();
    expect(normalizeParserNameList("a")).toBeNull();
  });

  it("orders by UTF-16 code units, independent of locale", () => {
    const words = ["é", "e", "Z", "a", "_", "ä"];
    expect([...words].sort(compareCodeUnits)).toEqual(["Z", "_", "a", "e", "ä", "é"]);
  });

  it("does not depend on Map insertion order", () => {
    const first = new Map<string, unknown>([
      ["b", 1],
      [
        "a",
        new Map([
          ["d", 2],
          ["c", 3],
        ]),
      ],
    ]);
    const second = new Map<string, unknown>([
      [
        "a",
        new Map([
          ["c", 3],
          ["d", 2],
        ]),
      ],
      ["b", 1],
    ]);
    expect(stableClientJson(toPlainParserValue(first))).toBe(
      stableClientJson(toPlainParserValue(second)),
    );
  });

  it("produces identical inventories and digests when the parser returns lists in another order", async () => {
    const first = await run(healthy());
    const second = await run({
      ...healthy(),
      listGameEvents: () => ["round_start", "round_end", "round_end", "player_death"],
      listUpdatedFields: () => ["m_ArmorValue", "m_iHealth"],
      parseHeader: () =>
        new Map<string, unknown>([
          ["demo_file_stamp", "PBDEMS2\u0000"],
          ["patch_version", "14180"],
          ["map_name", "de_cache"],
        ]),
    });
    expect(second.result.eventDiscovery.discoveredEventsRaw).toEqual(
      first.result.eventDiscovery.discoveredEventsRaw,
    );
    expect(first.result.eventDiscovery.discoveredEventsRaw).toEqual([
      "player_death",
      "round_end",
      "round_end",
      "round_start",
    ]);
    expect(first.result.eventDiscovery.duplicateEventCount).toBe(1);
    expect(second.result.resultDigest).toBe(first.result.resultDigest);
    const changed = await run({ ...healthy(), listUpdatedFields: () => ["m_iHealth"] });
    expect(changed.result.resultDigest).not.toBe(first.result.resultDigest);
  });

  it("does not change counts or parsing calls when lists are normalized", async () => {
    const first = await run(healthy());
    const reordered = await run({
      ...healthy(),
      listGameEvents: () => ["round_start", "round_end", "player_death", "round_end"],
    });
    expect(reordered.calls.map((call) => call.args)).toEqual(first.calls.map((call) => call.args));
    expect(reordered.result.parsedEventInventory).toEqual(first.result.parsedEventInventory);
    expect(reordered.result.grenadeEvidence.count).toBe(first.result.grenadeEvidence.count);
  });
});
