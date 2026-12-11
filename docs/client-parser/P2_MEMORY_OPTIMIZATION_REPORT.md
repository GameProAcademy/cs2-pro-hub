# P2 — Browser parser memory optimization and admission control

**Final status: see §11 (gate matrix) and §12.**

**Scope.** Only the browser parser POC (dev-only) and its own WASM build:
- No product module, backend, Railway, Lovable, database, migration, Python parser, Metrics Engine, extension or H.2 gate was changed.
- The 128 MiB limit is unchanged.
- No merge and no deploy.

**Branch and base.** Branch `feat/p2-browser-parser-memory-optimization`, based on the P1.1 checkpoint `63d461bb` (§13).

## 1. Executive summary

**Three changes, each measured on its own (§5):**

| Change | What it does | Effect |
| --- | --- | --- |
| B1 — compact transport of the grenade table | Wrapper-only WASM export plus a JS summarizer | The heaviest operation's renderer peak falls 38 % |
| B2 — one reusable read buffer per preload | — | Removes about 50 short-lived 8 MiB buffers per call |
| C1 — memoization of the `list_props` bookkeeping | 3 exact edits in the parser core of *our* WASM build | `listUpdatedFields` is about 5× faster; F12 semantics are unchanged |

**Interleaved final benchmark** (P1.1 vs P2, 5 + 5 runs per demo, same host and instrument; `P2_BENCHMARK_RESULTS.md`):

| Demo | Renderer peak (median) | Total time (median) |
| --- | --- | --- |
| cache 112 MB | 793 → **613 MiB (−22.7 %)** | 36.5 → **19.6 s (−46 %)** |
| mirage 267 MB | 1426 → **954 MiB (−33.1 %)** | 77.0 → **41.3 s (−46 %)** |
| nuke 416 MB | 1920 → **1203 MiB (−37.3 %)** | 116.8 → **61.4 s (−47 %)** |

- The worst case also improved on every demo: max 825 → 623, 1711 → 1116 and 1928 → 1334 MiB.
- The data is identical: same grenade digest, same F12 inventory (980/984/985, equal to Python 0.42.2), same semantic result digest (§7).
- Admission control (§8): one heavy parse per origin; a refusal based on an estimate that is labelled as an estimate; the 128 MiB limit preserved.

## 2. Previous architecture (P1.1)

- **Service** (page) → **coordinator Worker** → one disposable **step Worker** per parser call, at most one alive.
- Each step instantiates the pinned WASM, reads the demo `File` into its own linear memory (8 MiB `Blob.slice().arrayBuffer()` blocks), runs one call and is terminated.
- The grenade table came out of WASM through `serde_wasm_bindgen` as one JS value per cell. The step Worker summarized it (row count, samples, streaming SHA-256), and only the summary went to the coordinator.

## 3. The memory problem and its root cause

Phase A (`P2_MEMORY_BASELINE.md`) measured every step. The renderer peak of all three demos falls in `parseGrenadesColumns` (nuke: 3,088,998 rows × 8 columns). In WASM:

| Stage | Size (nuke) |
| --- | --- |
| Demo bytes | 405 MiB |
| Added by `parse_demo` | 449 MiB (the table as `Vec<Option<Variant>>` columns, one heap `String` per row for type and name) |
| Added by serialization | 89 MiB (`OutputSerdeHelperStruct::serialize` first copies the u64 `steamid` column into one `String` per row) |
| **Total** | **943 MiB** |

**Outside WASM, at the same time:**
- `serde_wasm_bindgen` materialized about 24.7 M JS values: numbers, strings and `undefined`.
- The digest pass over those arrays took the renderer from about 1000 to 1923 MiB.

**Root cause:** the same table existed twice at the peak, once in Rust and once as millions of JS values, with the 405 MiB demo still resident.

`listUpdatedFields` (the F12 fix) was the biggest time cost. It took 57–61 s on nuke, while WASM grew only 6 MiB.

## 4. Phase B — `parseGrenadesColumns` in demoparser2 v0.42.2

