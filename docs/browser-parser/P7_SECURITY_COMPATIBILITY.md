# P7 — Security, performance and browser compatibility

**Status: PARTIAL.** Security controls are implemented and unit-tested; performance and memory are measured in **one** real browser (Chrome for Testing 158, headless, Linux). Every other browser/OS is **NOT TESTED** (not available in this environment). Nothing here claims support for an untested browser.

## 1. Compatibility matrix

| Browser / OS                                            | State                         | Evidence                                                                                   |
| ------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------ |
| Chrome 158 (Chrome for Testing, headless), Linux x86_64 | **validated in real browser** | `/tmp/bp/p7/*.json` lab runs (§5); equivalence vs CPython on 2 demos (P6)                  |
| Chrome / Edge / Opera on Windows or macOS               | NOT TESTED                    | no such host here                                                                          |
| Firefox (any OS)                                        | NOT TESTED                    | not installed. Needs module Workers (FF ≥ 114), `FileReaderSync`, WASM with ≥ 1 GiB memory |
| Safari / iOS / Android                                  | NOT TESTED                    | expected to fail on memory for real demos (≈ 2 GiB peak); not a target                     |

Runtime requirements (from the code, not from tests on other browsers): module Worker (`type: "module"`), dynamic `import()` of blob URLs inside a Worker, `FileReaderSync`, `WebAssembly` with growable memory up to 4 GiB, `crypto.subtle` (SHA-256), Emscripten WORKERFS.

## 2. Security controls

| Control                         | Implementation                                                                                                                                                                                                                                             | Test                                                                                                                                                        |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production builds cannot run it | `browserOfficialActivation` returns OFF when `PROD`; the service refuses `import.meta.env.PROD` before reading any injected env                                                                                                                            | `browserOfficial.flagEnvelope.test.ts`, `browserOfficial.service.test.ts` (`refuses a production build even when the caller injects a lab env`)             |
| Not in the production bundle    | no product module imports `browserOfficial.*`; `verify:browser-parser-sealed` rejects runner markers, `browser-official/demoparser2`, `parseEventFrame`, `parsePlayerInfoFrame`                                                                            | `h3e91ExecutionDiscovery.test.ts`, `h3e91BrowserBuildIsolation.test.ts`                                                                                     |
| Kill switch                     | `gamepro.browserParser.kill` in session/local storage, fail-closed when storage throws                                                                                                                                                                     | flag tests                                                                                                                                                  |
| Integrity of the code that runs | 10 official modules, the shim and the runner pinned by SHA-256 and verified in the Worker before use                                                                                                                                                       | `browserOfficial.pins.test.ts`, `verifyOfficialSources`                                                                                                     |
| Integrity of the runtime        | each Pyodide file and wheel fetched once, SHA-256-checked, then **used from those bytes** (modules via blob URLs; WASM binary and stdlib through a fetch hook limited to those two URLs; lock file via `lockFileContents`); demoparser2 glue/WASM likewise | worker code; real Chrome run `final_chrome_test60` after the change: done, EQUIVALENT (P6 §5). No unit test of the hook itself (the Worker needs a browser) |
| WASM pins not overridable       | the service accepts URL overrides only; the envelope refuses any other artifact (`ENVELOPE_ARTIFACT_MISMATCH`)                                                                                                                                             | `flagEnvelope.test.ts`                                                                                                                                      |
| Demo stays on the device        | no network call carries demo bytes; assets are same-origin GETs                                                                                                                                                                                            | code review; lab network is localhost only                                                                                                                  |
| Bridge input validation         | method allowlist; name/prop/tick/player limits; arguments ≤ 64 MiB; validated before any WASM instance                                                                                                                                                     | `browserOfficial.bridge.test.ts`                                                                                                                            |
| Untrusted result                | envelope `trust UNTRUSTED_CLIENT_RESULT`, `canonicalAdmission BLOCKED`, `persisted false`; `validateBrowserOfficialEnvelope` for receivers                                                                                                                 | flag/envelope tests                                                                                                                                         |
| Error text                      | Worker errors are `stage:kind` identifiers; no demo content, names or SteamIDs in errors or call logs                                                                                                                                                      | protocol and bridge                                                                                                                                         |
| Stubs                           | `httpx.py` / `resource.py` are inert stubs appended last on `sys.path`: the official modules import them, the browser path never calls them                                                                                                                | `installOfficialSources`                                                                                                                                    |

