/**
 * P5 — runs the official server pipeline inside an already loaded Pyodide instance.
 * Host-agnostic: the browser Worker and the Node laboratory harness both call it.
 *
 * Fail-closed rules:
 * - every official module text must match its SHA-256 pin (OFFICIAL_MODULE_SHA256);
 * - the demo is reached only through the host's mount (Python reads it for
 *   demo_integrity.validate_demo_structure) and the bridge (the parser reads it);
 * - the result is the official runner JSON; nothing in it is recomputed here.
 */
import {
  BRIDGE_PROTOCOL_VERSION,
  BROWSER_OFFICIAL_CONTRACT_VERSION,
  RUNNER_SHA256,
  SHIM_SHA256,
  OFFICIAL_MODULES,
  OFFICIAL_MODULE_SHA256,
  type OfficialModule,
} from "./browserOfficial.constants";
import type { BridgeCallRecord } from "./browserOfficial.bridge";

export interface PyodideLike {
  FS: {
    mkdirTree(path: string): void;
    writeFile(path: string, data: string | Uint8Array): void;
  };
  runPython(code: string): unknown;
  pyimport(name: string): { run: (...args: unknown[]) => unknown } & Record<string, unknown>;
}

export interface OfficialSources {
  modules: Readonly<Record<OfficialModule, string>>;
  shim: string;
  runner: string;
}

export interface OfficialRunIdentity {
  name: "demoparser2";
  version: "0.42.2";
  revision: string;
  semantic_revision: string;
  build_revision: string;
  runtime: "pyodide-wasm-browser";
}

export interface OfficialRunInput {
  demoPath: string;
  demoSha256: string;
  demoSize: number;
  identity: OfficialRunIdentity;
  includeParsed: boolean;
  /** Laboratory: stream the runner JSON to this Pyodide FS path (see the Python runner). */
  outputPath?: string;
  /** Laboratory: with includeParsed, return digest trees instead of the full outputs. */
  digestsOnly?: boolean;
  /** Frame transport of the shim: "binary" (GPF1, default), "json" or "audit" (both). */
  transport?: "binary" | "json" | "audit";
  /** Laboratory: Python memory profile per stage (tracemalloc). */
  profile?: boolean;
}

export interface OfficialRunOutput {
  json: string;
  calls: BridgeCallRecord[];
  durationMs: number;
}