| Question | Answer (with source) |
| --- | --- |
| 1. How are rows accumulated? | `second_pass/collect_data.rs::collect_projectiles` runs on every tick, for every live projectile or grenade entity. It builds a `vec![]` of 8 `(id, Option<Variant>)` pairs and pushes each into `self.output: AHashMap<u32, PropColumn>`, using `PropColumn::push` → `VarVec::push_variant`. |
| 2. Which structures? | `VarVec::{F32, I32}(Vec<Option<_>>)`, `U64(Vec<Option<u64>>)`, `String(Vec<Option<String>>)`. In wasm32 that is about 128 B per row, with one heap allocation per row for `grenade_type` and for `name`. |
| 3. Intermediate copies? | `combine_outputs` (single-threaded) moves the df, with no copy. The wrapper clones `prop_infos` (small). `serialize` copies the steamid column into `Vec<Option<String>>`, adding 89 MiB in WASM on nuke. |
| 4. Is the columnar result efficient? | In Rust, moderately: `Option<String>` per row. As a JS value tree, no: one JS value per cell. |
| 5. Unneeded Rust ↔ JS conversions? | Yes. Every cell became a JS value only to be hashed and dropped inside the same step Worker. |
| 6. Does serialization duplicate the data? | Yes, twice: the steamid strings inside WASM, and the whole table on the JS heap. |
| 7. Can simultaneous representations be avoided? | **Yes, and this is B1.** |
| 8. Can the data be processed in blocks? | Encoding and digest, yes: B1 works in blocks of 65,536 rows. Parsing, no (§6). |
| 9. Does the parser need the whole demo in memory? | Yes. `FirstPassParser<'a>` and `SecondPassParser<'a>` borrow `&'a [u8]` for the whole parse (`first_pass/parser.rs:91`, `second_pass/parser.rs:82`). |
| 10. Peak inside the call? | nuke: 854 MiB of WASM after `parse_demo` and 943 MiB after serialization (`a91MemoryProbe`). Native, same source: heap high-water 476.5 MiB above the demo, 471.7 MiB live after the parse. |

### B1 — compact transport (implemented)

**New WASM export `parseGrenadesColumnsCompact`**, appended by `apply_p2_wrapper_patches` from `scripts/client-parser/p2_grenade_columns_compact.rs`. The parser core is not touched by B1. It has the same `ParserInputs` and the same `parse_demo` as `parseGrenadesColumns`. Then:
- `drop(file)`: the demo bytes are released right after the parse.
- Columns are taken one at a time from the df in `OutputSerdeHelperStruct::serialize` order. Each one is released after it is encoded, so freed linear memory is reused and WASM does not grow.
- `F32`, `I32` and `U32` become a typed array plus a validity `Uint8Array`. `Bool` becomes a `Uint8Array` plus validity.
- `String` and `U64` become a dictionary of strings plus a `Uint32Array` of indices, with `u32::MAX` meaning absent. The U64 text is `u64::to_string`, exactly as `serialize` produces it.
- Any other column type keeps its per-cell serde value.
- Typed arrays are filled through 65,536-element staging buffers, so no extra full-size copy exists in WASM.

**JS side, in the step Worker:**
- `summarizeCompactColumnTable` (`clientParser.columns.ts`) rebuilds each 65,536-row batch as a plain JS array of exactly the values serde would yield: f64 of the f32, numbers, booleans, strings, `undefined` when absent.
- It hashes that batch with the same `JSON.stringify` + replacer as before. A shared `digestColumns()` serves both paths, so the samples, the digest and the byte count are identical by construction.
- The step Worker uses the compact export only for `parseGrenadesColumns` with `summarize: "COLUMN_TABLE"`.
- The logical call, its arguments and its evidence (`apiCalls[].api = "parseGrenadesColumns"`, normalized digest) are unchanged.
- `phases.transport` records `"COMPACT"`. If an artifact lacked the export, the step Worker would use the per-cell path: same data, P1.1 memory. The pinned hash prevents that artifact from loading.

**Result for the grenade operation (nuke):**
- WASM: 943 → 854 MiB.
- Renderer peak during the call: 1420 → 1060 MiB; during the summary: 1923 → 1180 MiB.
- Summary time 9.1 → 8.8 s.