## 3. Adversarial and invalid inputs

| Input                                                    | Result                                                                                          | Level                           |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------- |
| CS:GO `HL2DEMO` header                                   | `CLIENT_DEMO_INVALID` before hashing                                                            | real Chrome                     |
| 4 MB prefix of a real demo                               | `CLIENT_DEMO_CORRUPTED` (official `CorruptedDemoError`)                                         | real Chrome                     |
| Empty file                                               | `CLIENT_DEMO_INVALID`                                                                           | unit                            |
| > 128 MiB                                                | `CLIENT_DEMO_TOO_LARGE` before any read                                                         | unit                            |
| Unknown bridge method, oversized arguments, bad steamids | refused before instantiation                                                                    | unit                            |
| WASM trap / OOM / cancel inside a call                   | `PanicException` / `MemoryError` / `KeyboardInterrupt` in Python (never swallowed as "no data") | unit (fake bindgen) + shim test |
| Event series of unequal length                           | panic-kind error (native panics too)                                                            | WASM code; tag tested in unit   |

Not done: fuzzing of the parser core (upstream code, unchanged; out of scope).

## 4. Cancellation and concurrency

- **Cancel:** `AbortSignal` → `CLIENT_CANCELLED`, Worker terminated, slot released. Real Chrome: cancel at 60 s of a 112 MB parse returned `CLIENT_CANCELLED` at 60 s with no console errors, twice (before and after the review fixes); the renderer returned from 947 MiB to 223 MiB within 10 s (P4 §6). Abort between hashing and Worker start is honoured (unit test).
- **Timeout:** 30 min default; timer and abort listener removed on every exit path (unit test).
- **Concurrency:** one heavy parse per page (shared slot); a second call → `CLIENT_PARSER_BUSY` (unit test). Cross-tab locking is the P2 slot's behaviour (unchanged).

## 5. Performance (real Chrome 158, Linux, 2 vCPU)

| Run                                                      | Demo bytes  | Wall           | Run stage | Startup (assets + Pyodide + packages) | Peak renderer             | Peak total                |
| -------------------------------------------------------- | ----------- | -------------- | --------- | ------------------------------------- | ------------------------- | ------------------------- |
| hot_test60_r1 / r2 / r3                                  | 60,601,900  | 87 / 86 / 84 s | 79 s (r1) | ≈ 6.3 s                               | 1,316 / 1,309 / 1,498 MiB | 1,935 / 1,928 / 2,118 MiB |
| chrome_test60 (digests)                                  | 60,601,900  | 109 s          | 101 s     | 5.8 s                                 | 1,312 MiB                 | 1,953 MiB                 |
| chrome_cache112 (digests)                                | 112,183,291 | 181 s          | 169 s     | 8.5 s                                 | 1,805 MiB                 | 2,427 MiB                 |
| hot_cache112_r1                                          | 112,183,291 | 135 s          | 127 s     | ≈ 6.0 s                               | 1,801 MiB                 | 2,423 MiB                 |
| final_chrome_test60 (final code, verified-bytes loading) | 60,601,900  | 113 s          | 105 s     | 6.1 s                                 | 1,338 MiB                 | 1,958 MiB                 |

Lab-only runs above the 128 MiB gate: faceit266 356 s / 3,211 MiB renderer; nuke415 479 s / 4,355 MiB renderer (P4 §6).

The CPython server path runs the same demos in 26–30 s (test60) and 52 s (cache112): the browser is **≈ 3×** slower. Cause: one full demo pass per bridge call (≈ 60 calls), single-threaded, plus JSON frame transport (P4 §5).

## 6. Classification

| Item                    | State                                |
| ----------------------- | ------------------------------------ |
| Security controls       | PASS (implemented, unit-tested)      |
| Chrome 158 / Linux      | PASS (validated in real browser)     |
| Other browsers and OSes | NOT TESTED                           |
| Fuzzing                 | NOT TESTED                           |
| Performance             | PARTIAL (measured; ≈ 3× server time) |
