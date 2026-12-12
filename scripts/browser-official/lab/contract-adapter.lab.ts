/**
 * Laboratory (Priority 9): browser results through the official contract validators,
 * compared with the reference (CPython + native wheel, production reconstruction) results
 * through the SAME validators.
 *
 * Env: CONTRACT_PAIRS = "label=browserRunner.json|referenceRunner.json|demo.dem,..."
 *      CONTRACT_OUT   = report path (counts, codes and digests only; no player data)
 */
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync, openSync, readSync, closeSync } from "node:fs";
import { it } from "vitest";
import {
  BROWSER_OFFICIAL_BINDING_SHA256,
  BROWSER_OFFICIAL_CONTRACT_VERSION,
  BROWSER_OFFICIAL_WASM_SHA256,
  PYODIDE_VERSION,
} from "@/lib/browser-official/browserOfficial.constants";
import { officialSourcesDigest, runnerDigest } from "@/lib/browser-official/browserOfficial.core";
import { buildBrowserOfficialEnvelope } from "@/lib/browser-official/browserOfficial.envelope";
import {
  runOfficialChain,
  validateAgainstContracts,
  type AdapterDecision,
} from "../contractAdapter";

function sha256File(path: string) {
  const h = createHash("sha256");
  const fd = openSync(path, "r");
  const buf = Buffer.alloc(8 << 20);
  for (let n; (n = readSync(fd, buf, 0, buf.length, null)) > 0;) h.update(buf.subarray(0, n));
  closeSync(fd);
  return h.digest("hex");
}

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function withTestIdentity<T>(revision: string, run: () => T): T {
  const saved = { ...process.env };
  process.env["NODE_ENV"] = "test";
  process.env["DEMO_PARSER_EXPECTED_REVISION"] = revision;
  process.env["DEMO_PARSER_BUILD_REVISION_REQUIRED"] = "false";
  delete process.env["DEMO_PARSER_EXPECTED_BUILD_REVISION"];
  try {
    return run();
  } finally {
    process.env = saved;
  }
}

it.skipIf(!process.env["CONTRACT_PAIRS"])(
  "validates browser results against the official contracts",
  async () => {
    const pairs = (process.env["CONTRACT_PAIRS"] ?? "").split(",").filter(Boolean);
    if (!pairs.length) throw new Error("set CONTRACT_PAIRS");
    const report: Record<string, unknown> = {};
    const seen = new Map<string, AdapterDecision>();
    for (const pair of pairs) {
      const [label, files] = pair.split("=") as [string, string];
      const [browserPath, referencePath, demoPath] = files.split("|") as [string, string, string];
      const browserJson = readFileSync(browserPath, "utf8");
      const browserRun = JSON.parse(browserJson) as { hot: { parser: Record<string, string> } };
      const identity = browserRun.hot.parser;
      const sha = sha256File(demoPath);
      const parser = {
        name: identity["name"]!,
        version: identity["version"]!,
        revision: identity["revision"]!,
        semantic_revision: identity["semantic_revision"] ?? identity["revision"]!,
        build_revision: identity["build_revision"]!,
        runtime: identity["runtime"] ?? "pyodide-wasm-browser",
        officialSourcesDigest: await officialSourcesDigest(),
        runnerDigest: await runnerDigest(
          BROWSER_OFFICIAL_WASM_SHA256,
          BROWSER_OFFICIAL_BINDING_SHA256,
        ),
        bindingSha256: BROWSER_OFFICIAL_BINDING_SHA256,
        wasmSha256: BROWSER_OFFICIAL_WASM_SHA256,
        pyodideVersion: PYODIDE_VERSION,
        contractVersion: BROWSER_OFFICIAL_CONTRACT_VERSION,
      };
      const envelope = await buildBrowserOfficialEnvelope(
        browserJson,
        { sha256: sha, sizeBytes: statSync(demoPath).size },
        parser as never,
      );
      const first = validateAgainstContracts(envelope, seen);
      const again = validateAgainstContracts(JSON.parse(JSON.stringify(envelope)), seen);
      // Reference: the SAME validators on the server-side HOT (same identity override).
      const referenceRun = JSON.parse(readFileSync(referencePath, "utf8")) as {
        ok: boolean;
        hot: unknown;
      };
      let reference: { ok: boolean; code: string | null; out: unknown } = {
        ok: false,
        code: null,
        out: null,
      };
      try {
        reference = {
          ok: true,
          code: null,
          out: withTestIdentity(identity["revision"]!, () =>
            runOfficialChain(referenceRun.hot, sha),
          ),
        };
      } catch (error) {
        reference = { ok: false, code: (error as { code?: string }).code ?? "Error", out: null };
      }
      const chain = first.chain as {
        canonical: unknown;
        integrity: unknown;
        metrics: Record<string, unknown>;
      } | null;
      const ref = reference.out as typeof chain;
      const metricKeys = chain ? Object.keys(chain.metrics).sort() : [];
      const verdict =
        !first.contractGate.ok || !reference.ok || !chain || !ref
          ? first.contractGate.ok || reference.ok
            ? "DIFFERENT"
            : "NOT_COMPARABLE"
          : digest(chain.canonical) === digest(ref.canonical) &&
              digest(chain.integrity) === digest(ref.integrity) &&
              digest(chain.metrics) === digest(ref.metrics)
            ? "EQUIVALENT"
            : "DIFFERENT";
      const integrity = chain?.integrity as { status?: string; eligible?: boolean } | undefined;
      const canonical = chain?.canonical as
        | {
            rounds?: unknown[];
            events?: unknown[];
            participants?: unknown[];
            roundPlayers?: unknown[];
          }
        | undefined;
      report[label] = {
        envelope: first.envelope,
        productionGate: first.productionGate,
        contractGate: first.contractGate,
        referenceChain: { ok: reference.ok, code: reference.code },
        duplicateDetected: again.duplicate && again.idempotencyKey === first.idempotencyKey,
        idempotencyKey: first.idempotencyKey,
        counts: {
          canonicalRounds: canonical?.rounds?.length ?? null,
          canonicalEvents: canonical?.events?.length ?? null,
          canonicalParticipants: canonical?.participants?.length ?? null,
          canonicalRoundPlayers: canonical?.roundPlayers?.length ?? null,
          playersWithMetrics: metricKeys.length,
        },
        integrity: integrity ? { status: integrity.status, eligible: integrity.eligible } : null,
        digests:
          chain && ref
            ? {
                canonical: [digest(chain.canonical), digest(ref.canonical)],
                integrity: [digest(chain.integrity), digest(ref.integrity)],
                metrics: [digest(chain.metrics), digest(ref.metrics)],
              }
            : null,
        verdict,
        gaps: first.gaps,
      };
    }
    writeFileSync(
      process.env["CONTRACT_OUT"] ?? "/tmp/contract-report.json",
      JSON.stringify(report, null, 1),
    );
    console.log(
      JSON.stringify(
        Object.fromEntries(
          Object.entries(report).map(([k, v]) => [k, (v as { verdict: string }).verdict]),
        ),
      ),
    );
  },
);