### B2 — reusable read buffer (implemented)

`preloadBlobIntoWasm` reads through `blob.stream().getReader({ mode: "byob" })`:
- one 8 MiB `ArrayBuffer` is transferred back and forth, instead of about 50 new 8 MiB buffers per call on nuke;
- `Blob.slice()` remains the fallback when there is no BYOB reader;
- it is fail-closed: a short stream gives `CLIENT_DEMO_INVALID`.

Peak unchanged (§5). Preload windows lower: nuke `parseHeader` 663 → 548 MiB, cache 269 → 194 MiB.

## 5. Experiments (each change on its own)

Nuke, 5 runs each. Laboratory switches: `LAB_DISABLE=byob|compact`.

| Variant | Renderer peak median (min–max) | `listUpdatedFields` | Grenade call |
| --- | --- | --- | --- |
| P1.1 | 1921.1 (1871.1–1970.7) | 57.0 s | 12.9 s |
| B2 only | 1881.4 (1879.7–2018.4) | 60.2 s | 13.1 s |
| B1 only | 1189.3 (1183.2–1311.1) | 66.3 s | 11.3 s |
| B1 + B2 (best experimental) | 1186.6 (1177.9–1377.4) | 67.4 s | 10.8 s |
| B1 + B2 + C1 (final) | 1203.2 (1192.2–1333.6) | 11.8 s | 9.8 s |

The 57–67 s spread of `listUpdatedFields` across these batches is host noise between non-interleaved batches: no variant changes that call before C1. The final comparison was therefore run interleaved.

### Alternatives considered and not done

| Alternative | Why not |
| --- | --- |
| Digest in Rust (no JS values at all) | Would need byte-identical ECMAScript `Number.prototype.toString` and `JSON.stringify` escaping in Rust, plus a new crate (`ryu-js`). The risk of a silent digest change is high, and B1 already removes the JS table. |
| Zero-copy views over WASM memory | Saves about 110 MiB more on nuke (the typed arrays). It needs handle and ptr/len exports and lifetime management across the summary. Proposed for later. |
| String interning in `collect_projectiles` (parser core) | Would save about 56 B per row (about 165 MiB of WASM on nuke). It changes `VarVec` for every API that shares it (`parseGrenades`, `parseTicks`, …), which is too wide for P2. Documented as the next core step (§10). |
| `wasm-opt -O3` and SIMD | New, separately pinned toolchain (binaryen). Speed, not peak. Not needed after C1. |
| Raising the 128 MiB limit | Not authorized. Not done. |

## 6. Phase D — incremental processing and streaming

| Alternative | Upstream allows? | Core change? | New WASM API? | Semantics kept? | Memory | Time | Complexity | Determinism | Worker protocol | Browser |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| True streaming input (no contiguous demo) | No: `&'a [u8]` borrowed by both passes; second pass seeks by offsets | Yes, input layer rewrite (Read + Seek, lifetimes) | Yes | Not proven | −405 MiB possible | ? | Very high | Risky | Yes | Yes |
| Incremental events | No: events are collected into `Vec`s for the whole parse | Yes | Yes | Would need full re-proof | Small (events are small) | ≈ | High | Risky | Yes | Yes |
| Incremental grenades (rows emitted while parsing) | No: rows are pushed into the df during the second pass | Yes, callback or sink in `collect_projectiles` | Yes | Provable by digest | −449 MiB possible | ≈ | High | OK if ordered | Yes | Yes |
| Columns in blocks after the parse (**B1**) | Yes, wrapper only | No | Yes (`parseGrenadesColumnsCompact`) | **Proven** (§7) | **−38 % peak** | Faster | Low | Same digest | No (same messages) | Yes |
| Block transfer between Workers | Not needed: only the summary crosses | — | — | — | — | — | — | — | — | — |
| Early release of consumed blocks | Demo: only after the parse (B1 `drop(file)`). Columns: yes (B1) | No | — | Yes | Included in B1 | — | Low | Yes | No | Yes |
| Less array retention | Yes (B1, B2) | No | — | Yes | Included | — | Low | Yes | No | Yes |
| Incremental hash | Already present: SHA-256 of the demo in 8 MiB blocks (`largeDemHash.worker.ts`), digest in 65,536-row batches | — | — | — | — | — | — | — | — | — |
| Incremental normalization | Already batch-wise (digest batches) | — | — | — | — | — | — | — | — | — |

