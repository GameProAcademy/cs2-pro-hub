/**
 * P2 laboratory page — memory benchmark of the browser parser. Never part of the product
 * build (it lives under scripts/ and is built only by vite.lab.config.mjs).
 *
 * Two modes, same demo, same artifact:
 * - runParse: the real ClientParserService → coordinator Worker → step Workers path.
 * - runSteps: the same executeClientParse() call sequence and arguments, driven from this
 *   page with the real step Worker, so each step's per-phase diagnostics (epoch times and
 *   WebAssembly.Memory sizes) can be aligned with process RSS samples by the driver.
 * Nothing here leaves the machine: no network beyond the lab origin, no telemetry.
 */
import { ClientParserService } from "../../../../src/lib/client-parser/clientParser.service";
import { ClientParserPartialError } from "../../../../src/lib/client-parser/clientParser.errors";
import { validateClientParserResult } from "../../../../src/lib/client-parser/clientParser.validator.server";
import {
  executeClientParse,
  type ClientParserApi,
} from "../../../../src/lib/client-parser/clientParser.execution";
import {
  ClientStepRunner,
  type ClientStepPhases,
  type StepWorkerLike,
} from "../../../../src/lib/client-parser/clientParser.stepProtocol";
import {
  buildIsolatedGlueSource,
  CLIENT_GLUE_FACTORY_GLOBAL,
  type IsolatedBindgen,
} from "../../../../src/lib/client-parser/clientParser.wasmGlue";
import {
  CLIENT_PARSER_ARTIFACT_PROVENANCE,
  CLIENT_WASM_BINARY_URL,
  CLIENT_WASM_BINDING_URL,
  inspectRuntimeSurface,
} from "../../../../src/lib/client-parser/clientParser.runtime";
import { CLIENT_PARSE_TIMEOUT_MS } from "../../../../src/lib/client-parser/clientParser.types";
import { sha256Text, stableClientJson } from "../../../../src/lib/client-parser/clientParser.hash";

/**
 * Semantic digest for cross-build comparison: the result without measurements
 * (performance, call durations), without per-run identity (authorization, file name and
 * date) and without the parser/artifact identity section (artifact hashes, served URLs and
 * runtime surface legitimately differ between builds and laboratory ports). The parser's
 * per-call normalized digests are kept, listed by API.
 */
function semanticDigest(result: Loose) {
  const {
    performance: _p,
    resultDigest: _d,
    parser,
    demo,
    ...rest
  } = result as Loose & {
    parser?: { apiCalls?: CallRow[] };
    demo?: { sha256?: string; sizeBytes?: number };
  };
  const calls = (parser?.apiCalls ?? []).map((c) => [
    c.api,
    c.eventName ?? null,
    c.status,
    c.normalizedDigest ?? null,
  ]);
  const semantic = {
    ...rest,
    demo: { sha256: demo?.sha256, sizeBytes: demo?.sizeBytes },
    calls,
  };
  return {
    semanticDigest: sha256Text(stableClientJson(semantic)),
    sections: Object.keys(semantic).sort(),
  };
}

type Lab = { steps: Array<Record<string, unknown>> };
type Loose = Record<string, unknown>;
type CallRow = {
  api: string;
  eventName?: string | null;
  status: string;
  normalizedDigest?: string | null;
  durationMs?: number | null;
};
type LabWindow = Window & Record<string, unknown>;
const labWindow = window as unknown as LabWindow;
const errorInfo = (error: unknown) => {
  const e = (error ?? {}) as { code?: string; stage?: string | null; message?: string };
  return { code: e.code ?? String(e.message ?? error), stage: e.stage ?? null };
};
const lab: Lab = ((window as unknown as { __lab: Lab }).__lab = { steps: [] });

function file(): File {
  const input = document.getElementById("f") as HTMLInputElement;
  const selected = input.files?.[0];
  if (!selected) throw new Error("no file");
  return selected;
}

