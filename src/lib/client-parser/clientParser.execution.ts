/**
 * P1.1 — browser parse orchestration with an explicit outcome.
 *
 * The Worker only supplies a host (fresh WASM instance per call, progress, cancellation).
 * Everything that decides COMPLETE / PARTIAL / FAILED lives here so it can be tested
 * without a browser.
 *
 * Outcomes:
 * - FAILED (throws ClientParserError with a stage): WASM trap or memory failure, header
 *   call failure, empty or invalid header. No result is produced.
 * - CANCELLED (throws CLIENT_CANCELLED): host.assertActive() failed between steps.
 * - PARTIAL: a header exists but at least one CLIENT_REQUIRED_RESULTS item is missing.
 *   The result carries every failure (stage, api, requirement, code, parser error kind).
 * - COMPLETE: every CLIENT_REQUIRED_RESULTS item was produced. Nothing is defaulted:
 *   a failed call is recorded as a failure, never replaced by an empty array or zero.
 */
import { sha256Text, stableClientJson, computeClientResultDigest } from "./clientParser.hash";
import { Sha256 } from "@/lib/pipeline/sha256";
import { ClientParserError, fatalWasmErrorCode } from "./clientParser.errors";
import {
  CLIENT_LIST_ORDER,
  normalizeParserNameList,
  toPlainParserValue,
} from "./clientParser.normalize";
import {
  CLIENT_AUDIT_CATALOG_DIGEST,
  CLIENT_PRIORITY_EVENTS,
  CLIENT_RUNTIME_TICK_PROPERTIES,
  eventFieldRequest,
  headerEvidence,
} from "./clientParser.audit";
import { capabilitiesForSurface, CLIENT_PARSER_ARTIFACT_PROVENANCE } from "./clientParser.runtime";
import type { ClientParserStage } from "./clientParser.protocol";
import {
  CLIENT_EVENT_INVENTORY_LIMIT,
  CLIENT_EVENT_SAMPLE_LIMIT,
  CLIENT_GRENADE_SAMPLE_LIMIT,
  CLIENT_PARSER_BUILD_IDENTITY,
  CLIENT_PARSER_CATALOG_VERSION,
  CLIENT_PARSER_NAME,
  CLIENT_PARSER_RUNTIME,
  CLIENT_PARSER_SCHEMA_VERSION,
  CLIENT_PARSER_VERSION,
  CLIENT_RESULT_MAX_BYTES,
  CLIENT_RESULT_MAX_NODES,
  type ClientApiCallEvidence,
  type ClientDemoAuthorization,
  type ClientEventSample,
  type ClientParseFailure,
  type ClientParseResult,
  type ClientParserArtifactProvenance,
  type ClientParserErrorCode,
  type ClientRuntimeSurface,
} from "./clientParser.types";

/** Results without which a browser parse is not COMPLETE (derived in the P1.1 report §8). */
export const CLIENT_REQUIRED_RESULTS = [
  "HEADER",
  "EVENT_INVENTORY",
  "UPDATED_FIELD_INVENTORY",
  "EVENTS",
  "ROUND_EVENTS",
  "GRENADES",
  "TICK_PROBE",
] as const;
export type ClientRequiredResult = (typeof CLIENT_REQUIRED_RESULTS)[number];

/** Events whose absence makes the event domain unusable for every round/kill metric. */
export const CLIENT_REQUIRED_EVENTS = ["round_end", "player_death"] as const;
export const CLIENT_GRENADE_REQUIRED_COLUMNS = [
  "grenade_entity_id",
  "grenade_type",
  "name",
  "steamid",
  "tick",
  "x",
  "y",
  "z",
] as const;
const GRENADE_DIGEST_BATCH_ROWS = 65_536;

export type ClientParserApi =
  | "parseHeader"
  | "listGameEvents"
  | "listUpdatedFields"
  | "parseEvents"
  | "parseGrenadesColumns"
  | "parseTicks";

export interface ClientParseCallResult {
  value: unknown;
  durationMs: number;
  wasmMemoryBytes: number | null;
}

export interface ClientParseHost {
  /** Runs one API call on a fresh WASM instance with the demo preloaded. */
  call(api: ClientParserApi, args: unknown[]): Promise<ClientParseCallResult>;
  progress(stage: ClientParserStage, value: number): void;
  /** Throws CLIENT_CANCELLED when the request was cancelled. */
  assertActive(): void;
  now(): number;
}