**There is no true streaming in P2.** The demo is still read in 8 MiB blocks into **one contiguous WASM buffer** that the parser needs whole.

## 7. Phase C — `listUpdatedFields` cost (F12 preserved)

The cost was measured natively, single-threaded, on the same parser source (`/tmp/p2/native`, nuke):

| Parse | Time |
| --- | --- |
| Grenade parse, `parse_ents: true`, `list_props: false` | 5.6 s |
| Same, `list_props: true` | 37.8 s |
| `listUpdatedFields` | 38.1 s |

So the entity parse is not the cost. The `list_props` bookkeeping is.

**Why.** `second_pass/entities.rs::decode_entity_update` does the following for **every decoded field update**:
1. runs `should_emit_prop_to_listen(full_name)`, which splits the name;
2. runs `convert_weapon_prefix_to_general(full_name)`, which collects a `Vec`, joins and allocates a `String`;
3. hashes the result into an `AHashSet`.

Both functions depend only on `full_name`, and the insert is idempotent.

**C1 (implemented).** `apply_p2_core_patches` makes 3 exact edits, fail-closed:
- `second_pass/parser_settings.rs`: a new field `p2_listed_raw_names: AHashSet<String>` and its initialization;
- `second_pass/entities.rs`: the same two calls, run only the first time a raw `full_name` is seen.

The inserted set is the same by construction (memoization of pure functions).

### Answers to the Phase C questions

| Question | Answer |
| --- | --- |
| Entities traversed more than needed? | No; the same single pass. |
| Reuse data from another call? | Yes. The grenade parse with `list_props: true` yields the identical name set (native: equal on all 3 demos, df fingerprint unchanged). Not adopted, because it changes the call list and evidence contract. Documented. |
| Names without materializing all entities? | No: names come from decoded updates. |
| Suitable internal API? | `list_props` itself; it was only slow. |
| One pass? | Yes, it is one pass. |
| Incremental? | It already is (set insertion). |
| Retention? | Negligible: 6 MiB of WASM. |
| Cost proportional to? | The number of decoded field updates (×7 before C1), not to events. |

### Evidence

**Native, after C1** (`/tmp/p2/native_p2core.txt`):
- `listUpdatedFields`: cache 12.16 → 1.89 s, nuke 38.14 → 5.32 s;
- counts 980 / 984 / 985;
- the grenade df fingerprint is unchanged with and without `list_props`.

**WASM, real browser:** `listUpdatedFields` median cache 19.4 → 3.8 s, mirage 38.6 → 7.4 s, nuke 59.3 → 11.8 s.

**F12 equality with Python 0.42.2**, re-run on the final artifact `871bf062…` (`scripts/client-parser/lab/f12_equivalence.mjs`, `/tmp/p2/f12_p2_artifact.txt`): cache 980/980, mirage 984/984, nuke 985/985, all exit 0.

**Unchanged:**
- `parse_ents: true` and `uniq_prop_names`;
- the validator (`semantics: "UPDATED_PROPERTY_NAMES"`, and the rejection of event-name inventories, with its tests).

## 8. Phase E/F/G — admission, lifecycle and equivalence in the real browser

All runs below used the final P2 laboratory bundle (Chrome 158). Runs: `/tmp/p2/results/{EQ,CAN,ADM}_*`.

### 8.1 Equivalence (Phase G)

**Method.** Two runs each of P1.1 and P2 per demo, with the lab page computing a semantic digest (`lab/main.ts::semanticDigest`):
- it keeps every section of the result: header, event inventory, updated property inventory, event rows per event, round evidence, grenades, tick probe, capabilities, coverage, failures and status;
- it keeps every per-call normalized digest;
- it leaves out only measurements (`performance`, call durations), per-run identity (authorization, file name and date) and the parser/artifact identity (artifact hashes, served URLs, runtime surface). Those legitimately differ between builds and laboratory ports, which is why the plain `resultDigest` differs across builds while staying stable within each build.