function summary(envelope: { result: Loose }) {
  const r = envelope.result as Loose & {
    parser: { apiCalls: CallRow[] };
    parsedEventInventory: Array<{ name: string; status: string; count: number | null }>;
    header?: { values?: unknown };
    updatedFieldInventory?: { fields?: string[] };
    eventDiscovery?: { discoveredEventsRaw?: string[] };
    grenadeEvidence?: { count?: number; evidenceRef?: string; normalizedDigest?: string };
    tickProbe?: { returnedTickCount?: number; evidenceRef?: string };
    resultDigest?: string;
    processingStatus?: string;
    performance?: unknown;
  };
  return {
    validation: validateClientParserResult(JSON.parse(JSON.stringify(envelope))),
    processingStatus: r.processingStatus,
    resultDigest: r.resultDigest,
    header: r.header?.values,
    updatedCount: r.updatedFieldInventory?.fields?.length,
    updatedDigest: r.parser.apiCalls.find((c) => c.api === "listUpdatedFields")?.normalizedDigest,
    eventsRaw: r.eventDiscovery?.discoveredEventsRaw?.length,
    perEvent: Object.fromEntries(
      r.parsedEventInventory
        .filter((e) => e.status === "PRESENT_AND_PARSED")
        .map((e) => [e.name, e.count]),
    ),
    grenades: {
      count: r.grenadeEvidence?.count,
      ref: r.grenadeEvidence?.evidenceRef,
      digest: r.grenadeEvidence?.normalizedDigest,
    },
    ticks: { rows: r.tickProbe?.returnedTickCount, ref: r.tickProbe?.evidenceRef },
    calls: r.parser.apiCalls
      .filter((c) => !c.eventName)
      .map((c) => [c.api, c.status, c.durationMs && Math.round(c.durationMs), c.normalizedDigest]),
    performance: r.performance,
    resultJsonBytes: JSON.stringify(envelope).length,
    ...semanticDigest(r),
  };
}

labWindow["runParse"] = async (opts: { cancelAfterMs?: number } = {}) => {
  const service = new ClientParserService();
  const t0 = performance.now();
  const stages: Array<[string, number, number]> = [];
  if (opts.cancelAfterMs) setTimeout(() => service.cancel(), opts.cancelAfterMs);
  try {
    const envelope = await service.parse(file(), (p) => {
      if (!stages.length || stages.at(-1)![0] !== p.stage)
        stages.push([p.stage, Math.round(performance.now() - t0), Date.now()]);
    });
    return {
      outcome: "COMPLETE",
      wallMs: performance.now() - t0,
      stages,
      ...summary(envelope as unknown as { result: Loose }),
    };
  } catch (error: unknown) {
    return {
      outcome: error instanceof ClientParserPartialError ? "PARTIAL" : "ERROR",
      ...errorInfo(error),
      wallMs: performance.now() - t0,
      stages,
    };
  }
};

/** P2 admission: two services of the same page start at once; one must be refused. */
labWindow["runTwoServices"] = async () => {
  const first = new ClientParserService();
  const second = new ClientParserService();
  const t0 = performance.now();
  const settle = (p: Promise<unknown>) =>
    p.then(
      () => ({ outcome: "COMPLETE" }),
      (error: unknown) => ({ outcome: "ERROR", code: errorInfo(error).code }),
    );
  const a = settle(first.parse(file()));
  const b = settle(second.parse(file()));
  const [ra, rb] = await Promise.all([a, b]);
  // Recovery: after both settle, a new parse is admitted again.
  const third = new ClientParserService();
  const retry = third.parse(file());
  setTimeout(() => third.cancel(), 1500);
  const rc = await settle(retry);
  return {
    outcome: "COMPLETE",
    wallMs: performance.now() - t0,
    first: ra,
    second: rb,
    retryAfter: rc,
  };
};