export interface ClientParseRequest {
  file: { name: string; size: number; lastModified: number };
  authorization: ClientDemoAuthorization;
  hashDurationMs: number;
  wasmLoadMs: number;
  runtimeSurface: ClientRuntimeSurface;
  artifact: ClientParserArtifactProvenance;
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** Only an identifier-shaped first token of a parser error survives (e.g. EntityNotFound). */
export function parserErrorKind(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const trimmed = message.trim();
  const token = trimmed.split(/[\s:(]/)[0] ?? "";
  if (trimmed.slice(token.length).startsWith("://")) return null;
  return IDENTIFIER.test(token) ? token : null;
}

function safeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function rowObjects(value: unknown): Array<Record<string, unknown>> | null {
  const plain = toPlainParserValue(value);
  if (!Array.isArray(plain)) return null;
  if (!plain.every((row) => row && typeof row === "object" && !Array.isArray(row))) return null;
  return plain as Array<Record<string, unknown>>;
}

function encodedBytes(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Streaming SHA-256 over a column table without materializing its JSON. */
export function digestColumnTable(columns: Record<string, unknown[]>, rows: number) {
  const names = Object.keys(columns).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const hasher = new Sha256();
  const encoder = new TextEncoder();
  let bytes = 0;
  const feed = (text: string) => {
    const chunk = encoder.encode(text);
    bytes += chunk.byteLength;
    hasher.update(chunk);
  };
  const replacer = (_key: string, value: unknown) =>
    typeof value === "number" && !Number.isFinite(value) ? `__non_finite:${String(value)}` : value;
  feed(`grenade-columns-v1:${JSON.stringify(names)}:${rows}`);
  for (const name of names) {
    const column = columns[name] ?? [];
    feed(`\n${JSON.stringify(name)}:`);
    for (let start = 0; start < rows; start += GRENADE_DIGEST_BATCH_ROWS)
      feed(JSON.stringify(column.slice(start, start + GRENADE_DIGEST_BATCH_ROWS), replacer));
  }
  return { digest: hasher.hex(), bytes };
}

function columnTable(value: unknown): { columns: Record<string, unknown[]>; rows: number } | null {
  let entries: Array<[string, unknown]>;
  if (value instanceof Map) entries = [...value.entries()].map(([k, v]) => [String(k), v]);
  else if (value && typeof value === "object" && !Array.isArray(value))
    entries = Object.entries(value as Record<string, unknown>);
  else return null;
  if (entries.length === 0) return null;
  const columns: Record<string, unknown[]> = {};
  let rows: number | null = null;
  for (const [name, column] of entries) {
    if (!Array.isArray(column)) return null;
    if (rows !== null && column.length !== rows) return null;
    rows = column.length;
    columns[name] = column;
  }
  return { columns, rows: rows ?? 0 };
}

function roundEvidenceFromSamples(
  samples: ClientEventSample[],
): ClientParseResult["roundEvidence"] {
  const starts = samples.filter(
    (sample): sample is ClientEventSample & { tick: number } =>
      sample.eventName === "round_start" && sample.tick !== null,
  );
  const ends = samples.filter(
    (sample): sample is ClientEventSample & { tick: number } =>
      sample.eventName === "round_end" && sample.tick !== null,
  );
  return starts.map((start, index) => {
    const nextStartTick = starts[index + 1]?.tick ?? null;
    const end = ends.find(
      (candidate) =>
        candidate.tick >= start.tick && (nextStartTick === null || candidate.tick < nextStartTick),
    );
    const startTick = start.tick;
    const endTick = end?.tick ?? null;
    const winnerSideValue = end?.fields["winner_side"] ?? end?.fields["winner_team"];
    return {
      derivedRoundIndex: index + 1,
      observedRoundNumber: safeNumber(
        start.fields["round"] ?? start.fields["round_number"] ?? start.fields["round_number_real"],
      ),
      startTick,
      endTick,
      duration: endTick === null ? null : endTick - startTick,
      winnerSlot: safeNumber(end?.fields["winner"] ?? end?.fields["winner_slot"]),
      winnerSide: typeof winnerSideValue === "string" ? winnerSideValue : null,
      reason: typeof end?.fields["reason"] === "string" ? end.fields["reason"] : null,
      eventsCount: samples.filter(
        (sample) =>
          sample.tick !== null &&
          sample.tick >= startTick &&
          (endTick === null || sample.tick <= endTick),
      ).length,
      completeness:
        endTick === null
          ? "MISSING_END"
          : ends.filter((item) => item.tick === endTick).length > 1
            ? "AMBIGUOUS"
            : "COMPLETE",
      source: "round_start+round_end",
      evidenceScope: "BOUNDED_REFERENCE",
      sampleLimit: CLIENT_EVENT_SAMPLE_LIMIT,
      sampled: true,
      complete: false,
      evidenceRef: `round:${index + 1}:${startTick}:${endTick ?? "missing"}`,
    };
  });
}

/** Same accounting as the server validator's inspectShape (objects and arrays count twice). */
export function countValidatorNodes(value: unknown): number {
  if (Array.isArray(value))
    return value.reduce((sum: number, item) => sum + countValidatorNodes(item), 2);
  if (value && typeof value === "object")
    return Object.values(value as Record<string, unknown>).reduce(
      (sum: number, item) => sum + countValidatorNodes(item),
      2,
    );
  return 1;
}

/**
 * Bounded, deterministic event samples that always fit the server validator's node budget.
 * Round boundaries come first (round evidence is derived from them), then one row per
 * event in catalogue order, round-robin, until CLIENT_EVENT_SAMPLE_LIMIT rows or the
 * node budget is reached. Counts are never derived from samples.
 */
function fillEventSamples(
  result: ClientParseResult,
  source: Map<string, Array<Record<string, unknown>>>,
): void {
  const budget = CLIENT_RESULT_MAX_NODES - 1_000 - countValidatorNodes(result);
  let used = 0;
  const take = (eventName: string, row: Record<string, unknown>) => {
    const sample: ClientEventSample = { eventName, tick: safeNumber(row["tick"]), fields: row };
    const cost = countValidatorNodes(sample) + 1;
    if (result.selectedEventSamples.length >= CLIENT_EVENT_SAMPLE_LIMIT || used + cost > budget)
      return false;
    result.selectedEventSamples.push(sample);
    used += cost;
    return true;
  };
  for (const name of ["round_start", "round_end"])
    for (const row of source.get(name) ?? []) if (!take(name, row)) break;
  const others = [...source.keys()].filter(
    (name) => name !== "round_start" && name !== "round_end",
  );
  for (let index = 0; ; index += 1) {
    let progressed = false;
    for (const name of others) {
      const row = source.get(name)?.[index];
      if (!row) continue;
      if (!take(name, row)) return finish();
      progressed = true;
    }
    if (!progressed) break;
  }
  finish();
  function finish() {
    result.roundEvidence = roundEvidenceFromSamples(result.selectedEventSamples);
    // Round evidence is derived after sampling; trim the newest samples until the whole
    // result fits (manifest and envelope are covered by the 1,000-node margin).
    while (
      result.selectedEventSamples.length > 0 &&
      countValidatorNodes(result) > CLIENT_RESULT_MAX_NODES - 1_000
    ) {
      result.selectedEventSamples.splice(
        -Math.max(1, Math.ceil(result.selectedEventSamples.length / 20)),
      );
      result.roundEvidence = roundEvidenceFromSamples(result.selectedEventSamples);
    }
    result.coverage.sampledEvents = result.selectedEventSamples.length > 0;
  }
}

export async function executeClientParse(
  host: ClientParseHost,
  request: ClientParseRequest,
): Promise<ClientParseResult> {
  const started = host.now();
  const demoSha256 = request.authorization.sha256;
  const failures: ClientParseFailure[] = [];
  const apiCalls: ClientApiCallEvidence[] = [];
  let peakWasmBytes: number | null = null;

  const evidence = (
    api: string,
    detail: Partial<ClientApiCallEvidence> & { succeeded: boolean; error?: unknown },
  ): ClientApiCallEvidence => {
    const { succeeded, error, ...rest } = detail;
    return {
      api,
      exportPresent: request.runtimeSurface.observedExports.includes(api),
      callAttempted: true,
      callSucceeded: succeeded,
      status: succeeded ? "CALL_SUCCEEDED" : "CALL_FAILED",
      errorType: succeeded ? null : error instanceof Error ? error.name : "UnknownError",
      errorMessage: succeeded ? null : "CLIENT_PARSE_FAILED",
      durationMs: null,
      resultBytes: null,
      normalizedDigest: null,
      eventName: null,
      requestedPlayerFields: [],
      requestedOtherFields: [],
      actualReturnedFields: [],
      missingRequestedFields: [],
      unexpectedReturnedFields: [],
      inputDigest: null,
      outputDigest: null,
      evidenceRef: null,
      requestCatalogVersion: CLIENT_PARSER_CATALOG_VERSION,
      requestCatalogDigest: CLIENT_AUDIT_CATALOG_DIGEST,
      eventCatalogDigest: CLIENT_AUDIT_CATALOG_DIGEST,
      parserVersion: CLIENT_PARSER_VERSION,
      parserRevision: CLIENT_PARSER_ARTIFACT_PROVENANCE.sourceCommit ?? "",
      demoSha256,
      ...rest,
    };
  };

  const fail = (
    stage: ClientParserStage,
    api: string,
    requirement: ClientRequiredResult,
    code: ClientParserErrorCode,
    error?: unknown,
    eventName: string | null = null,
  ) => {
    failures.push({
      stage,
      api,
      requirement,
      code,
      parserErrorKind: error === undefined ? null : parserErrorKind(error),
      eventName,
    });
  };

  /** Fatal WASM errors end the parse as FAILED; other parser errors are returned. */
  const attempt = async (
    stage: ClientParserStage,
    api: ClientParserApi,
    args: unknown[],
  ): Promise<{ ok: true; call: ClientParseCallResult } | { ok: false; error: unknown }> => {
    host.assertActive();
    try {
      const call = await host.call(api, args);
      if (call.wasmMemoryBytes !== null)
        peakWasmBytes = Math.max(peakWasmBytes ?? 0, call.wasmMemoryBytes);
      host.assertActive();
      return { ok: true, call };
    } catch (error) {
      if (error instanceof ClientParserError) {
        if (error.code === "CLIENT_CANCELLED") throw error;
        throw new ClientParserError(error.code, stage);
      }
      const fatal = fatalWasmErrorCode(error);
      if (fatal) throw new ClientParserError(fatal, stage);
      return { ok: false, error };
    }
  };

  // 1. Header — FAILED when missing, empty or without a map name.
  host.progress("PARSING_HEADER", 0.1);
  const headerCall = await attempt("PARSING_HEADER", "parseHeader", []);
  if (!headerCall.ok) {
    throw new ClientParserError("CLIENT_DEMO_PARSE_FAILED", "PARSING_HEADER");
  }
  const headerValue = toPlainParserValue(headerCall.call.value);
  const header =
    headerValue && typeof headerValue === "object" && !Array.isArray(headerValue)
      ? (headerValue as Record<string, unknown>)
      : null;
  if (
    !header ||
    Object.keys(header).length === 0 ||
    typeof header["map_name"] !== "string" ||
    !header["map_name"]
  ) {
    throw new ClientParserError("CLIENT_DEMO_PARSE_FAILED", "PARSING_HEADER");
  }
  const headerJson = stableClientJson(header);
  apiCalls.push(
    evidence("parseHeader", {
      succeeded: true,
      durationMs: headerCall.call.durationMs,
      resultBytes: encodedBytes(headerJson),
      normalizedDigest: sha256Text(headerJson),
      outputDigest: sha256Text(headerJson),
    }),
  );

  // 2. Inventories — normalized order before any digest (P1-F11).
  host.progress("DISCOVERING_EVENTS", 0.2);
  const inventory = async (
    api: "listGameEvents" | "listUpdatedFields",
    requirement: ClientRequiredResult,
  ) => {
    const call = await attempt("DISCOVERING_EVENTS", api, []);
    const list = call.ok ? normalizeParserNameList(toPlainParserValue(call.call.value)) : null;
    if (!call.ok || list === null) {
      fail(
        "DISCOVERING_EVENTS",
        api,
        requirement,
        "CLIENT_PARSE_FAILED",
        call.ok ? undefined : call.error,
      );
      apiCalls.push(
        evidence(api, {
          succeeded: false,
          error: call.ok ? new Error("INVALID_LIST") : call.error,
        }),
      );
      return null;
    }
    const json = stableClientJson(list);
    apiCalls.push(
      evidence(api, {
        succeeded: true,
        durationMs: call.call.durationMs,
        resultBytes: encodedBytes(json),
        normalizedDigest: sha256Text(json),
        outputDigest: sha256Text(json),
      }),
    );
    return list;
  };
  const discovered = await inventory("listGameEvents", "EVENT_INVENTORY");
  const updatedFields = await inventory("listUpdatedFields", "UPDATED_FIELD_INVENTORY");
  const discoveredBounded = (discovered ?? []).slice(0, CLIENT_EVENT_INVENTORY_LIMIT);
  const uniqueEventNames = [...new Set(discoveredBounded)];

  // 3. Events — one parseEvents pass (P1 C4: 35x less work than one parseEvent per event).
  host.progress("PARSING_EVENTS", 0.35);
  const eventsToAudit = [...new Set([...CLIENT_PRIORITY_EVENTS, ...uniqueEventNames])].slice(
    0,
    CLIENT_EVENT_INVENTORY_LIMIT,
  );
  // Every catalogue event is requested, discovered or not: listGameEvents does not list
  // events that demoparser2 synthesizes (round_end), which parseEvents still returns.
  const present = eventsToAudit;
  const requests = new Map(present.map((name) => [name, eventFieldRequest(name)]));
  const playerUnion = [
    ...new Set(present.flatMap((name) => requests.get(name)?.playerFields ?? [])),
  ];
  const otherUnion = [...new Set(present.flatMap((name) => requests.get(name)?.otherFields ?? []))];
  const parsedEventInventory: ClientParseResult["parsedEventInventory"] = [];
  const selectedEventSamples: ClientEventSample[] = [];
  const sampleSource = new Map<string, Array<Record<string, unknown>>>();
  let maxEventTick: number | null = null;
  let minEventTick: number | null = null;
  let eventRows: Array<Record<string, unknown>> | null = null;
  {
    const call = await attempt("PARSING_EVENTS", "parseEvents", [present, playerUnion, otherUnion]);
    eventRows = call.ok ? rowObjects(call.call.value) : null;
    if (!call.ok || eventRows === null) {
      fail(
        "PARSING_EVENTS",
        "parseEvents",
        "EVENTS",
        "CLIENT_PARSE_FAILED",
        call.ok ? undefined : call.error,
      );
      apiCalls.push(
        evidence("parseEvents", {
          succeeded: false,
          error: call.ok ? new Error("INVALID_ROWS") : call.error,
        }),
      );
    } else {
      const json = stableClientJson(eventRows);
      apiCalls.push(
        evidence("parseEvents", {
          succeeded: true,
          durationMs: call.call.durationMs,
          resultBytes: encodedBytes(json),
          normalizedDigest: sha256Text(json),
          outputDigest: sha256Text(json),
          requestedPlayerFields: playerUnion,
          requestedOtherFields: otherUnion,
          inputDigest: sha256Text(
            stableClientJson({ demoSha256, present, playerUnion, otherUnion }),
          ),
        }),
      );
    }
  }
  const grouped = new Map<string, Array<Record<string, unknown>>>();
  for (const row of eventRows ?? []) {
    const name = row["event_name"];
    if (typeof name !== "string") continue;
    const tick = safeNumber(row["tick"]);
    // Some events carry tick -1 (before the first frame); the probe stays within 0..max.
    if (tick !== null && tick >= 0) {
      maxEventTick = maxEventTick === null ? tick : Math.max(maxEventTick, tick);
      minEventTick = minEventTick === null ? tick : Math.min(minEventTick, tick);
    }
    const group = grouped.get(name);
    if (group) group.push(row);
    else grouped.set(name, [row]);
  }
  /**
   * parseEvents applies the union of all requested player/other fields to every event.
   * Projecting each row back to its own event's request reproduces the per-event
   * parseEvent output exactly (keys, values and order) — verified on real 0.42.2 demos
   * (P1.1 report §9): drop union fields this event did not request, in every prefix form.
   */
  const unionFields = [...new Set([...playerUnion, ...otherUnion])];
  const projectRow = (row: Record<string, unknown>, requested: readonly string[]) => {
    const drop = new Set(
      unionFields
        .filter((field) => !requested.includes(field))
        .flatMap((field) => [
          field,
          `user_${field}`,
          `attacker_${field}`,
          `assister_${field}`,
          `victim_${field}`,
        ]),
    );
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(row)) if (!drop.has(key)) out[key] = value;
    return out;
  };
  for (const name of eventsToAudit) {
    const request = eventFieldRequest(name);
    const requested = [...request.playerFields, ...request.otherFields];
    const rowsForName = grouped.get(name) ?? [];
    if (eventRows !== null && rowsForName.length === 0 && !uniqueEventNames.includes(name)) {
      parsedEventInventory.push({
        name,
        status: "NOT_PRESENT",
        count: null,
        fields: [],
        requestedPlayerFields: [...request.playerFields],
        requestedOtherFields: [...request.otherFields],
        semanticStatus: "NOT_RUN",
      });
      continue;
    }
    if (eventRows === null) {
      parsedEventInventory.push({
        name,
        status: "PRESENT_BUT_FAILED",
        count: null,
        fields: [],
        requestedPlayerFields: [...request.playerFields],
        requestedOtherFields: [...request.otherFields],
        semanticStatus: "FAIL",
      });
      continue;
    }
    const rows = (grouped.get(name) ?? []).map((row) => projectRow(row, requested));
    const fields = [...new Set(rows.flatMap((row) => Object.keys(row)))]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, 256);
    const encoded = stableClientJson(rows);
    apiCalls.push(
      evidence("parseEvents", {
        succeeded: true,
        eventName: name,
        resultBytes: encodedBytes(encoded),
        normalizedDigest: sha256Text(encoded),
        outputDigest: sha256Text(encoded),
        requestedPlayerFields: [...request.playerFields],
        requestedOtherFields: [...request.otherFields],
        actualReturnedFields: fields,
        missingRequestedFields: requested.filter(
          (field) => rows.length > 0 && !fields.includes(field),
        ),
        unexpectedReturnedFields: fields
          .filter((field) => !requested.includes(field))
          .slice(0, 256),
        inputDigest: sha256Text(stableClientJson({ demoSha256, name, request })),
        evidenceRef: `parseEvents:${name}:${sha256Text(encoded)}`,
      }),
    );
    parsedEventInventory.push({
      name,
      status: "PRESENT_AND_PARSED",
      count: rows.length,
      fields,
      requestedPlayerFields: [...request.playerFields],
      requestedOtherFields: [...request.otherFields],
      semanticStatus:
        rows.length === 0 || requested.every((field) => fields.includes(field)) ? "PASS" : "FAIL",
    });
    if (rows.length > 0) sampleSource.set(name, rows);
  }
  if (eventRows !== null) {
    for (const required of CLIENT_REQUIRED_EVENTS) {
      if ((grouped.get(required)?.length ?? 0) === 0)
        fail(
          "PARSING_EVENTS",
          "parseEvents",
          "ROUND_EVENTS",
          "CLIENT_PARSE_FAILED",
          undefined,
          required,
        );
    }
  }
  eventRows = null;
  grouped.clear();

  // 4. Tick probe — bounded by the event tick range (v0.42.2 header has no playback_ticks).
  host.progress("PARSING_TICKS", 0.55);
  const headerPlaybackTicks = safeNumber(header["playback_ticks"] ?? header["playbackTicks"]);
  const probeTicks =
    minEventTick !== null && maxEventTick !== null
      ? [...new Set([minEventTick, Math.floor((minEventTick + maxEventTick) / 2), maxEventTick])]
      : [];
  let tickRows: Array<Record<string, unknown>> = [];
  let tickStatus: ClientParseResult["tickProbe"]["status"] = "UNAVAILABLE";
  if (probeTicks.length === 0) {
    fail("PARSING_TICKS", "parseTicks", "TICK_PROBE", "CLIENT_PARSE_FAILED");
  } else {
    const call = await attempt("PARSING_TICKS", "parseTicks", [
      [...CLIENT_RUNTIME_TICK_PROPERTIES],
      new Int32Array(probeTicks),
      [],
      false,
    ]);
    const rows = call.ok ? rowObjects(call.call.value) : null;
    if (!call.ok || rows === null || rows.length === 0) {
      tickStatus = "PARSE_FAILED";
      fail(
        "PARSING_TICKS",
        "parseTicks",
        "TICK_PROBE",
        "CLIENT_PARSE_FAILED",
        call.ok ? undefined : call.error,
      );
      apiCalls.push(
        evidence("parseTicks", {
          succeeded: false,
          error: call.ok ? new Error("EMPTY_TICKS") : call.error,
        }),
      );
    } else {
      tickRows = rows;
      tickStatus = "AVAILABLE";
      const json = stableClientJson(rows);
      apiCalls.push(
        evidence("parseTicks", {
          succeeded: true,
          durationMs: call.call.durationMs,
          resultBytes: encodedBytes(json),
          normalizedDigest: sha256Text(json),
          outputDigest: sha256Text(json),
        }),
      );
    }
  }
  const observedTicks = tickRows
    .map((row) => safeNumber(row["tick"]))
    .filter((tick): tick is number => tick !== null);

  // 5. Grenades — column-major export, last (largest table), digested without JSON copy.
  host.progress("BUILDING_RESULT", 0.7);
  let grenadeEvidence: ClientParseResult["grenadeEvidence"] = {
    status: "PARSE_FAILED",
    count: null,
    samples: [],
    normalizedSamples: [],
    normalization: "RAW_ONLY",
    lifecycleStatus: "RAW_ONLY",
    normalizedDigest: null,
    rawFieldInventory: [],
    semanticStatus: "FAIL",
    evidenceRef: null,
  };
  {
    const call = await attempt("BUILDING_RESULT", "parseGrenadesColumns", []);
    const table = call.ok ? columnTable(call.call.value) : null;
    if (!call.ok || table === null) {
      fail(
        "BUILDING_RESULT",
        "parseGrenadesColumns",
        "GRENADES",
        "CLIENT_PARSE_FAILED",
        call.ok ? undefined : call.error,
      );
      apiCalls.push(
        evidence("parseGrenadesColumns", {
          succeeded: false,
          error: call.ok ? new Error("INVALID_COLUMNS") : call.error,
        }),
      );
    } else {
      const rawFieldInventory = Object.keys(table.columns).sort((a, b) =>
        a < b ? -1 : a > b ? 1 : 0,
      );
      const missing = CLIENT_GRENADE_REQUIRED_COLUMNS.filter(
        (name) => !rawFieldInventory.includes(name),
      );
      // Samples mirror the row-major parseGrenades shape: absent (null) cells are omitted.
      const samples: Array<Record<string, unknown>> = [];
      for (let index = 0; index < Math.min(table.rows, CLIENT_GRENADE_SAMPLE_LIMIT); index += 1) {
        const row: Record<string, unknown> = {};
        for (const name of rawFieldInventory) {
          const cell = table.columns[name]?.[index];
          if (cell !== null && cell !== undefined) row[name] = cell;
        }
        samples.push(row);
      }
      const normalizedSamples = samples.map((row) => ({
        rawGrenadeName: row["name"] ?? null,
        rawGrenadeType: row["grenade_type"] ?? null,
        rawEntityId: row["grenade_entity_id"] ?? null,
        rawSteamId: row["steamid"] ?? null,
        rawTick: row["tick"] ?? null,
        rawX: row["x"] ?? null,
        rawY: row["y"] ?? null,
        rawZ: row["z"] ?? null,
        normalizedGrenadeType: null,
        normalizedGrenadeIdentity: null,
        normalizedPosition: null,
        lifecycle: "UNRESOLVED",
      }));
      const tableDigest = digestColumnTable(table.columns, table.rows);
      const normalizedDigest = sha256Text(stableClientJson(normalizedSamples));
      grenadeEvidence = {
        status: "AVAILABLE",
        count: table.rows,
        samples,
        normalizedSamples,
        normalization: "RAW_ONLY",
        lifecycleStatus: "UNRESOLVED",
        normalizedDigest,
        rawFieldInventory,
        semanticStatus: missing.length === 0 ? "PASS" : "FAIL",
        evidenceRef: `grenades:${tableDigest.digest}`,
      };
      if (missing.length > 0)
        fail("BUILDING_RESULT", "parseGrenadesColumns", "GRENADES", "CLIENT_PARSE_FAILED");
      apiCalls.push(
        evidence("parseGrenadesColumns", {
          succeeded: true,
          durationMs: call.call.durationMs,
          resultBytes: tableDigest.bytes,
          normalizedDigest: tableDigest.digest,
          outputDigest: tableDigest.digest,
          actualReturnedFields: rawFieldInventory,
        }),
      );
    }
  }
  host.assertActive();

  // Identity is server-authoritative: the upstream WASM wrapper has no parsePlayerInfo.
  apiCalls.push({
    ...evidence("parsePlayerInfo", { succeeded: false }),
    exportPresent: false,
    callAttempted: false,
    status: "CALL_FAILED",
    errorType: null,
    errorMessage: null,
  });

  const eventsFailed = failures.some((item) => item.requirement === "EVENTS");
  const result: ClientParseResult = {
    schemaVersion: CLIENT_PARSER_SCHEMA_VERSION,
    processingStatus: failures.length === 0 ? "COMPLETE" : "PARTIAL",
    failures,
    updatedFieldInventory: {
      status: updatedFields === null ? "PARSE_FAILED" : "AVAILABLE",
      orderNormalization: CLIENT_LIST_ORDER,
      upstreamSemantics: "WASM_RETURNS_GAME_EVENT_NAMES",
      fields: updatedFields ?? [],
    },
    parser: {
      name: CLIENT_PARSER_NAME,
      version: CLIENT_PARSER_VERSION,
      runtime: CLIENT_PARSER_RUNTIME,
      buildIdentity: CLIENT_PARSER_BUILD_IDENTITY,
      runtimeSurface: request.runtimeSurface,
      apiCalls,
      artifact: request.artifact,
    },
    demo: {
      sha256: demoSha256,
      sizeBytes: request.file.size,
      name: request.file.name,
      lastModified: request.file.lastModified,
      authorization: request.authorization,
    },
    header: { values: header, evidence: headerEvidence(header) } as unknown as Record<
      string,
      unknown
    >,
    playerInventory: {
      status: "UNAVAILABLE",
      identityAuthority: "SERVER",
      count: null,
      players: [],
    },
    eventDiscovery: {
      status: discovered === null ? "PARSE_FAILED" : "AVAILABLE",
      orderNormalization: CLIENT_LIST_ORDER,
      discoveredEventsRaw: discoveredBounded,
      discoveredEventCount: discoveredBounded.length,
      discoveredEventNamesInOrder: discoveredBounded,
      duplicateEventCount: discoveredBounded.length - uniqueEventNames.length,
      uniqueEventNames,
      normalizedEventInventory: [...uniqueEventNames],
    },
    parsedEventInventory,
    selectedEventSamples,
    grenadeEvidence,
    roundEvidence: roundEvidenceFromSamples(selectedEventSamples),
    tickDomainEvidence: {
      source: "event_tick_probe",
      provenance: "demoparser2.parseEvents+parseTicks",
      firstTick: observedTicks[0] ?? null,
      lastTick: observedTicks.at(-1) ?? null,
      tickCount: headerPlaybackTicks,
      probeTicks,
      probeType: "FIRST_MIDDLE_LAST",
      headerPlaybackTicks,
      authoritativeDomain: false,
      domainEvidenceRef: tickRows.length
        ? `tick-probe:${sha256Text(stableClientJson(tickRows))}`
        : null,
      coverageStatus:
        tickStatus === "AVAILABLE"
          ? "PROBE_ONLY"
          : tickStatus === "PARSE_FAILED"
            ? "PARSE_FAILED"
            : "UNAVAILABLE",
      authoritative: false,
      evidenceRef: tickRows.length ? `tick-probe:${sha256Text(stableClientJson(tickRows))}` : null,
    },
    roundSummary: {
      status:
        !eventsFailed &&
        parsedEventInventory.some(
          (item) => item.name === "round_start" && item.status === "PRESENT_AND_PARSED",
        )
          ? "DERIVED"
          : "UNAVAILABLE",
      count: eventsFailed
        ? null
        : (parsedEventInventory.find(
            (item) => item.name === "round_start" && item.status === "PRESENT_AND_PARSED",
          )?.count ?? null),
    },
    tickProbe: {
      status: tickStatus,
      requestedTickCount: probeTicks.length,
      returnedTickCount: tickRows.length,
      propertiesRequested: [...CLIENT_RUNTIME_TICK_PROPERTIES],
      firstTick: observedTicks[0] ?? null,
      lastTick: observedTicks.at(-1) ?? null,
      duplicates: 0,
      missingWithinProbe: Math.max(0, probeTicks.length - new Set(observedTicks).size),
      samples: tickRows,
    },
    coverage: {
      fullTickDomain: false,
      authoritativeTickDomain: false,
      fullRawEvents: false,
      sampledEvents: selectedEventSamples.length > 0,
    },
    capabilities: capabilitiesForSurface(request.runtimeSurface),
    semanticStatus: "BLOCKED",
    performance: {
      fileSizeBytes: request.file.size,
      hashDurationMs: request.hashDurationMs,
      parseDurationMs: host.now() - started,
      totalDurationMs: host.now() - started,
      resultBytes: 0,
      workerStartupMs: 0,
      wasmLoadMs: request.wasmLoadMs,
      memory:
        peakWasmBytes === null
          ? { status: "UNAVAILABLE", usedBytes: null }
          : { status: "OBSERVED", usedBytes: peakWasmBytes },
    },
    resultDigest: "",
  };
  fillEventSamples(result, sampleSource);
  sampleSource.clear();
  result.resultDigest = computeClientResultDigest(result);
  result.performance.resultBytes = encodedBytes(JSON.stringify(result));
  if (result.performance.resultBytes > CLIENT_RESULT_MAX_BYTES)
    throw new ClientParserError("CLIENT_RESULT_TOO_LARGE", "BUILDING_RESULT");
  return result;
}
