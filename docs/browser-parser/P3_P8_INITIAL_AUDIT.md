# Browser Parser P3–P8: initial audit

Audit date: 2026-12-12, ~06:20 UTC. Every value below was read from GitHub or the code at that time. No earlier report was trusted without checking it again.

## 1. GitHub state

| Item                                                 | Value                                                                                                                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `main`                                               | `f5e774a08` "Merge pull request #628" (GamePro, 2026-12-12 04:34 UTC)                                                                                                         |
| Recently merged                                      | #628, #627, #626, #624, #623, #622, #621, #620, #618, #615. All UX/docs; none touches the browser parser                                                                      |
| PR #604 `feat/p1-1-wasm-0422-hardening`              | open, Draft, head `7bcad0bd`, last update 2026-12-11 18:38 UTC. No new commits since the consolidation                                                                        |
| PR #612 `feat/p2-browser-parser-memory-optimization` | open, Draft, head `9b8fa650`, stacked on #604 (contains all its commits). No new commits since the consolidation                                                              |
| Base of both PRs                                     | `main` `91a613c0` (merged into them on 2026-12-11)                                                                                                                            |
| `main` since `91a613c0`                              | 28 commits, 51 files. **Zero overlap** with the 61 files of #612. `git merge-tree origin/main origin/feat/p2-…` is clean. The PR code is still compatible with current `main` |
| Other experimental branches                          | `fix/a91-*`, `fix/parser-*`, `feat/parser-*` (older A9.1 / parser-governance work), none open as a PR for the browser parser                                                  |

## 2. Branch for this mission

`feat/browser-parser-p3-p8`:

- created from `main` `f5e774a0`;
- then a `--no-ff` merge of #612 head `9b8fa650` (which contains #604 head `7bcad0bd`), merge commit `395e11f0`.

The merge has no conflicts. Reasons for taking all of P1.1 and P2 instead of cherry-picking:

- P2 shares 15 files with P1.1 and changes them additively (`docs/client-parser/COMMIT_GRAPH_AND_DEPENDENCY_AUDIT.md`);
- the pinned WASM artifact `871bf062…` exists only in P2;
- cherry-picking would rewrite history that the PRs still own.

#604 and #612 were not changed, rebased or commented on.

## 3. Code audit (state inherited from P1.1 + P2)

| Area                    | Real state                                                                                                                                                                                                                                                                                                           | Evidence                                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| WASM                    | demoparser2 **0.42.2** built from upstream `dd71c09b` with the A9.1 hermetic patches, `p11Wrapper` (F12) and `p2Wrapper`/`p2Core` (compact grenades, list_props memoization). Artifact `871bf062…` (3,324,974 B), glue `c1fd4551…`, rebuilt twice in CI by `p11-wasm-0422-provenance.yml`                            | `public/client-parser/demoparser2/0.42.2/artifact-manifest.json`, `scripts/client-parser/build_demoparser2_wasm_0422.py` |
| WASM API surface        | `parseHeader`, `listGameEvents`, `listUpdatedFields`, `parseEvent(s)`, `parseTicks`, `parseGrenades(+Columns/Compact)`. **No `parsePlayerInfo`**                                                                                                                                                                     | glue `demoparser2.js`                                                                                                    |
| Workers                 | Hash Worker. Coordinator Worker (verifies glue and WASM by SHA-256). One disposable step Worker per parser call (fresh instance)                                                                                                                                                                                     | `clientParser.worker.ts`, `clientParser.step.worker.ts`                                                                  |
| Reading the demo        | 8 MiB BYOB reader from the `Blob` straight into WASM memory: one copy of the demo, in WASM, per step. **Not streaming**: the parser core needs the whole demo as one buffer                                                                                                                                          | `clientParser.wasmGlue.ts` header comment                                                                                |
| Output                  | An _evidence envelope_ (`ClientParseResult`). It holds bounded samples (1,000 events, 256 grenades, tick probe), inventories, digests and capabilities. **It is not the official RAW contract**: no complete event tables, `playerInventory` always `UNAVAILABLE`, `coverage.*` false, Canonical admission `BLOCKED` | `clientParser.types.ts`, `clientParser.execution.ts`                                                                     |
| Limits                  | `CLIENT_DEMO_MAX_BYTES = 128 MiB` (`clientParser.types.ts:21`). `CLIENT_RESULT_MAX_BYTES = 2 MiB`. `CLIENT_PARSE_TIMEOUT_MS = 5 min`. Admission: one heavy parse per origin plus a labelled memory estimate                                                                                                          | `clientParser.types.ts`, `clientParser.admission.ts`                                                                     |
| Production reachability | `ClientParserService` refuses under `import.meta.env.PROD`. POC route is dev-only. Sealed production bundle (H3E91 isolation tests)                                                                                                                                                                                  | `clientParser.service.ts`, `src/lib/pipeline/__tests__/h3e91BrowserBuildIsolation.test.ts`                               |
| Canonical contract      | `canonical-demo-v3`: all **105/105** fields are `not_authorized` on the `browser` path ("no browser Canonical writer exists"). On the server path: 72 `available`, 13 `unsupported`, 10 `legitimately_empty`, 10 `not_authorized`                                                                                    | `docs/client-parser/canonical-demo-v3/contract.json`                                                                     |
| Known divergences       | F12 closed (property names equal to Python on 3 demos). F17 (`server_cvar` rows) classified as an upstream bug that Python expands into duplicates. WASM/Python event parity is **not total**                                                                                                                        | `docs/client-parser/P1_1_WASM_0422_HARDENING_REPORT.md`                                                                  |
| Unit/integration tests  | 26 test files in `src/lib/client-parser/__tests__` (real pinned WASM in Node on synthetic bytes; no DEM in CI)                                                                                                                                                                                                       | —                                                                                                                        |
| Browsers tested before  | Chrome for Testing 158 on Linux only (lab). Firefox, Edge, Opera, Windows: never tested                                                                                                                                                                                                                              | P2 reports                                                                                                               |

