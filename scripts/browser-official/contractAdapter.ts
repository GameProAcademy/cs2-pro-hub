/**
 * Browser Parser (EXPERIMENTAL) — contract-validation adapter (Priority 9).
 *
 * Laboratory/test tooling only: no product module imports it, it writes nothing, persists
 * nothing and calls no service. It hands a browser result (BrowserOfficialEnvelope) to the
 * SAME validators the official app applies after the Railway worker answers
 * (src/lib/pipeline/jobs.server.ts processJob order):
 *
 *   assertHotDemoPayload -> hotToRawParserOutput -> normalizeParserOutput ->
 *   validateCanonicalMatch -> demoToCanonicalBundle -> applyServerPolicyV3 ->
 *   validateCanonicalBundle -> evaluateMatchIntegrity(matchEndEvidenceFromOutput) ->
 *   computeMetrics (every player)
 *
 * Two gates are reported separately and never merged:
 *  - PRODUCTION gate: the validators with the deployed parser identity lock. A browser
 *    result MUST fail here (PARSER_IDENTITY_MISMATCH): browser results are not admissible
 *    by design and this adapter does not change that.
 *  - CONTRACT gate (declared deviation): the same validators with the identity lock pointed
 *    at the envelope's own parser identity (NODE_ENV=test, DEMO_PARSER_EXPECTED_REVISION =
 *    envelope.parser.revision). It answers "would the rest of the contract accept these
 *    data?", never "is this admissible".
 *
 * Fields the official durable path needs and a browser result does not have (job id,
 * attempt, upload id, user id, RAW artifact id/manifest/root digest, chunks, attestation)
 * are listed as gaps; they are never invented.
 */
import { demoToCanonicalBundle } from "@/lib/canonical/adapters/demo.adapter";
import { applyServerPolicyV3 } from "@/lib/canonical/canonicalContractV3";
import {
  validateBrowserOfficialEnvelope,
  type BrowserOfficialEnvelope,
} from "@/lib/browser-official/browserOfficial.envelope";
import { evaluateMatchIntegrity, matchEndEvidenceFromOutput } from "@/lib/pipeline/matchIntegrity";
import { computeMetrics } from "@/lib/pipeline/metrics";
import { normalizeParserOutput } from "@/lib/pipeline/normalizer";
import { assertHotDemoPayload, hotToRawParserOutput } from "@/lib/pipeline/rawArtifact.server";
import { validateCanonicalBundle, validateCanonicalMatch } from "@/lib/pipeline/validator";

export const CONTRACT_GAPS = [
  "job_id / message_id / attempt_number / worker_id (durable claim identity)",
  "upload_id (the browser runner uses the placeholder 'browser-local')",
  "user_id / storage prefix {user}/{upload}/attempt-{n}",
  "RAW artifact: artifact_id, manifest_storage_path, root_digest, chunks, totals",
  "server parser identity (deployed revision/build revision) and execution attestation",
] as const;

export interface GateResult {
  ok: boolean;
  /** PipelineError code (or error name) of the first failing validator, else null. */
  code: string | null;
  failedAt: string | null;
}

export interface ContractChainOutput {
  hotSha256: string | null;
  canonical: unknown;
  integrity: unknown;
  metrics: Record<string, unknown>;
}

export interface AdapterDecision {
  idempotencyKey: string;
  duplicate: boolean;
  envelope: GateResult;
  productionGate: GateResult;
  contractGate: GateResult;
  chain: ContractChainOutput | null;
  gaps: readonly string[];
}

const FIXED_FETCHED_AT = "2026-12-12T00:00:00.000Z";

function errorCode(error: unknown): string {
  const e = error as { code?: unknown; name?: unknown };
  return typeof e?.code === "string" ? e.code : typeof e?.name === "string" ? e.name : "Error";
}