async function loadArtifact() {
  const [bindingText, wasmBytes] = await Promise.all([
    fetch(CLIENT_WASM_BINDING_URL).then((r) => r.text()),
    fetch(CLIENT_WASM_BINARY_URL).then((r) => r.arrayBuffer()),
  ]);
  const glueSource = buildIsolatedGlueSource(bindingText);
  const url = URL.createObjectURL(new Blob([glueSource], { type: "text/javascript" }));
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("glue"));
    document.head.appendChild(script);
  });
  URL.revokeObjectURL(url);
  const factory = (globalThis as unknown as Record<string, unknown>)[
    CLIENT_GLUE_FACTORY_GLOBAL
  ] as () => IsolatedBindgen;
  const module = await WebAssembly.compile(wasmBytes);
  const probe = factory();
  await probe({ module_or_path: module });
  const runtimeSurface = inspectRuntimeSurface(probe as unknown as Record<string, unknown>);
  return { glueSource, wasmBytes, module, runtimeSurface };
}

labWindow["runSteps"] = async (opts: { cancelAfterMs?: number } = {}) => {
  const demo = file();
  const artifact = await loadArtifact();
  lab.steps = [];
  let cancelled = false;
  const runner = new ClientStepRunner({
    createWorker: () =>
      new Worker(
        new URL("../../../../src/lib/client-parser/clientParser.step.worker.ts", import.meta.url),
        { name: "gamepro-client-parser-step" },
      ) as unknown as StepWorkerLike,
    timeoutMs: CLIENT_PARSE_TIMEOUT_MS,
  });
  if (opts.cancelAfterMs)
    setTimeout(() => {
      cancelled = true;
      runner.abort();
    }, opts.cancelAfterMs);
  const t0 = performance.now();
  try {
    const result = await executeClientParse(
      {
        async call(api: ClientParserApi, args: unknown[]) {
          const requestedAt = Date.now();
          const outcome = await runner.run({
            glueSource: artifact.glueSource,
            module: artifact.module,
            wasmBytes: artifact.wasmBytes,
            file: demo,
            api,
            args,
            ...(api === "parseGrenadesColumns" ? { summarize: "COLUMN_TABLE" as const } : {}),
          });
          const phases: ClientStepPhases | null = outcome.phases;
          lab.steps.push({
            api,
            requestedAt,
            resolvedAt: Date.now(),
            durationMs: outcome.durationMs,
            wasmMemoryBytes: outcome.wasmMemoryBytes,
            phases,
          });
          return {
            value: outcome.value,
            durationMs: outcome.durationMs,
            wasmMemoryBytes: outcome.wasmMemoryBytes,
          };
        },
        progress() {},
        assertActive() {
          if (cancelled) throw new Error("CLIENT_CANCELLED");
        },
        now: () => performance.now(),
      },
      {
        file: { name: demo.name, size: demo.size, lastModified: demo.lastModified },
        authorization: {
          authorizedDemo: true,
          provenance: "LOCAL_USER_SELECTION",
          filename: demo.name,
          sha256: "0".repeat(64),
          sizeBytes: demo.size,
          source: "LOCAL_FILE",
          authorizationRef: "p2-lab",
          receivedAt: new Date(0).toISOString(),
        },
        hashDurationMs: 0,
        wasmLoadMs: 0,
        runtimeSurface: artifact.runtimeSurface,
        artifact: { ...CLIENT_PARSER_ARTIFACT_PROVENANCE, status: "VERIFIED" },
      },
    );
    result.performance.stepWorkers = { ...runner.stats };
    return {
      outcome: "COMPLETE",
      wallMs: performance.now() - t0,
      steps: lab.steps,
      stepWorkers: runner.stats,
      digest: result.resultDigest,
      grenades: { count: result.grenadeEvidence?.count, ref: result.grenadeEvidence?.evidenceRef },
      updatedCount: result.updatedFieldInventory?.fields?.length,
    };
  } catch (error: unknown) {
    return {
      outcome: "ERROR",
      code: errorInfo(error).code,
      wallMs: performance.now() - t0,
      steps: lab.steps,
      stepWorkers: runner.stats,
    };
  } finally {
    runner.abort();
  }
};