## 4. Phase status at the start of this mission

| Item | Real state                                                                                                                                 | Evidence                                                   | Pending                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- | ---------------------------------------------- |
| P1.1 | **PARTIAL** by its own report. G1–G7 and G9–G14 PASS; G8 PARTIAL. F12 PASS. F17 classified                                                 | PR #604 `7bcad0bd`; `P1_1_WASM_0422_HARDENING_REPORT.md`   | G8 peak (closed by P2)                         |
| P2   | **PASS in the lab** (G8-A/B/C) on Chrome 158/Linux, 3 real demos, 5+5 runs. Peak −22.7/−33.1/−37.3 %. Same semantic digests                | PR #612 `9b8fa650`; `P2_MEMORY_OPTIMIZATION_REPORT.md` §11 | Only Linux/Chrome; estimate fitted on one host |
| P3   | Not started. The "P3 advanced memory plan" in #612 is planning only, and its scope is this mission's P4                                    | `P3_ADVANCED_MEMORY_OPTIMIZATION_PLAN.md`                  | all                                            |
| P4   | Not started. No streaming exists                                                                                                           | wasmGlue header ("NOT streaming")                          | all                                            |
| P5   | Not started. The browser output is an evidence envelope, not the official contract. The browser Canonical path is 105/105 `not_authorized` | contract.json                                              | all                                            |
| P6   | Only call-level parity work (F12/F17, `wasm-python-parity.md`). No comparison of the **official output**                                   | —                                                          | all                                            |
| P7   | Chrome/Linux lab only                                                                                                                      | P2 docs                                                    | Firefox, Edge, Opera, Windows                  |
| P8   | No feature flag. "Off" is enforced by the dev-only service                                                                                 | `clientParser.service.ts`                                  | all                                            |

## 5. Real demos available to this sandbox (owner-provided, never uploaded anywhere)

| Demo                                                                         | Size          | ≤ 128 MiB                 |
| ---------------------------------------------------------------------------- | ------------- | ------------------------- |
| upstream `test_demo.dem` (LaihoE/demoparser repository test demo, de_mirage) | 60,601,900 B  | yes                       |
| de_cache (owner upload)                                                      | 112,183,291 B | yes                       |
| faceit mirage (owner upload)                                                 | 266,523,128 B | no (lab-only limit raise) |
| demo2 (owner upload)                                                         | 362,213,168 B | no                        |
| de_mirage (owner upload)                                                     | 390,819,015 B | no                        |
| nuke NOVA vs 100 Thieves vs Imperial (owner upload)                          | 415,821,339 B | no                        |

None of these demos goes into Git, CI or any report.

## 6. First technical finding (spike, 2026-12-12)

The official parser `services/cs2-demo-parser/parser.py` (and its modules) was run **unchanged** inside Pyodide 314.0.8 (CPython compiled to WASM). It ran in Node, against a 60-line `demoparser2` shim backed by the pinned WASM build.

On `test_demo.dem` it completed with:

- 57 parser calls (CPython native makes the same calls);
- 68 s, against 30 s for CPython on the same host.

The output has the official `RawParserOutput` shape: `events`, `rounds`, `players`, `raw_evidence`, `match_end_evidence`, `round_trajectories`.

The first diff against CPython shows four kinds of difference:

1. **Shim-level, fixable.**
   - Float columns whose values are whole numbers lose their float type across JSON.
   - Keys absent from every WASM row are missing, while pandas keeps the column.
2. **WASM surface gap.** `parse_player_info` is missing, so `players = []`.
3. **Upstream/runtime differences.**
   - `server_cvar` (F17).
   - Grenade rows: 526,259 (WASM) against 517,048 (Python).
   - `list_updated_fields` membership on this demo.
4. **Ordering-sensitive sections**, which need a keyed comparison.

This decides the architecture of P5 and P6 (see the tracker). The browser runs the **official** pipeline instead of a second engine.
