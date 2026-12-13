/**
 * CS2 PRO PARSER LAB — official contract chain on one HOT payload (both engines).
 *
 * usage: node chain.mjs <runner.json> <out.json> <pseudonym-salt>
 *
 * Runs the SAME validators and metric engine the official app applies after the Railway
 * worker answers (scripts/browser-official/contractAdapter.ts → runOfficialChain:
 * assertHotDemoPayload → hotToRawParserOutput → normalizeParserOutput → validateCanonicalMatch
 * → demoToCanonicalBundle/applyServerPolicyV3 → validateCanonicalBundle →
 * evaluateMatchIntegrity → computeMetrics). The parser-identity lock is pointed at the run's
 * own declared revision (NODE_ENV=test, the declared deviation of the contract gate): the lab
 * asks "would the contract accept these data, and what metrics follow?", never "is this
 * admissible". The production gate is evaluated too and MUST refuse (lab identities are not
 * production revisions). Nothing is written anywhere but <out.json>.
 *
 * Output: gate results, SHA-256 of the canonical bundle / integrity / metrics, and metrics per
 * player keyed by a salted pseudonym (never a SteamID or a name).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { runOfficialChain } from "../../../scripts/browser-official/contractAdapter";

function canonical(value: unknown): string {
  return JSON.stringify(value, (_k, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v as object)
            .sort()
            .map((k) => [k, (v as never)[k]]),
        )
      : typeof v === "number" && !Number.isFinite(v)
        ? `__${String(v)}__`
        : v,
  );
}
const sha = (v: unknown) => createHash("sha256").update(canonical(v)).digest("hex");

function withEnv<T>(vars: Record<string, string | undefined>, run: () => T): T {
  const saved = { ...process.env };
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return run();
  } finally {
    process.env = saved;
  }
}

type Gate = { ok: boolean; code: string | null; failedAt: string | null };
function gate<T>(run: () => T): Gate & { value: T | null } {
  try {
    return { ok: true, code: null, failedAt: null, value: run() };
  } catch (error) {
    const e = error as { code?: string; step?: string; name?: string };
    return { ok: false, code: e.code ?? e.name ?? "Error", failedAt: e.step ?? null, value: null };
  }
}

const NUMERIC_METRICS_MAX = 64;
function flatNumbers(value: unknown, prefix = "", out: Record<string, number | null> = {}) {
  if (Object.keys(out).length >= 400) return out;
  if (typeof value === "number") out[prefix] = Number.isFinite(value) ? value : null;
  else if (value === null) out[prefix] = null;
  else if (value && typeof value === "object" && !Array.isArray(value))
    for (const [k, v] of Object.entries(value)) flatNumbers(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

export function main(argv: string[]) {
  const [input, output, salt] = argv;
  if (!input || !output || !salt) throw new Error("usage: chain <runner.json> <out.json> <salt>");
  const runner = JSON.parse(readFileSync(input, "utf8")) as { ok?: boolean; hot?: unknown };
  if (runner.ok !== true || !runner.hot) {
    writeFileSync(output, JSON.stringify({ schema: "cs2pro.parser-lab-chain/1", ran: false }));
    return;
  }
  const hot = runner.hot as { parser?: { revision?: string }; demo?: { sha256?: string } };
  const fingerprint = String(hot.demo?.sha256 ?? "");
  const production = gate(() =>
    withEnv(
      {
        NODE_ENV: "production",
        DEMO_PARSER_EXPECTED_REVISION: undefined,
        DEMO_PARSER_EXPECTED_BUILD_REVISION: undefined,
      },
      () => runOfficialChain(hot, fingerprint),
    ),
  );
  const contract = gate(() =>
    withEnv(
      {
        NODE_ENV: "test",
        DEMO_PARSER_EXPECTED_REVISION: String(hot.parser?.revision),
        DEMO_PARSER_EXPECTED_BUILD_REVISION: undefined,
        DEMO_PARSER_BUILD_REVISION_REQUIRED: "false",
      },
      () => runOfficialChain(hot, fingerprint),
    ),
  );
  const pseudonym = (key: string) =>
    "P-" + createHash("sha256").update(`${salt}:${key}`).digest("hex").slice(0, 10);
  const value = contract.value as {
    canonical: { match?: unknown; rounds?: unknown[]; events?: unknown[] };
    integrity: unknown;
    metrics: Record<string, unknown>;
  } | null;
  const metrics: Record<string, Record<string, number | null>> = {};
  if (value)
    for (const [key, m] of Object.entries(value.metrics)) metrics[pseudonym(key)] = flatNumbers(m);
  // Bundle digests exclude the parser identity, which differs between engines by design.
  const identityStrings = [
    ...new Set(
      Object.values((hot.parser ?? {}) as Record<string, unknown>).filter(
        (v): v is string => typeof v === "string" && v.length > 12,
      ),
    ),
  ];
  const strip = (bundle: unknown) => {
    let text = canonical(bundle);
    for (const s of identityStrings)
      text = text.replaceAll(JSON.stringify(s), '"<parser-identity>"');
    return JSON.parse(text) as unknown;
  };
  writeFileSync(
    output,
    JSON.stringify({
      schema: "cs2pro.parser-lab-chain/1",
      ran: true,
      productionGate: { ok: production.ok, code: production.code, failedAt: production.failedAt },
      contractGate: { ok: contract.ok, code: contract.code, failedAt: contract.failedAt },
      digests: value
        ? {
            canonicalMatch: sha(strip(value.canonical.match)),
            canonicalRounds: sha(strip(value.canonical.rounds)),
            canonicalEvents: sha(strip(value.canonical.events)),
            integrity: sha(value.integrity),
            metrics: sha(value.metrics),
          }
        : null,
      counts: value
        ? {
            canonicalRounds: value.canonical.rounds?.length ?? 0,
            canonicalEvents: value.canonical.events?.length ?? 0,
            playersWithMetrics: Object.keys(value.metrics).length,
          }
        : null,
      integrity: value ? flatNumbers(value.integrity) : null,
      metrics,
      metricsKeysLimit: NUMERIC_METRICS_MAX,
    }),
  );
}

main(process.argv.slice(2));
