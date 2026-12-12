/**
 * CS2 PRO browser parser, official-pipeline runner (P3–P8): identity and pins.
 *
 * The runner executes the OFFICIAL derivation code (services/cs2-demo-parser, unchanged)
 * inside Pyodide, against the pinned demoparser2 0.42.2 WASM build. It stays experimental:
 * the feature flag is off by default and the runner refuses production builds
 * (browserOfficial.flag.ts).
 */
export const BROWSER_OFFICIAL_SCHEMA = "cs2pro.browser-official-envelope/1" as const;
export const BROWSER_OFFICIAL_RUNNER_SCHEMA = "cs2pro.browser-official-run/1" as const;
export const BROWSER_OFFICIAL_ORIGIN = "BROWSER" as const;
export const BROWSER_OFFICIAL_PROCESSING_SOURCE = "browser-official-pipeline" as const;
/** Server contract version the official modules are run with (settings.DEFAULT_CONTRACT_VERSION). */
export const BROWSER_OFFICIAL_CONTRACT_VERSION = 1 as const;

/**
 * The official modules imported by parser.py, raw_evidence.py and hot_payload.py (closure).
 * raw_artifact.py is needed only for its pure `_stable_portable` (raw_evidence.prepare_evidence);
 * its network writer is never called in the browser.
 */
export const OFFICIAL_MODULES = [
  "adapter.py",
  "capability_catalog.py",
  "demo_integrity.py",
  "errors.py",
  "forensic_audit.py",
  "hot_payload.py",
  "parser.py",
  "raw_artifact.py",
  "raw_evidence.py",
  "trajectory.py",
] as const;
export type OfficialModule = (typeof OFFICIAL_MODULES)[number];

/**
 * SHA-256 of each official module whose browser execution was compared with CPython
 * (docs/browser-parser/P6_OFFICIAL_COMPARISON.md). When the official code changes, the pin
 * test fails: the comparison must be re-run before the pins move. The runner refuses any
 * module whose text does not match its pin.
 */
export const OFFICIAL_MODULE_SHA256: Readonly<Record<OfficialModule, string>> = {
  "adapter.py": "6b113c07871140c5f6e596cf4db8a6f48d0d8acf1bd35f4aa49435a34c66abcd",
  "capability_catalog.py": "0f12fc80a2f2e9fac50204421f6750d1a5ebad008a35219bac3eedf8fd768f84",
  "demo_integrity.py": "d9013d1bac85f7ee3aab4a0e5a301909e4bd7da7aa331620e76b051391f26672",
  "errors.py": "4cd1a25447663d330f8b4fb55f5703747c60822234b8b7231d5fe2b2bacd8bd7",
  "forensic_audit.py": "6fc939daa92b7e956ea440d8421b98769cc77ba9d3ab45732dd75ca444e5beb1",
  "hot_payload.py": "ea2862013baa7d197ddfde5e6a5d08b69289aec42066617952f9409d17b34ba2",
  "parser.py": "55afaf2c57ac722af943dacc8e633875941c43f4b1e3e6d55dbf77dce64d676e",
  "raw_artifact.py": "212f786805a1ce22bf49a361bcb9a80a15c330dd99de09767614296f72a27700",
  "raw_evidence.py": "157da8884e1e69add912ca21e23c07981b58adc0ce3866a3c8fe73f24525cba0",
  "trajectory.py": "2c006e9711a398a1404abe1bca3be062a3d452237242be2ca8aebb02f6122fd7",
};

/**
 * The browser-side code that decides equivalence, pinned like the official modules: the
 * demoparser2 shim and the step-for-step runner (Python), plus a version of the bridge
 * protocol (TypeScript, bumped by hand on any behavioural change of browserOfficial.bridge.ts).
 * All three, with the WASM artifact pins, form the runner digest that enters the parser
 * build_revision and the idempotency key.
 */
export const SHIM_SHA256 =
  "436e29d8c7339e1264e1a0ac65487f7ae82b7a6ebde82b6b77451a0d5e0b7dfa" as const;
export const RUNNER_SHA256 =
  "6f1506f347a70199512e984f5c7b5a071cb5f62ff1a21fc66bed8be7722dc0b6" as const;
export const BRIDGE_PROTOCOL_VERSION = 2 as const;

/**
 * The experimental demoparser2 0.42.2 artifact with the P3 frame exports (built with
 * `build_demoparser2_wasm_0422.py --variant browser-official`). It lives in
 * scripts/browser-official/artifact/, is copied only into the laboratory build, and is never
 * part of public/ or of the production artifact under public/client-parser.
 */
export const BROWSER_OFFICIAL_WASM_PATH = "/browser-official/demoparser2/0.42.2/" as const;
export const BROWSER_OFFICIAL_BINDING_SHA256 =
  "b3e99c939bb1ae1cc9e73cb96bdb903afd8f5068aa63dd49640016eff29ac919" as const;
export const BROWSER_OFFICIAL_WASM_SHA256 =
  "bf6e0d34c45a58a4bc02702197335ddfaeda54203630add7e370434c0cffa6bc" as const;
export const BROWSER_OFFICIAL_WASM_BYTES = 3_450_249 as const;

/** Pyodide release used by the runner (CPython 3.14.2 on Emscripten). */
export const PYODIDE_VERSION = "314.0.8" as const;

export interface PinnedAsset {
  file: string;
  sha256: string;
  bytes: number;
}

