/**
 * P5/P8 — what the browser runner hands to the platform: the official HOT payload plus the
 * identity and bindings needed to treat it safely.
 *
 * Trust model: a browser result is produced on a machine the platform does not control.
 * It is therefore UNTRUSTED (canonicalAdmission BLOCKED, never persisted by this code). The
 * idempotency key binds demo SHA-256 + official code + WASM + runtime + contract, so the
 * same demo processed twice with the same runner yields the same key (duplicate protection).
 */
import {
  BROWSER_OFFICIAL_CONTRACT_VERSION,
  BROWSER_OFFICIAL_ORIGIN,
  BROWSER_OFFICIAL_PROCESSING_SOURCE,
  BROWSER_OFFICIAL_RUNNER_SCHEMA,
  BROWSER_OFFICIAL_SCHEMA,
  BROWSER_OFFICIAL_BINDING_SHA256,
  BROWSER_OFFICIAL_WASM_SHA256,
  PYODIDE_VERSION,
} from "./browserOfficial.constants";
import { sha256Hex, type OfficialRunIdentity } from "./browserOfficial.core";

/** The server's hard ceiling for a HOT payload (settings.DURABLE_HOT_HARD_MAX_BYTES). */
export const BROWSER_OFFICIAL_HOT_MAX_BYTES = 8 * 1024 * 1024;
export const HOT_REQUIRED_SECTIONS = [
  "combat_events",
  "contract_version",
  "demo",
  "header",
  "objective_events",
  "parser",
  "players",
  "provenance",
  "quality",
  "rounds",
  "schema_version",
  "utility_events",
  "warnings",
] as const;

export interface BrowserOfficialEnvelope {
  schema: typeof BROWSER_OFFICIAL_SCHEMA;
  origin: typeof BROWSER_OFFICIAL_ORIGIN;
  processingSource: typeof BROWSER_OFFICIAL_PROCESSING_SOURCE;
  trust: "UNTRUSTED_CLIENT_RESULT";
  canonicalAdmission: "BLOCKED";
  persisted: false;
  idempotencyKey: string;
  parser: OfficialRunIdentity & {
    officialSourcesDigest: string;
    runnerDigest: string;
    bindingSha256: string;
    wasmSha256: string;
    pyodideVersion: typeof PYODIDE_VERSION;
    contractVersion: typeof BROWSER_OFFICIAL_CONTRACT_VERSION;
  };
  demo: { sha256: string; sizeBytes: number };
  hot: Record<string, unknown>;
  hotDigest: string;
  hotBytes: number;
  generatedAt: string;
}

export class BrowserOfficialResultError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "BrowserOfficialResultError";
  }
}

const HEX64 = /^[0-9a-f]{64}$/;

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value as object)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

export async function idempotencyKey(
  demoSha256: string,
  parser: BrowserOfficialEnvelope["parser"],
) {
  return sha256Hex(
    [
      BROWSER_OFFICIAL_SCHEMA,
      demoSha256,
      parser.officialSourcesDigest,
      parser.runnerDigest,
      parser.bindingSha256,
      parser.wasmSha256,
      parser.pyodideVersion,
      String(parser.contractVersion),
    ].join("|"),
  );
}

/** Parses the runner JSON and builds the envelope; throws BrowserOfficialResultError. */
export async function buildBrowserOfficialEnvelope(
  runnerJson: string,
  demo: { sha256: string; sizeBytes: number },
  parser: BrowserOfficialEnvelope["parser"],
  now: () => Date = () => new Date(),
): Promise<BrowserOfficialEnvelope> {
  let run: { schema?: unknown; ok?: unknown; error_type?: unknown; hot?: unknown };
  try {
    run = JSON.parse(runnerJson);
  } catch {
    throw new BrowserOfficialResultError("RUNNER_JSON_INVALID");
  }
  if (run.schema !== BROWSER_OFFICIAL_RUNNER_SCHEMA)
    throw new BrowserOfficialResultError("RUNNER_SCHEMA_MISMATCH");
  if (run.ok !== true) {
    const type = typeof run.error_type === "string" ? run.error_type : "Unknown";
    // The official exception classes map to the platform's demo error codes.
    const code =
      type === "InvalidDemoError"
        ? "CLIENT_DEMO_INVALID"
        : type === "CorruptedDemoError"
          ? "CLIENT_DEMO_CORRUPTED"
          : type === "UnsupportedDemoError"
            ? "CLIENT_DEMO_UNSUPPORTED"
            : type === "MemoryError"
              ? "CLIENT_WASM_MEMORY_FAILURE"
              : type === "KeyboardInterrupt"
                ? "CLIENT_CANCELLED"
                : type === "HostReadFailure"
                  ? "CLIENT_WORKER_FAILED"
                  : "CLIENT_PARSE_FAILED";
    throw new BrowserOfficialResultError(code);
  }
  const hot = run.hot;
  if (!hot || typeof hot !== "object" || Array.isArray(hot))
    throw new BrowserOfficialResultError("HOT_MISSING");
  const envelope: BrowserOfficialEnvelope = {
    schema: BROWSER_OFFICIAL_SCHEMA,
    origin: BROWSER_OFFICIAL_ORIGIN,
    processingSource: BROWSER_OFFICIAL_PROCESSING_SOURCE,
    trust: "UNTRUSTED_CLIENT_RESULT",
    canonicalAdmission: "BLOCKED",
    persisted: false,
    idempotencyKey: await idempotencyKey(demo.sha256, parser),
    parser,
    demo: { ...demo },
    hot: hot as Record<string, unknown>,
    hotDigest: "",
    hotBytes: 0,
    generatedAt: now().toISOString(),
  };
  const text = stable(envelope.hot);
  envelope.hotBytes = new TextEncoder().encode(text).byteLength;
  envelope.hotDigest = await sha256Hex(text);
  validateBrowserOfficialEnvelope(envelope);
  return envelope;
}

