# P8 — Preparation for future production (flag OFF, nothing activated)

**Status: PREPARED. Not activated, not deployed, not published.** Production code paths are unchanged.

## 1. Feature flag and safe deactivation (`browserOfficial.flag.ts`)

| Condition                                                                                       | Mode                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Production build (`import.meta.env.PROD`)                                                       | **always OFF** (`PRODUCTION_BUILD`). The service also refuses `import.meta.env.PROD` unconditionally, before reading any caller-supplied env (review finding 2; test `refuses a production build even when the caller injects a lab env`). Turning it on in production needs a reviewed change of both |
| `VITE_BROWSER_OFFICIAL_PARSER` ≠ `lab`                                                          | OFF (`FLAG_NOT_SET`, the default)                                                                                                                                                                                                                                                                      |
| `gamepro.browserParser.kill` in sessionStorage/localStorage (any value), or storage unavailable | OFF (`KILL_SWITCH`, fail-closed)                                                                                                                                                                                                                                                                       |
| Otherwise                                                                                       | `lab`                                                                                                                                                                                                                                                                                                  |

- **Bundle reachability.** The official sources (≈277 kB, `browserOfficial.sources.ts`) are loaded only by a dynamic import inside the service after the flag check. The Pyodide runtime and wheels (≈21 MB) are fetched only by the Worker. No product route imports the service.
- **The product build is unchanged.** `vite.config.ts` is untouched and `public/` is byte-identical to the merge base `395e11f0` (`git diff --stat 395e11f0 -- public/` is empty).
  - The experimental demoparser2 artifact with the P3 frame exports (including `parsePlayerInfoFrame`, player-identity extraction) lives in `scripts/browser-official/artifact/demoparser2-0.42.2/`. It is built with `build_demoparser2_wasm_0422.py --variant browser-official`; the default `--variant production` refuses to emit any P3 export.
  - The Pyodide runtime, the wheels and that artifact are copied **only** by `vite.official.lab.config.mjs`.
  - `scripts/verify-browser-parser-build.mjs` (`verify:browser-parser-sealed`) fails a production build that contains `browser-official/demoparser2`, `parseEventFrame`, `parsePlayerInfoFrame` or any runner marker.

## 2. Fallback to the official parser

**Every refusal or failure of the browser runner leaves the user on the existing server path:** TUS upload → PGMQ → Railway → demoparser2 → RAW/HOT → Canonical → Metrics.

No code on this branch changes that path. A future UI integration must show the browser result as a **preview** and keep the upload flow available.

## 3. Unsupported demos and browser failures — user messages

The service returns `ClientParserError` codes. They map to the existing plain-language messages (`clientParseUserMessage`).

| Situation                                  | Code                                                           | What the user sees / does                  |
| ------------------------------------------ | -------------------------------------------------------------- | ------------------------------------------ |
| Not a CS2 demo (CS:GO, random file, empty) | `CLIENT_DEMO_INVALID`                                          | "Not a valid CS2 demo" → nothing to upload |
| Truncated / corrupted                      | `CLIENT_DEMO_CORRUPTED`                                        | Corrupted demo (official classification)   |
| Unsupported variant                        | `CLIENT_DEMO_UNSUPPORTED`                                      | Server upload remains available            |
| > 128 MiB                                  | `CLIENT_DEMO_TOO_LARGE`                                        | Use the normal upload                      |
| Another heavy parse running (tab/window)   | `CLIENT_PARSER_BUSY`                                           | Wait or use the upload                     |
| Runtime files failed integrity             | `CLIENT_WASM_INTEGRITY_MISMATCH`                               | Upload; also a monitoring signal           |
| Runtime unavailable (network, old browser) | `CLIENT_WASM_ARTIFACT_UNAVAILABLE` / `CLIENT_WASM_LOAD_FAILED` | Upload                                     |
| Out of memory                              | `CLIENT_WASM_MEMORY_FAILURE`                                   | Upload                                     |
| Timeout (30 min)                           | `CLIENT_PARSE_TIMEOUT`                                         | Upload                                     |
| User cancelled                             | `CLIENT_CANCELLED`                                             | —                                          |