/** Runtime files of the pyodide@314.0.8 npm package (identical to the GitHub release). */
export const PYODIDE_RUNTIME_ASSETS: readonly PinnedAsset[] = [
  {
    file: "pyodide.js",
    sha256: "d4e1e0f06c29162eadf0c3f323c746884242b257d1faa94760442a4ac929e9a1",
    bytes: 18726,
  },
  {
    file: "pyodide.mjs",
    sha256: "1bb8cc14f9405aaa7cd4e00c12edd0a8539de9cc026618d6ee5a9663f367dc70",
    bytes: 17758,
  },
  {
    file: "pyodide.asm.mjs",
    sha256: "22514b8be6980e28a02c8b1d6387ce8dfe666fc4edf8d547cff5dce29ff4d972",
    bytes: 1250259,
  },
  {
    file: "pyodide.asm.wasm",
    sha256: "e14d49ceca9b4a0e274ea918f3a898de2d3880b6e5573a6cfe1a2267ecc70329",
    bytes: 9597892,
  },
  {
    file: "python_stdlib.zip",
    sha256: "2bd3394a145bfbbe5bbc9d9d6ab9136abbb986c6fef6c142b3a2962227aa5c28",
    bytes: 2545550,
  },
  {
    file: "pyodide-lock.json",
    sha256: "5dc2fc119108bc148c7457dc86e7675b5c87e1cafd420b9c34c1eaef7b36c010",
    bytes: 119077,
  },
];
/**
 * pyodide.asm.mjs after the in-memory heap-cap patch (browserOfficial.heapCap.ts) of the
 * pinned upstream file above: 65 bytes longer, one definition changed.
 */
export const PYODIDE_ASM_HEAP_CAP_SHA256 =
  "3314f0a57a81cee66636561cf29d455cb253d7bcbc9acaa23230627b8f2dfeca" as const;
/** Wheels from the Pyodide 314.0.8 release (sha256 equal to its pyodide-lock.json). */
export const PYODIDE_PACKAGE_WHEELS: readonly PinnedAsset[] = [
  {
    file: "numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
    sha256: "a292c1f5d7d8a2208cd5e94fc467604c131cabcd2fc14fed6eefde121e7fabdf",
    bytes: 2960568,
  },
  {
    file: "pandas-3.0.2-cp314-cp314-pyemscripten_2026_0_wasm32.whl",
    sha256: "45ff57772cc2f366a8582c7d3097cc4e6676342ecd5a3c08184a43462d5a02ae",
    bytes: 4177749,
  },
  {
    file: "python_dateutil-2.9.0.post0-py2.py3-none-any.whl",
    sha256: "9b13365edf9c188f570baf9c540bbb3029ada2a2dacb9694b3659941693ee9e5",
    bytes: 229892,
  },
  {
    file: "pytz-2026.1.post1-py2.py3-none-any.whl",
    sha256: "b8249d6450146e0b61e6d710dc02ebb35a904796c4c2f97fe87d4ac5872db36a",
    bytes: 510489,
  },
  {
    file: "six-1.17.0-py2.py3-none-any.whl",
    sha256: "228c50f73aa7addf2c2ccf2979c256802a59ab69cad8152b31b9443cc8140f42",
    bytes: 11050,
  },
];

/** demoparser2 Python binding surface the official code may call (see the shim). */
export const BRIDGE_METHODS = [
  "parseHeader",
  "listGameEventsNormal",
  "listUpdatedFieldsNormal",
  "parseEventFrame",
  "parseTicksFrame",
  "parseGrenadesFrame",
  "parsePlayerInfoFrame",
] as const;
export type BridgeMethod = (typeof BRIDGE_METHODS)[number];

/**
 * GPF1 binary transport (performance hardening): the frame methods answered as packed arrays
 * (`gpBridge.callBinary`) instead of JSON text. `parseEventFrames` reads several parse_event
 * calls that share their props in ONE pass over the demo (GPB1 bundle of GPF1 frames).
 * The JSON methods above stay available (compatibility adapter and A/B audits).
 */
export const BRIDGE_BINARY_EXPORTS = {
  parseEventFrame: "parseEventFrameBin",
  parseEventFrames: "parseEventFramesBin",
  parseTicksFrame: "parseTicksFrameBin",
  parseGrenadesFrame: "parseGrenadesFrameBin",
} as const;
export type BridgeBinaryMethod = keyof typeof BRIDGE_BINARY_EXPORTS;

/**
 * Default memory budget of the parser in the Worker (Python linear memory + the demoparser2
 * instance of the current call), enforced by the bridge at every call boundary. Set from the
 * measured peaks (docs/browser-parser/PERFORMANCE_HARDENING_TRACKER.md): demos within the
 * 128 MiB admission gate stay well below it; above it the run fails closed with
 * CLIENT_WASM_MEMORY_FAILURE instead of exhausting the tab.
 */
export const BROWSER_OFFICIAL_MEMORY_BUDGET_BYTES = 2 * 1024 * 1024 * 1024;

/** Explicit bounds of the bridge (one call in flight; nothing is queued). */
export const BRIDGE_LIMITS = {
  /** Largest result one call may hand to Python (binary bytes or JSON characters). */
  resultBytes: 512 * 1024 * 1024,
  /** Event names in one batched parseEventFrames call. */
  batchEvents: 1_024,
  /** "bounded" instance policy: largest demoparser2 instance kept for the next call. */
  reuseInstanceBytes: 256 * 1024 * 1024,
} as const;