| Demo | P1.1 run 1 / run 2 | P2 run 1 / run 2 | Equal |
| --- | --- | --- | --- |
| cache | `7689ed1d48aed7c9` / same | `7689ed1d48aed7c9` / same | **yes** |
| mirage | `c2d5fa01a896425f` / same | `c2d5fa01a896425f` / same | **yes** |
| nuke | `f334dbca953486af` / same | `f334dbca953486af` / same | **yes** |

Also checked:
- **Grenade digest** (`grenadeEvidence.normalizedDigest`), equal in all 30 benchmark runs: cache `4f9f1d00…`, mirage `a3dba3b6…`, nuke `f55a4a36…`.
- **Per-call digests and the event table.** On cache, every per-call normalized digest (header, events, F12, events, ticks, grenades) and the per-event row counts were compared one by one between P1.1 and P2: equal (`smoke_p2_cache_parse`).
- **Server validation.** The POC server validator accepted every P2 result (`accepted: true`, Canonical still `BLOCKED`).
- **F12.** 980/984/985, equal to Python 0.42.2 (§7).
- **parseEvents vs parseEvent.** Unchanged: P2 does not touch event parsing, and the parseEvents call digests are equal.
- **F17.** `server_cvar` rows are unchanged: equal semantic digests include the per-event counts. The divergence documented in P1.1 remains and is not corrected. WASM/Python event parity is **not** total.
- **Determinism.** Every variant produced one semantic digest across its runs, and one grenade digest across all its runs.

### 8.2 Lifecycle and cancellation (Phase F)

One nuke run per point:

| Cancelled at | Stage reached | Result | Workers alive after 5 s | Chrome total after settling |
| --- | --- | --- | --- | --- |
| 5.0 s | HASHING (reading the file for SHA-256) | `CLIENT_CANCELLED` | 0 | 923 MiB (idle about 905) |
| 20.0 s | DISCOVERING_EVENTS (`listUpdatedFields` step parsing) | `CLIENT_CANCELLED` | 0 | 954 MiB |
| 47.5 s | BUILDING_RESULT at 44.4 s: grenade step, preload or start of the call | `CLIENT_CANCELLED` | 0 | 1075 MiB |
| 63.0 s | BUILDING_RESULT at 46.2 s: grenade step summary and digest (normalization) | `CLIENT_CANCELLED` | 0 | 988 MiB |

- The stage inside BUILDING_RESULT is inferred from timing: preload about 3 s, then the call about 10 s, then the summary. The P2 complete runs put the summary at about +13 to +21 s.
- In all 30 benchmark runs: 6 step Workers created, 6 terminated, at most 1 at a time, and 0 alive after settling.

**Unit tests** cover:
- every termination path of the step Worker: success, parser error, trap, memory, protocol, Worker error, message error, timeout, abort, creation failure;
- late or duplicate messages ignored;
- never two at once;
- the compact transport;
- BYOB preload and its fail-closed path;
- the service lifecycle, including admission.

### 8.3 Admission (Phase E)

| Run | What happened |
| --- | --- |
| `ADM_p2_cache_twoservices_r1` | Two services in one page: the first completed; the second was refused at once with `CLIENT_PARSER_BUSY`. After both settled, a third parse was admitted (cancelled on purpose at 1.5 s, giving `CLIENT_CANCELLED`, not `BUSY`). |
| `ADM_p2_cache_twotabs_r1` | Two tabs of the same origin: tab 1 completed; tab 2 was refused with `CLIENT_PARSER_BUSY` in 12.9 ms (Web Locks). |
| `FIN_p2_mirage_prodreject_r1` | 266 MB demo in the product-limit bundle: `CLIENT_DEMO_TOO_LARGE`. |

The estimated-memory refusal is not exercised in the browser here: headless Chrome reports `deviceMemory: 8`. It is covered by unit tests; see `P2_ADMISSION_CONTROL.md`.

## 9. Tests