function withEnv<T>(vars: Record<string, string | undefined>, run: () => T): T {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(vars)) {
    saved[k] = process.env[k];
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return run();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

/** The official validator chain on one HOT payload (throws at the first failure). */
export function runOfficialChain(hotValue: unknown, fingerprint: string) {
  let step = "assertHotDemoPayload";
  try {
    const hot = assertHotDemoPayload(hotValue);
    step = "hotToRawParserOutput";
    const raw = hotToRawParserOutput(hot);
    step = "normalizeParserOutput";
    const match = normalizeParserOutput(raw);
    step = "validateCanonicalMatch";
    validateCanonicalMatch(match);
    step = "demoToCanonicalBundle/applyServerPolicyV3";
    const { bundle } = applyServerPolicyV3(
      demoToCanonicalBundle({
        parsed: match,
        fingerprint,
        targetParticipantKey: null,
        internalPlayerId: null,
        fetchedAt: FIXED_FETCHED_AT,
      }),
    );
    step = "validateCanonicalBundle";
    validateCanonicalBundle(bundle.match, bundle.rounds, bundle.events);
    step = "evaluateMatchIntegrity";
    const integrity = evaluateMatchIntegrity(matchEndEvidenceFromOutput(raw));
    step = "computeMetrics";
    const metrics: Record<string, unknown> = {};
    for (const player of match.players ?? []) {
      const key = (player as { participantKey?: string; steamId?: string }).participantKey;
      if (typeof key === "string") metrics[key] = computeMetrics(match, key);
    }
    return { canonical: bundle, integrity, metrics };
  } catch (error) {
    const wrapped = new Error(`${step}: ${errorCode(error)}`) as Error & {
      code: string;
      step: string;
    };
    wrapped.code = errorCode(error);
    wrapped.step = step;
    throw wrapped;
  }
}

function gate(run: () => unknown): GateResult & { value: unknown } {
  try {
    return { ok: true, code: null, failedAt: null, value: run() };
  } catch (error) {
    const e = error as { code?: string; step?: string };
    return { ok: false, code: e.code ?? errorCode(error), failedAt: e.step ?? null, value: null };
  }
}

/**
 * Validates one browser envelope against the official contracts. `seen` is the caller's
 * idempotency registry (key -> first decision): a result handed over twice is reported as
 * a duplicate and is NOT re-validated or re-counted.
 */
export function validateAgainstContracts(
  envelopeValue: unknown,
  seen: Map<string, AdapterDecision>,
): AdapterDecision {
  const envelopeGate = gate(() => validateBrowserOfficialEnvelope(envelopeValue));
  if (!envelopeGate.ok)
    return {
      idempotencyKey: "",
      duplicate: false,
      envelope: { ok: false, code: envelopeGate.code, failedAt: "validateBrowserOfficialEnvelope" },
      productionGate: { ok: false, code: "NOT_RUN", failedAt: null },
      contractGate: { ok: false, code: "NOT_RUN", failedAt: null },
      chain: null,
      gaps: CONTRACT_GAPS,
    };
  const envelope = envelopeValue as BrowserOfficialEnvelope;
  const previous = seen.get(envelope.idempotencyKey);
  if (previous) return { ...previous, duplicate: true };
  const fingerprint = envelope.demo.sha256;
  const production = gate(() =>
    withEnv(
      {
        NODE_ENV: "production",
        DEMO_PARSER_EXPECTED_REVISION: undefined,
        DEMO_PARSER_EXPECTED_BUILD_REVISION: undefined,
      },
      () => runOfficialChain(envelope.hot, fingerprint),
    ),
  );
  const revision = String((envelope.hot as { parser?: { revision?: unknown } }).parser?.revision);
  const contract = gate(() =>
    withEnv(
      {
        NODE_ENV: "test",
        DEMO_PARSER_EXPECTED_REVISION: revision,
        DEMO_PARSER_EXPECTED_BUILD_REVISION: undefined,
        DEMO_PARSER_BUILD_REVISION_REQUIRED: "false",
      },
      () => runOfficialChain(envelope.hot, fingerprint),
    ),
  );
  const decision: AdapterDecision = {
    idempotencyKey: envelope.idempotencyKey,
    duplicate: false,
    envelope: { ok: true, code: null, failedAt: null },
    productionGate: { ok: production.ok, code: production.code, failedAt: production.failedAt },
    contractGate: { ok: contract.ok, code: contract.code, failedAt: contract.failedAt },
    chain: contract.ok
      ? ({ hotSha256: null, ...(contract.value as object) } as ContractChainOutput)
      : null,
    gaps: CONTRACT_GAPS,
  };
  seen.set(envelope.idempotencyKey, decision);
  return decision;
}