/** Structural validation of an envelope (also usable on a received, untrusted value). */
export function validateBrowserOfficialEnvelope(
  value: unknown,
): asserts value is BrowserOfficialEnvelope {
  const fail = (code: string): never => {
    throw new BrowserOfficialResultError(code);
  };
  if (!value || typeof value !== "object") fail("ENVELOPE_INVALID");
  const e = value as BrowserOfficialEnvelope;
  if (e.schema !== BROWSER_OFFICIAL_SCHEMA) fail("ENVELOPE_SCHEMA_MISMATCH");
  if (
    e.origin !== BROWSER_OFFICIAL_ORIGIN ||
    e.processingSource !== BROWSER_OFFICIAL_PROCESSING_SOURCE
  )
    fail("ENVELOPE_ORIGIN_INVALID");
  if (
    e.trust !== "UNTRUSTED_CLIENT_RESULT" ||
    e.canonicalAdmission !== "BLOCKED" ||
    e.persisted !== false
  )
    fail("ENVELOPE_TRUST_INVALID");
  if (!HEX64.test(e.idempotencyKey) || !HEX64.test(e.hotDigest)) fail("ENVELOPE_DIGEST_INVALID");
  if (
    !e.demo ||
    !HEX64.test(e.demo.sha256) ||
    !Number.isSafeInteger(e.demo.sizeBytes) ||
    e.demo.sizeBytes <= 0
  )
    fail("ENVELOPE_DEMO_INVALID");
  const p = e.parser;
  if (
    !p ||
    p.name !== "demoparser2" ||
    p.version !== "0.42.2" ||
    p.runtime !== "pyodide-wasm-browser"
  )
    fail("ENVELOPE_PARSER_INVALID");
  if (
    !HEX64.test(p.officialSourcesDigest) ||
    !HEX64.test(p.runnerDigest) ||
    p.pyodideVersion !== PYODIDE_VERSION
  )
    fail("ENVELOPE_PARSER_INVALID");
  // Only the pinned demoparser2 artifact is acceptable (no caller-supplied pins).
  if (
    p.wasmSha256 !== BROWSER_OFFICIAL_WASM_SHA256 ||
    p.bindingSha256 !== BROWSER_OFFICIAL_BINDING_SHA256
  )
    fail("ENVELOPE_ARTIFACT_MISMATCH");
  if (p.contractVersion !== BROWSER_OFFICIAL_CONTRACT_VERSION) fail("ENVELOPE_CONTRACT_MISMATCH");
  const hot = e.hot as Record<string, unknown>;
  for (const section of HOT_REQUIRED_SECTIONS) if (!(section in hot)) fail("HOT_SECTION_MISSING");
  const hotDemo = hot["demo"] as { sha256?: unknown } | undefined;
  if (!hotDemo || hotDemo.sha256 !== e.demo.sha256) fail("HOT_DEMO_BINDING_MISMATCH");
  const hotParser = hot["parser"] as { revision?: unknown; runtime?: unknown } | undefined;
  if (
    !hotParser ||
    hotParser.runtime !== "pyodide-wasm-browser" ||
    hotParser.revision !== p.revision
  )
    fail("HOT_PARSER_BINDING_MISMATCH");
  if (hot["contract_version"] !== BROWSER_OFFICIAL_CONTRACT_VERSION)
    fail("ENVELOPE_CONTRACT_MISMATCH");
  if (
    !Number.isSafeInteger(e.hotBytes) ||
    e.hotBytes <= 0 ||
    e.hotBytes > BROWSER_OFFICIAL_HOT_MAX_BYTES
  )
    fail("HOT_TOO_LARGE");
}