Local, on the final tree:

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | PASS |
| `npx eslint .` | 0 errors, 123 warnings (the same 123 as on `63d461bb`; none in P2 files) |
| `npx vitest run src/lib/client-parser` | 15 files, 273 tests, all pass |
| `npx vitest run` (full) | 4601 passed, 2 skipped, 1 failed. The failure is `uploadLifecycleConcurrency.integration`: it needs `initdb` for user `lovable`, which this host lacks. It fails here and runs in CI (Main required gates). |
| `npx vite build` + `node scripts/verify-browser-parser-build.mjs` | `H3E91_BROWSER_PARSER_SEALED:783`. No client-parser code in `.output/public/assets`. |
| WASM build (`build_demoparser2_wasm_0422.py`), twice locally | Byte-identical: wasm `871bf062…`, js `c1fd4551…`. CI provenance re-verifies it (§12). |

New or changed tests:
- `clientParser.compactColumns.test.ts` (new):
  - compact summary byte-identical to the per-cell one over 140,000 rows: NaN, ±Infinity, −0, subnormal, quotes, newline, emoji, absent cells;
  - Map-like duplicate names;
  - pass-through of other column types;
  - 8 fail-closed cases.
- `clientParser.admission.test.ts` (new): 10 tests.
- `clientParser.service.test.ts`: the P2 concurrency test (two services).
- `clientParser.stepRunner.test.ts`: phase diagnostics sanitized and passed through.
- `clientParser.wasmGlue.test.ts`:
  - BYOB single-buffer read into the real WASM;
  - fallback to `Blob.slice`;
  - short stream gives `CLIENT_DEMO_INVALID`.
- `largeDemArchitecture.test.ts`: the compact transport is limited to the grenade call; a BYOB reader is present.

## 10. Limitations and remaining risks

- **Peak still about 1.2 GiB on a 416 MB demo**, laboratory build only. The product limit stays 128 MiB: at that limit the model gives about 695 MiB, 799 MiB with the margin.
- **Remaining floor:** demo bytes (405 MiB on nuke) plus the parser's grenade table (449 MiB). Lowering it further needs parser-core work: string interning in `collect_projectiles`, or a row sink. Both are proposed, not done.
- **C1 is a parser-core patch in our WASM build only.** Python production, which installs demoparser2 from pip, is untouched. Upstream does not have C1. The build records it (`artifact-manifest.json` `patches.p2Core`), and CI rebuilds it.
- **Measurements:** one host (2 vCPU Linux), one browser (Chrome 158 headless), RSS sampled at 100 ms. Other browsers and operating systems are not measured. `navigator.deviceMemory` is coarse.
- **Single run per checkpoint.** Cancellation and two-tab admission were checked with one run each in the real browser. The full code-path coverage comes from the unit tests.
- **F17 (`server_cvar` duplication in Python) is unchanged and still documented. WASM/Python event parity is not total.**
- **Central checkpoint.** `docs/CS2_PRO_CONTINUITY_CHECKPOINT.md` was not edited on this branch: `main` changed the same lines after `63d461bb`, and this PR is a draft stacked on #604. The P2 state is in `P2_CHECKPOINT.md`.

## 11. Gate matrix