export class OfficialSourceMismatchError extends Error {
  constructor(readonly module: string) {
    super(`official module does not match its pin: ${module}`);
    this.name = "OfficialSourceMismatchError";
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function verifyOfficialSources(sources: OfficialSources): Promise<void> {
  for (const name of OFFICIAL_MODULES) {
    const text = sources.modules[name];
    if (typeof text !== "string" || (await sha256Hex(text)) !== OFFICIAL_MODULE_SHA256[name])
      throw new OfficialSourceMismatchError(name);
  }
  // The shim and the runner decide equivalence: they are pinned like the official code.
  if (typeof sources.shim !== "string" || (await sha256Hex(sources.shim)) !== SHIM_SHA256)
    throw new OfficialSourceMismatchError("demoparser2/__init__.py");
  if (typeof sources.runner !== "string" || (await sha256Hex(sources.runner)) !== RUNNER_SHA256)
    throw new OfficialSourceMismatchError("cs2pro_browser_runner.py");
}

/**
 * Digest of the browser-side runner: shim, runner, bridge protocol and the WASM artifact.
 * Any change gives a new build_revision and a new idempotency key.
 */
export async function runnerDigest(
  wasmSha256: string,
  bindingSha256: string,
  mode: { transport: "binary" | "json" | "audit"; input: "stream" | "preload" } = {
    transport: "binary",
    input: "stream",
  },
): Promise<string> {
  return sha256Hex(
    [
      `shim:${SHIM_SHA256}`,
      `runner:${RUNNER_SHA256}`,
      `bridge:${BRIDGE_PROTOCOL_VERSION}`,
      `wasm:${wasmSha256}`,
      `glue:${bindingSha256}`,
      // Transport and input mode are part of what produced the result (GPF1 vs JSON can
      // differ on -0.0; streaming vs preload is another code path).
      `transport:${mode.transport}`,
      `input:${mode.input}`,
    ].join("\n"),
  );
}

/** Digest of the official code the run executes (pins in fixed order). */
export async function officialSourcesDigest(): Promise<string> {
  return sha256Hex(
    OFFICIAL_MODULES.map((name) => `${name}:${OFFICIAL_MODULE_SHA256[name]}`).join("\n"),
  );
}

const ROOT = "/cs2pro";
const STUB_HTTPX = [
  '"""Inert stand-in: raw_artifact.py imports httpx for its network writer, which the',
  'browser runner never calls. Any use fails loudly."""',
  "def __getattr__(name):",
  '    raise RuntimeError(f"httpx.{name} is not available in the browser runner")',
  "",
].join("\n");
const STUB_RESOURCE = [
  '"""Inert stand-in for the Linux-only `resource` module (used only inside the server-side',
  'RAW writer). Any use fails loudly."""',
  "def __getattr__(name):",
  '    raise RuntimeError(f"resource.{name} is not available in the browser runner")',
  "",
].join("\n");

export function installOfficialSources(py: PyodideLike, sources: OfficialSources): void {
  py.FS.mkdirTree(`${ROOT}/official`);
  py.FS.mkdirTree(`${ROOT}/shim/demoparser2`);
  py.FS.mkdirTree(`${ROOT}/shim/demoparser2-0.42.2.dist-info`);
  for (const name of OFFICIAL_MODULES)
    py.FS.writeFile(`${ROOT}/official/${name}`, sources.modules[name]);
  py.FS.writeFile(`${ROOT}/shim/demoparser2/__init__.py`, sources.shim);
  // capability_catalog.py asks importlib.metadata for the installed demoparser2 version.
  py.FS.writeFile(
    `${ROOT}/shim/demoparser2-0.42.2.dist-info/METADATA`,
    "Metadata-Version: 2.1\nName: demoparser2\nVersion: 0.42.2\n",
  );
  py.FS.writeFile(`${ROOT}/shim/cs2pro_browser_runner.py`, sources.runner);
  // raw_artifact.py imports `httpx` (its network writer, never called here) and `resource`
  // (Linux only, used inside that writer). Inert stand-ins, LAST on sys.path, so a real
  // module always wins. Neither is used on the browser path.
  py.FS.mkdirTree(`${ROOT}/stubs`);
  py.FS.writeFile(`${ROOT}/stubs/httpx.py`, STUB_HTTPX);
  py.FS.writeFile(`${ROOT}/stubs/resource.py`, STUB_RESOURCE);
  py.runPython(
    [
      "import sys",
      `for _p in ("${ROOT}/official", "${ROOT}/shim"):`,
      "    if _p not in sys.path: sys.path.insert(0, _p)",
      `if "${ROOT}/stubs" not in sys.path: sys.path.append("${ROOT}/stubs")`,
      "del _p",
    ].join("\n"),
  );
}

/**
 * Runs parse_demo_file -> prepare_evidence -> build_hot_payload (official modules) and
 * returns the runner JSON. The bridge (createOfficialBridge) must already be reachable from
 * Python as `js.gpBridge` (the host sets globalThis.gpBridge); `records` is its call log.
 */
export async function runOfficialPipeline(
  py: PyodideLike,
  sources: OfficialSources,
  input: OfficialRunInput,
  records: BridgeCallRecord[],
  now: () => number,
): Promise<OfficialRunOutput> {
  await verifyOfficialSources(sources);
  installOfficialSources(py, sources);
  const started = now();
  const runner = py.pyimport("cs2pro_browser_runner");
  const json = runner.run(
    input.demoPath,
    input.demoSha256,
    input.demoSize,
    JSON.stringify(input.identity),
    BROWSER_OFFICIAL_CONTRACT_VERSION,
    input.includeParsed,
    input.outputPath ?? null,
    input.digestsOnly === true,
    input.transport ?? "binary",
    input.profile === true,
  );
  if (typeof json !== "string") throw new Error("runner returned no JSON text");
  return { json, calls: records, durationMs: now() - started };
}
