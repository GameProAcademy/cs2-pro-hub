/** P8 flag (off by default, kill switch, never in production) and P5 envelope rules. */
import { describe, expect, it } from "vitest";
import { browserOfficialActivation, BROWSER_OFFICIAL_KILL_KEY } from "../browserOfficial.flag";
import {
  buildBrowserOfficialEnvelope,
  BrowserOfficialResultError,
  HOT_REQUIRED_SECTIONS,
  idempotencyKey,
  validateBrowserOfficialEnvelope,
} from "../browserOfficial.envelope";
import {
  BROWSER_OFFICIAL_BINDING_SHA256,
  BROWSER_OFFICIAL_RUNNER_SCHEMA,
  BROWSER_OFFICIAL_WASM_SHA256,
} from "../browserOfficial.constants";

const storage = (entries: Record<string, string> = {}) => ({
  getItem: (k: string) => entries[k] ?? null,
});

describe("browser official flag", () => {
  it("is off by default", () => {
    expect(browserOfficialActivation({}, [storage()])).toEqual({
      mode: "off",
      reason: "FLAG_NOT_SET",
    });
    expect(
      browserOfficialActivation({ VITE_BROWSER_OFFICIAL_PARSER: "on" }, [storage()]).mode,
    ).toBe("off");
  });
  it("can never be on in a production build", () => {
    expect(
      browserOfficialActivation({ PROD: true, VITE_BROWSER_OFFICIAL_PARSER: "lab" }, [storage()]),
    ).toEqual({
      mode: "off",
      reason: "PRODUCTION_BUILD",
    });
  });
  it("turns on only with the lab value, and the kill switch wins", () => {
    expect(
      browserOfficialActivation({ VITE_BROWSER_OFFICIAL_PARSER: "lab" }, [storage()]).mode,
    ).toBe("lab");
    expect(
      browserOfficialActivation({ VITE_BROWSER_OFFICIAL_PARSER: "lab" }, [
        storage({ [BROWSER_OFFICIAL_KILL_KEY]: "1" }),
      ]),
    ).toEqual({ mode: "off", reason: "KILL_SWITCH" });
    const throwing = {
      getItem: () => {
        throw new Error("denied");
      },
    };
    expect(
      browserOfficialActivation({ VITE_BROWSER_OFFICIAL_PARSER: "lab" }, [throwing]).reason,
    ).toBe("KILL_SWITCH");
  });
});

const SHA = "a".repeat(64);
const parser = {
  name: "demoparser2" as const,
  version: "0.42.2" as const,
  revision: "browser-official:0123456789abcdef",
  semantic_revision: "browser-official:0123456789abcdef",
  build_revision: "pyodide-314.0.8+runner:0123456789abcdef",
  runtime: "pyodide-wasm-browser" as const,
  officialSourcesDigest: "b".repeat(64),
  runnerDigest: "f".repeat(64),
  wasmSha256: BROWSER_OFFICIAL_WASM_SHA256 as string,
  bindingSha256: BROWSER_OFFICIAL_BINDING_SHA256 as string,
  pyodideVersion: "314.0.8" as const,
  contractVersion: 1 as const,
};
function hot(overrides: Record<string, unknown> = {}) {
  const base: Record<string, unknown> = Object.fromEntries(
    HOT_REQUIRED_SECTIONS.map((k) => [k, []]),
  );
  return {
    ...base,
    contract_version: 1,
    schema_version: 1,
    demo: { sha256: SHA, upload_id: "browser-local" },
    parser: {
      name: "demoparser2",
      version: "0.42.2",
      revision: parser.revision,
      runtime: "pyodide-wasm-browser",
    },
    ...overrides,
  };
}
const runner = (body: Record<string, unknown>) =>
  JSON.stringify({ schema: BROWSER_OFFICIAL_RUNNER_SCHEMA, ...body });