## 4. Diagnostics, monitoring and version identification

- **Errors** carry a fixed `stage:kind` (for example `PYODIDE:PyodideLoadFailed`). Never free text, never demo content.
- **Per-call log** (`BridgeCallRecord`): API, event name, duration, preload time, WASM memory, result size, error kind. It contains no values.
- **Worker timings:** assets, pyodide, packages, wasm, run, total; also `pyodideHeapBytes`.
- **Identity.** In HOT and the envelope:
  - `parser.revision = browser-official:<officialSourcesDigest[:16]>`;
  - `build_revision = pyodide-314.0.8+runner:<runnerDigest[:16]>`, where the runner digest covers the shim and runner SHA-256 pins, the bridge protocol version and the WASM/glue pins (review finding 4);
  - `runtime = pyodide-wasm-browser`.
- **Processing origin:** `origin BROWSER` and `processingSource browser-official-pipeline`.
- **Monitoring** (proposal, needs a backend): count the codes above per browser/OS, plus p50/p95 of `totalMs` and of the peak memory signal. Alert on any `CLIENT_WASM_INTEGRITY_MISMATCH`.

## 5. Result validation and duplicate protection

- `validateBrowserOfficialEnvelope` checks a received envelope as untrusted data: schema, trust fields, digests, demo binding, parser binding, contract, HOT sections and size.
- The idempotency key (P5 §3) is stable for the same demo and runner, so a server can deduplicate.

## 6. Gradual activation strategy (proposal)

Each stage needs the owner's explicit approval and a reviewed PR. None is started.

| Stage | Scope                                                                                                        | Exit criteria                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | Lab only (now)                                                                                               | P6 equivalence on more real demos. Firefox/Edge/Windows/macOS measurements (P7 gaps)                                                                                                                                                                                                                                                                                                                                              |
| 1     | Internal accounts, **preview only** (server parse stays authoritative), demos ≤ 128 MiB, desktop Chrome/Edge | The browser HOT equals the server HOT for ≥ 99 % of internal demos, compared with `compare.py` semantics: every leaf except the declared identity/environment fields (`parser.revision`/`build_revision`/`runtime`, `provenance` runtime-surface digests, `demo.upload_id`). A plain whole-HOT digest cannot be used: HOT carries the parser identity, which differs by design. No `CLIENT_WASM_MEMORY_FAILURE` on 8 GiB machines |
| 2     | Opt-in users, preview                                                                                        | Same, plus measured bandwidth/storage savings. Server load unchanged                                                                                                                                                                                                                                                                                                                                                              |
| 3     | Browser result accepted for non-competitive views with sampled server re-verification                        | Requires the backend endpoint, the trust strategy and contract states (P5 §5)                                                                                                                                                                                                                                                                                                                                                     |

## 7. Rollback plan

1. **Immediate, per user.** Set the kill-switch storage key (support can ask a user to set it).
2. **Global.** Rebuild without `VITE_BROWSER_OFFICIAL_PARSER` (the default). Production builds are OFF regardless.
3. **Code.** Revert the PR. The browser runner is additive: `src/lib/browser-official/**`, the P3 WASM exports and the lab scripts. The server pipeline never depended on it.
4. **WASM artifact.** Nothing to roll back in production: the production artifact under `public/client-parser/demoparser2/0.42.2/` is unchanged. The experimental artifact is a separate directory used only by the lab build.

## 8. Operational documentation

| Topic                     | Where                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Reproduce the equivalence | `docs/browser-parser/P6_OFFICIAL_COMPARISON.md` §4                                                                                               |
| Build the lab             | `scripts/browser-official/lab/vite.official.lab.config.mjs` (header)                                                                             |
| Pins                      | `src/lib/browser-official/browserOfficial.constants.ts`. A change to the official parser fails `browserOfficial.pins.test.ts` until P6 is re-run |