| Gate | State | Evidence | Pending |
| --- | --- | --- | --- |
| **G8-A Real memory reduction** | **PASS** | Interleaved, same instrument, host, demos and flow; 5 + 5 valid runs. Median −22.7 / −33.1 / −37.3 %. Heaviest operation (grenade step, nuke) −38.6 %. The worst case improved on every demo. No data loss, no semantic change (§8.1). | Further reduction needs parser-core work (§10) |
| **G8-B Lifecycle** | **PASS** | Every termination path unit-tested. Real-browser cancellation in 4 stages, 0 Workers left, memory back near idle. Late or duplicate messages ignored (tests). 6/6 Workers, max 1, in every run. | — |
| **G8-C Operational protection** | **PASS** | One heavy parse per origin (page plus Web Locks), proven in the browser for two services and two tabs. 128 MiB unchanged. Refusal with a reason (`CLIENT_DEMO_RESOURCE_RISK`, labelled estimate). Plain-language messages. No backend change. | Estimate fitted on one browser and OS (§10) |
| **G8 overall** | **PASS** | All three sub-gates. | — |
| Semantic parity (with P1.1) | PASS | Equal semantic digests on 3 demos × 2 runs. Equal grenade digest in all runs. F12 980/984/985 equal to Python. | — |
| F12 | PASS (preserved; laboratory equivalence) | `f12_equivalence.mjs` on artifact `871bf062…`. Validator unchanged, with its tests. | Equivalence on real demos stays a laboratory check (demos are not in CI) |
| F17 | Known divergence, unchanged | Not touched. Documented in the P1.1 report. | WASM/Python event parity is not total |
| Determinism | PASS | One semantic and one grenade digest per variant across runs | — |
| Compatibility | PASS | Same envelope, contract, validator, call list and evidence. H.2 unchanged. The extension is not touched. | — |
| Security and scope | PASS | Laboratory-only limit raise (build-time transform). POC dev-only (refuses PROD). Sealed production bundle. No telemetry, no demo upload. | — |
| Quality (CI) | see §12 | — | — |

## 12. Commits, PR, workflows

**PR:** [#612](https://github.com/GameProAcademy/cs2-pro-hub/pull/612), draft, base `main`, head branch `feat/p2-browser-parser-memory-optimization`. Not merged. #604 unchanged at `63d461bb`.

**P2 commits** (after the P1.1 base `63d461bb`):

| Commit | Content |
| --- | --- |
| `8aae78af` | Laboratory benchmark harness, per-phase step diagnostics, baseline report |
| `10c878d7` | Compact grenade transport (B1) and list_props memoization (C1); WASM `871bf062…` |
| `f039f4ac` | Reusable BYOB read buffer (B2) |
| `2f4c3341` | Admission control |
| `9fe14d71` | Benchmark results, this report, checkpoint |
| this commit | CI results recorded (documentation only) |

**Workflows on `9fe14d71`** (code head):

| Workflow | Run | Result |
| --- | --- | --- |
| P1.1 Browser WASM 0.42.2 Provenance | [48824663101](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48824663101) | success. Verifier `PASS`, `problems: []`. Both CI rebuilds equal the committed wasm `871bf062…` and js `c1fd4551…`; `p2Wrapper` and `p2Core` recorded. |
| Quality Gates | [48824663034](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48824663034) | success on attempt 1. All 5 jobs pass: Web tests / lint / build, CS2 parser tests, Contract-sensitive parser tests, F553 R11.2 EXECUTION, Main required gates. |
| Queue Semantics Probe | [48824663109](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48824663109) | success |

CI for the documentation commit that records these runs is in the PR body: a commit cannot contain its own run ids.

## 13. Base of this PR (dependency on #604)

- P1.1 (#604, draft) is **not** in `main`.
- P2 depends on it: the step Workers, the F12 wrapper, the pinned build script and its provenance workflow.
- The branch was therefore created from the P1.1 checkpoint `63d461bb`, not from `main`. Nothing from #604 was re-applied or squashed.
- The draft PR targets `main`, so its diff shows the 8 P1.1 commits first and then the P2 commits. GitHub runs CI on the PR merge ref, which includes current `main` (`cacb7c54`; no overlap with the client-parser files).
- **Proposed order:** decide #604 first. Once #604 is in `main`, this PR shows only the P2 commits.
- #604 was not modified.

## 14. Scope confirmation

**Not changed:**
- product: production, Lovable (no message or prompt), Railway, production database, migrations;
- parsers and contracts: the Python parser, the Metrics Engine, RAW/HOT/CANONICAL, CS2 PRO Score, Player DNA, Arsenal, Duels, the AI Coach;
- other code: the extension, player identity (server-side, unchanged), the H.2 gate, `CLIENT_DEMO_MAX_BYTES`.

**Data and process:**
- No demo was downloaded; only the three local demos were used, and they never left the machine.
- No merge, no deploy.
- Chrome's own attempts to reach `accounts.google.com` during laboratory runs were blocked by the sandbox proxy. The laboratory pages make no external requests.