describe("browser official envelope", () => {
  it("wraps the official HOT payload as an untrusted, unpersisted, Canonical-blocked result", async () => {
    const e = await buildBrowserOfficialEnvelope(
      runner({ ok: true, hot: hot() }),
      { sha256: SHA, sizeBytes: 10 },
      parser,
    );
    expect(e).toMatchObject({
      origin: "BROWSER",
      trust: "UNTRUSTED_CLIENT_RESULT",
      canonicalAdmission: "BLOCKED",
      persisted: false,
    });
    expect(e.idempotencyKey).toBe(await idempotencyKey(SHA, parser));
    expect(e.hotDigest).toMatch(/^[0-9a-f]{64}$/);
  });
  it("gives the same idempotency key to the same demo and runner, another to another runner", async () => {
    expect(await idempotencyKey(SHA, parser)).toBe(await idempotencyKey(SHA, { ...parser }));
    expect(await idempotencyKey(SHA, parser)).not.toBe(
      await idempotencyKey(SHA, { ...parser, wasmSha256: "d".repeat(64) }),
    );
    expect(await idempotencyKey(SHA, parser)).not.toBe(
      await idempotencyKey(SHA, { ...parser, runnerDigest: "d".repeat(64) }),
    );
    expect(await idempotencyKey(SHA, parser)).not.toBe(
      await idempotencyKey("e".repeat(64), parser),
    );
  });
  it("maps the official exception classes to demo error codes", async () => {
    for (const [type, code] of [
      ["InvalidDemoError", "CLIENT_DEMO_INVALID"],
      ["CorruptedDemoError", "CLIENT_DEMO_CORRUPTED"],
      ["UnsupportedDemoError", "CLIENT_DEMO_UNSUPPORTED"],
      ["MemoryError", "CLIENT_WASM_MEMORY_FAILURE"],
      ["KeyboardInterrupt", "CLIENT_CANCELLED"],
      ["HostReadFailure", "CLIENT_WORKER_FAILED"],
      ["ValueError", "CLIENT_PARSE_FAILED"],
    ])
      await expect(
        buildBrowserOfficialEnvelope(
          runner({ ok: false, error_type: type }),
          { sha256: SHA, sizeBytes: 10 },
          parser,
        ),
      ).rejects.toMatchObject({ code });
  });
  it("refuses results not bound to this demo, this parser or this contract", async () => {
    const build = (h: Record<string, unknown>) =>
      buildBrowserOfficialEnvelope(
        runner({ ok: true, hot: h }),
        { sha256: SHA, sizeBytes: 10 },
        parser,
      );
    await expect(build(hot({ demo: { sha256: "f".repeat(64) } }))).rejects.toMatchObject({
      code: "HOT_DEMO_BINDING_MISMATCH",
    });
    await expect(
      build(hot({ parser: { revision: "server", runtime: "native" } })),
    ).rejects.toMatchObject({ code: "HOT_PARSER_BINDING_MISMATCH" });
    await expect(build(hot({ contract_version: 2 }))).rejects.toMatchObject({
      code: "ENVELOPE_CONTRACT_MISMATCH",
    });
    const missing: Record<string, unknown> = hot();
    delete missing["rounds"];
    await expect(build(missing)).rejects.toMatchObject({ code: "HOT_SECTION_MISSING" });
    await expect(build(hot({ rounds: ["x".repeat(9 * 1024 * 1024)] }))).rejects.toMatchObject({
      code: "HOT_TOO_LARGE",
    });
    await expect(
      buildBrowserOfficialEnvelope("{not json", { sha256: SHA, sizeBytes: 10 }, parser),
    ).rejects.toBeInstanceOf(BrowserOfficialResultError);
    await expect(
      buildBrowserOfficialEnvelope(
        JSON.stringify({ schema: "x", ok: true }),
        { sha256: SHA, sizeBytes: 10 },
        parser,
      ),
    ).rejects.toMatchObject({ code: "RUNNER_SCHEMA_MISMATCH" });
  });
  it("refuses a result that does not name the pinned demoparser2 artifact", async () => {
    for (const other of [
      { ...parser, wasmSha256: "d".repeat(64) },
      { ...parser, bindingSha256: "d".repeat(64) },
    ])
      await expect(
        buildBrowserOfficialEnvelope(
          runner({ ok: true, hot: hot() }),
          { sha256: SHA, sizeBytes: 10 },
          other,
        ),
      ).rejects.toMatchObject({ code: "ENVELOPE_ARTIFACT_MISMATCH" });
  });
  it("validates an envelope received as untrusted data", async () => {
    const e = await buildBrowserOfficialEnvelope(
      runner({ ok: true, hot: hot() }),
      { sha256: SHA, sizeBytes: 10 },
      parser,
    );
    expect(() => validateBrowserOfficialEnvelope({ ...e, trust: "TRUSTED" })).toThrow(
      BrowserOfficialResultError,
    );
    expect(() => validateBrowserOfficialEnvelope({ ...e, canonicalAdmission: "ALLOWED" })).toThrow(
      BrowserOfficialResultError,
    );
    expect(() =>
      validateBrowserOfficialEnvelope({ ...e, parser: { ...e.parser, pyodideVersion: "0.0" } }),
    ).toThrow(BrowserOfficialResultError);
    expect(() => validateBrowserOfficialEnvelope(e)).not.toThrow();
  });
});
