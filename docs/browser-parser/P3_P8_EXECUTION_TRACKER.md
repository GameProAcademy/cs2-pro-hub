# Browser Parser P3–P8 — execution tracker

> Resume here. Always re-check the real Git state first: `main`, this branch, #604/#612 heads.

| Item              | Value                                                                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Branch            | `feat/browser-parser-p3-p8` (from `main` `f5e774a0` + merge of #612 `9b8fa650`)                                                         |
| Base merge commit | `395e11f0`                                                                                                                              |
| PRs #604 / #612   | untouched (`7bcad0bd` / `9b8fa650`)                                                                                                     |
| Production        | untouched. No deploy, no publish, no flag turned on. `public/` byte-identical to the base (`git diff --stat 395e11f0 -- public/` empty) |
| Official engine   | `services/cs2-demo-parser/**` and the Metrics Engine: **not modified** (`git diff --stat 395e11f0 -- services/` empty)                  |

## Architecture decision (D1, 2026-12-12)

Do not write a second parser or a second derivation engine in TypeScript. The browser runs the **official derivation code itself**:

- the files of `services/cs2-demo-parser/*.py` (10 modules), imported verbatim by the bundler (`?raw`) and pinned by SHA-256;
- executed inside **Pyodide 314.0.8** (CPython 3.14.2 on WASM) in a dedicated module Worker;
- with a `demoparser2` **shim** (pinned) that answers the library calls from an **experimental demoparser2 0.42.2 WASM artifact** with frame exports that mirror the native Python binding (`ParsingMode::Normal`, same column assembly). The artifact lives in `scripts/browser-official/artifact/` and is copied only into the lab build.

The browser output is the official contract set: `RawParserOutput`, prepared RAW evidence, HOT payload. It is wrapped in an **untrusted** envelope (`canonicalAdmission BLOCKED`, `persisted false`). It does **not** feed the TypeScript normalizer, Canonical or the Metrics Engine.

**Cost:** ≈ 21 MB of runtime assets (lab only), ≈ 3× the server's parse time, ≈ 0.8 GiB runtime memory on top of the official algorithm's own.

## Phases

| Phase                                | State                                                                          | Main commits                        | Document                       |
| ------------------------------------ | ------------------------------------------------------------------------------ | ----------------------------------- | ------------------------------ |
| Audit                                | DONE                                                                           | `59c53aaa`                          | `P3_P8_INITIAL_AUDIT.md`       |
| P3 compatibility/correction          | **PASS**                                                                       | `f2fc6e84`, `a00978a9f`             | `P3_WASM_CALL_PARITY.md`       |
| P4 memory/streaming                  | **PARTIAL** (measured; true streaming not possible without parser-core change) | `523ba14e`, `a00978a9f`             | `P4_MEMORY_STREAMING.md`       |
| P5 integration (adapters, contracts) | **PASS (experimental)** — not connected to any backend                         | `55f118da`, `e09c6b48`, `7a8682ef`  | `P5_INTEGRATION.md`            |
| P6 comparison vs official            | **PASS** on 6 demos (Node) + 2 (Chrome); 0 semantic diffs                      | `55f118da`, `356bdc82`              | `P6_OFFICIAL_COMPARISON.md`    |
| P7 security/performance/compat       | **PARTIAL** — Chrome 158/Linux only; others NOT TESTED                         | `523ba14e`, `a00978a9f`             | `P7_SECURITY_COMPATIBILITY.md` |
| P8 flag OFF/fallback/rollback        | **PASS (prepared, not activated)**                                             | `e09c6b48`, `e6bbb947`, `a00978a9f` | `P8_ACTIVATION_READINESS.md`   |
| Independent review                   | DONE — 14 findings, 0 critical; fixes in `a00978a9f`                           | —                                   | final report §N                |
| QG (local)                           | see final report §H                                                            | —                                   | —                              |

## Log

- 06:20 UTC — audit done; branch created; spike of the official pipeline under Pyodide succeeded on `test_demo.dem`.
- P3 — root cause of every WASM/Python divergence: `ForceSingleThreaded` vs `ParsingMode::Normal`. Frame exports added; shim with real pandas.
- P5/P6 — runner, bridge, Node host, CPython reference, comparator; test60 and cache112 EQUIVALENT in full mode (9.7 M / 11.8 M leaves).
- P7 — module Worker, Chrome lab; test60/cache112 EQUIVALENT in real Chrome.
- Review — 14 findings. Fixes: production artifact restored (P3 exports moved to a lab-only artifact), PROD guard, abort/timeout cleanup, shim/runner pins, verified-bytes loading, RawEvidenceMissing, native constructor error, length-check panic, compare `NOT_COMPARABLE`.
- P6 batch — faceit266, demo2_362, mirage390, nuke415 EQUIVALENT (digests).
- Final re-verification with the final code: see `P6_OFFICIAL_COMPARISON.md` §5.
