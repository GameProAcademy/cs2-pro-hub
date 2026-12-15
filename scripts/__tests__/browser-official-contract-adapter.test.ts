/**
 * Browser Parser (EXPERIMENTAL) contract adapter: gate semantics and idempotency on a
 * synthetic HOT (shape only; real demos are validated by the laboratory run documented in
 * docs/browser-parser/PERFORMANCE_HARDENING_TRACKER.md).
 */
import { describe, expect, it } from "vitest";
import {
  BROWSER_OFFICIAL_BINDING_SHA256,
  BROWSER_OFFICIAL_CONTRACT_VERSION,
  BROWSER_OFFICIAL_RUNNER_SCHEMA,
  BROWSER_OFFICIAL_WASM_SHA256,
  PYODIDE_VERSION,
} from "@/lib/browser-official/browserOfficial.constants";
import { buildBrowserOfficialEnvelope } from "@/lib/browser-official/browserOfficial.envelope";
import {
  CONTRACT_GAPS,
  validateAgainstContracts,
  type AdapterDecision,
} from "../browser-official/contractAdapter";

const SHA = "a".repeat(64);
const SECTIONS = [
  "players",
  "rounds",
  "combat_events",
  "utility_events",
  "objective_events",
  "aim_observations",
  "position_snapshots",
  "economy_snapshots",
  "warnings",
];

function hot(revision: string) {
  return {
    schema_version: 1,
    parser: { name: "demoparser2", version: "0.42.2", revision, runtime: "pyodide-wasm-browser" },
    contract_version: 1,
    demo: { sha256: SHA, upload_id: "browser-local" },
    header: {},
    ...Object.fromEntries(SECTIONS.map((s) => [s, []])),
    quality: {
      partial: true,
      limited_sections: [],
      unclassified_event_rows: 0,
      sections: Object.fromEntries(
        SECTIONS.map((s) => [
          s,
          {
            status: ["aim_observations", "position_snapshots", "economy_snapshots"].includes(s)
              ? "unavailable"
              : "complete",
            observed_rows: 0,
            included_rows: 0,
            limit: 64,
            overflow_rows: 0,
          },
        ]),
      ),
    },
    provenance: { source: "demo", raw_artifact_required: true },
  };
}

async function envelope(runnerDigest = "f".repeat(64)) {
  const revision = "browser-official:0123456789abcdef";
  return buildBrowserOfficialEnvelope(
    JSON.stringify({ schema: BROWSER_OFFICIAL_RUNNER_SCHEMA, ok: true, hot: hot(revision) }),
    { sha256: SHA, sizeBytes: 10 },
    {
      name: "demoparser2",
      version: "0.42.2",
      revision,
      semantic_revision: revision,
      build_revision: "pyodide-314.0.8+runner:0123456789abcdef",
      runtime: "pyodide-wasm-browser",
      officialSourcesDigest: "b".repeat(64),
      runnerDigest,
      bindingSha256: BROWSER_OFFICIAL_BINDING_SHA256,
      wasmSha256: BROWSER_OFFICIAL_WASM_SHA256,
      pyodideVersion: PYODIDE_VERSION,
      contractVersion: BROWSER_OFFICIAL_CONTRACT_VERSION,
    } as never,
  );
}

describe("browser-official contract adapter", () => {
  it("never admits a browser result through the production identity lock", async () => {
    const decision = validateAgainstContracts(await envelope(), new Map());
    expect(decision.envelope.ok).toBe(true);
    expect(decision.productionGate).toMatchObject({
      ok: false,
      code: "PARSER_IDENTITY_MISMATCH",
      failedAt: "assertHotDemoPayload",
    });
    // The contract gate runs the same validators with a declared identity override; it
    // passes HOT validation here (an empty match then fails later validators, by contract).
    expect(decision.contractGate.failedAt).not.toBe("assertHotDemoPayload");
    expect(decision.gaps).toEqual(CONTRACT_GAPS);
  });

  it("restores the environment after each gate", async () => {
    const before = { ...process.env };
    validateAgainstContracts(await envelope(), new Map());
    expect(process.env["DEMO_PARSER_EXPECTED_REVISION"]).toBe(
      before["DEMO_PARSER_EXPECTED_REVISION"],
    );
    expect(process.env["NODE_ENV"]).toBe(before["NODE_ENV"]);
  });

  it("reports a result handed over twice as a duplicate (same key, not re-validated)", async () => {
    const seen = new Map<string, AdapterDecision>();
    const first = validateAgainstContracts(await envelope(), seen);
    const second = validateAgainstContracts(await envelope(), seen);
    expect(second.duplicate).toBe(true);
    expect(second.idempotencyKey).toBe(first.idempotencyKey);
    expect(seen.size).toBe(1);
    // Another runner (shim/runner/bridge/WASM change) is another result.
    const other = validateAgainstContracts(await envelope("e".repeat(64)), seen);
    expect(other.duplicate).toBe(false);
    expect(other.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(seen.size).toBe(2);
  });

  it("refuses a tampered envelope before any validator", async () => {
    const tampered = { ...(await envelope()), canonicalAdmission: "ADMITTED" };
    const decision = validateAgainstContracts(tampered, new Map());
    expect(decision.envelope.ok).toBe(false);
    expect(decision.productionGate.code).toBe("NOT_RUN");
  });
});
