# P1.1 — Browser parser: WASM v0.42.2, provenance, determinism and outcomes

**Status: PARTIAL.** Gates G1–G7 and G9–G14 are met. G8 (memory and Worker lifecycle) is only partly met:

- cancellation, cleanup and Worker termination are proven;
- direct reading into WASM memory is integrated;
- the measured peak of the browser tab was **not** reduced compared with P1. The P1 laboratory used one separate Worker per call; this version uses a fresh instance inside a single Worker, and garbage collection does not reclaim the previous instance in time (§10).

Complementary hardening (end of this document): F12 is now PASS; F17 is classified, and WASM/Python event parity is not total; G8 stays PARTIAL with one Worker per call, because the peak was still not reduced.

| Item                           | Value                                                                |
| ------------------------------ | -------------------------------------------------------------------- |
| Scope                          | P1.1 only. No P2 work                                                |
| Branch                         | `feat/p1-1-wasm-0422-hardening`                                      |
| PR                             | #604 (draft, not merged)                                             |
| Date                           | 2026-12-11                                                           |
| Changes outside the repository | None. Lovable, Railway, the database and production were not touched |

## 1. Baseline

The audit was read-only before any change.

**Repository state:**

- `main` = `c6413d5d17cc81705a2e83872c9dabc48e82f99d` (#600).
- No commit touched `src/lib/client-parser`, `public/client-parser`, `scripts/a91` or the A9.1 workflows after the P1 audit.
- The last change to the client-parser area was `3f76cca2` (server-function middleware, security phase 6).
- Open PRs (#601, #403, #349, #161, #156, #155, #148, #141, #91, #46) do not touch the browser parser.

**POC containment:**

- The POC only runs in dev: `ClientParserService.parse` refuses `import.meta.env.PROD`.
- `scripts/verify-browser-parser-build.mjs` keeps the Worker out of the production bundle.

**Consumers of the Worker contract:**

- `ClientParserPoc.tsx` and `ClientParserAuditReport.tsx`;
- `clientParser.functions.ts` → `clientParser.validator.server.ts`;
- `scripts/a91/*` (the a91 scripts read only the 0.42.0 manifest);
- `h3e91ExecutionDiscovery.test.ts` and `h3e91BrowserBuildIsolation.test.ts`.

## 2. Problems found

| ID                 | Problem                                                                                                                                                                                     | Evidence                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| P1-F1              | The `0.42.0` artifact is the stale upstream prebuilt. It fails with `EntityNotFound` on current demos                                                                                       | P1 report §4/§9                              |
| P1-F2              | The browser was not on 0.42.2, the version Railway runs. A v0.42.0 source build also fails on patch 14197                                                                                   | P1 B1                                        |
| P1-F3              | `COMPLETE` was emitted with 93% of calls failing and an empty header                                                                                                                        | P1 A1                                        |
| P1-F11             | `listGameEvents` and `listUpdatedFields` come back in a different order on every instance                                                                                                   | P1 §18 E5                                    |
| **P1.1-F12** (new) | The upstream WASM `listUpdatedFields` returns the game-event counter keys (the same items as `listGameEvents`), not the property names Python `list_updated_fields` returns (980–985 names) | `src/wasm/src/lib.rs:206` at `dd71c09b`; §13 |
| **P1.1-F13** (new) | `listGameEvents` does not list events that demoparser2 synthesizes (`round_end`). The POC marked `round_end` as `NOT_PRESENT` and never parsed it                                           | Node probe on cache112                       |
| **P1.1-F14** (new) | The validator rejected every real result                                                                                                                                                    | §2.1                                         |
| **P1.1-F15** (new) | Per-run telemetry was part of the result digest, so no two runs could ever share a digest                                                                                                   | Vite-lab runs                                |
| **P1.1-F16** (new) | `stableClientJson` sorted keys with `localeCompare`, so digests could depend on the browser locale                                                                                          | `clientParser.hash.ts`                       |
| **P1.1-F17** (new) | Python reports far more `server_cvar` rows than WASM (1,865 against 212 on cache112)                                                                                                        | §13                                          |

**§2.1 — P1.1-F14 in detail.** The validator rejected every real result for two reasons:

- `playerInventory.count !== players.length` with `count: null`, the only possible state without `parsePlayerInfo`;
- envelopes larger than its own 20,000-node budget, because 1,000 samples × wide rows produce about 41,600 nodes.

**§2.2 — P1.1-F15 in detail.** The digest included:

- `apiCalls[].durationMs`;
- `authorization.authorizationRef`, which contains a random UUID;
- `authorization.receivedAt`.

## 3. Files changed

**New:**

- `public/client-parser/demoparser2/0.42.2/`: `demoparser2.js`, `demoparser2_bg.wasm`, `LICENSE`, `artifact-manifest.json`.
- `scripts/client-parser/build_demoparser2_wasm_0422.py`, `scripts/client-parser/verify_demoparser2_wasm_0422.py`.
- `.github/workflows/p11-wasm-0422-provenance.yml`.
- `src/lib/client-parser/clientParser.execution.ts` (outcomes and orchestration).
- `src/lib/client-parser/clientParser.normalize.ts` (list ordering, Map → object).
- `src/lib/client-parser/clientParser.wasmGlue.ts` (isolated glue, direct read).
- Tests: `__tests__/clientParser.execution.test.ts`, `__tests__/clientParser.wasmGlue.test.ts`.

**Changed:**

- In `src/lib/client-parser/`:
  - `clientParser.worker.ts` (a thin host around the execution module);
  - `.service.ts` (`PARTIAL` rejects; cleanup cannot throw);
  - `.protocol.ts` (`PARTIAL` event, error stage, `COMPLETE` requires a complete envelope);
  - `.types.ts` (schema 3, manifest 3, contract 5, version 0.42.2, outcome types);
  - `.runtime.ts` (0.42.2 URLs, hashes and provenance; required exports);
  - `.validator.server.ts` (rejects `PARTIAL`; normalized lists; 0.42.2 identity; F14 fix);
  - `.manifest.ts` (`processingStatus`);
  - `.errors.ts` (`stage`, `ClientParserPartialError`);
  - `.hash.ts` (code-unit key order; durations and session metadata excluded from the digest);
  - `.audit.ts` (`CLIENT_RUNTIME_TICK_PROPERTIES`).
- `src/components/pipeline/ClientParserPoc.tsx`: `PARTIAL` is shown as an error that lists the failed requirements.
- `eslint.config.js`: the generated 0.42.2 glue is ignored, like the 0.42.0 one.
- Tests updated to the new contract:
  - `clientParser.test.ts`, `clientParser.input.test.ts`, `clientParser.service.test.ts`, `largeDemArchitecture.test.ts`;
  - `scripts/__tests__/a91-harness.test.ts`;
  - `src/lib/pipeline/__tests__/h3e91ExecutionDiscovery.test.ts`. Two patterns were added so the dynamic WASM call stays a classified execution site; none was removed.

**Unchanged:**

- `public/client-parser/demoparser2/0.42.0/`: the A9.1 laboratory tooling reads its manifest, and the browser no longer loads it;
- the Python parser, `services/`, Railway, migrations, Metrics Engine, Score, DNA, Arsenal, Coach and extensions;
- `CLIENT_DEMO_MAX_BYTES` (128 MiB) and the H.2 gate.

## 4. WASM provenance

| Field                 | Value                                                                                                                                                                                                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upstream              | `https://github.com/LaihoE/demoparser`, tag `v0.42.2`, commit `dd71c09b32fb7ada7597bd83390a2ec3d3cd3812` (both checked before building)                                                                          |
| Patches               | `scripts/a91/wasm_patches.apply_all`, the A9.1 recipe                                                                                                                                                            |
| Toolchain             | rustc **1.91.1**, wasm32 target, wasm-pack **0.13.1**, wasm-bindgen-cli **0.2.100** (all checked; a mismatch fails closed)                                                                                       |
| Dependencies          | `cargo --locked` against `src/wasm/Cargo.lock`                                                                                                                                                                   |
| Build directory       | fixed at `/tmp/cs2pro-demoparser-0422`                                                                                                                                                                           |
| `demoparser2.js`      | 23,568 bytes, `08d78db4e8fa9b2557d248b5cf9910c2a3b4ddace50dff14e121e01a351b968a`                                                                                                                                 |
| `demoparser2_bg.wasm` | 3,278,355 bytes, `1a98a22b315cafc3628f5c693d804fe868b853da21b397ed7a297553e51af9f6`                                                                                                                              |
| Exports               | `parseHeader`, `listGameEvents`, `listUpdatedFields`, `parseEvent`, `parseEvents`, `parseGrenades`, `parseGrenadesColumns`, `parseTicks`, `a91MemoryProbe`, `a91SyntheticGrenadeTable`. **No `parsePlayerInfo`** |

**What the patches do:**

- use the generated protobuf sources committed upstream, byte for byte;
- turn the build scripts that would clone `GameTracking-CS2` HEAD and call `protoc` into no-ops (`gametrackingNetworkRequired: false`, `protocRequired: false`);
- add the `parseGrenadesColumns` export;
- make WASM profiling lazy.

**Why the build directory is fixed:** Cargo's metadata hash for path dependencies includes their location. Building in `/tmp/p11/otherdir/src` produced different bytes (`354909…` / `2b262c…`).

## 5. Reproducibility and how CI verifies the artifact

| Build                                      | Environment                                | JS          | WASM                                           |
| ------------------------------------------ | ------------------------------------------ | ----------- | ---------------------------------------------- |
| CI run 48723932069, build 1                | GitHub Actions ubuntu-24.04, rustup 1.91.1 | `08d78db4…` | `1a98a22b…`                                    |
| CI run 48723932069, build 2                | same job                                   | `08d78db4…` | `1a98a22b…`                                    |
| Local                                      | conda-forge rustc 1.91.1, same directory   | `08d78db4…` | `1a98a22b…`                                    |
| Local, repeated                            | idem                                       | `08d78db4…` | `1a98a22b…`                                    |
| CI run **48731250337** (commit `6ac0d1ea`) | 2 builds plus the committed files          | identical   | identical → `"status": "PASS", "problems": []` |

- **Proven:** bit-for-bit reproducibility across CI runs and between CI and the local machine, with the pinned toolchain and the fixed directory.
- **Not claimed:** reproducibility under any other build path.

**How CI verifies it.** `.github/workflows/p11-wasm-0422-provenance.yml` runs on every PR that touches the artifact, the build scripts, `wasm_patches.py` or `clientParser.runtime.ts`. It:

1. rebuilds the artifact twice;
2. requires the two builds to be byte-identical to each other;
3. requires them to be byte-identical to the committed files;
4. requires them to match the hashes and sizes declared in `artifact-manifest.json`, together with the upstream identity and toolchain.

The first run (48723932069) failed **by design**: the artifact was not committed yet.

The manifest declares `CI_REBUILT_AND_VERIFIED` and spells out what that status means. It makes no claim about parity.

## 6. Build process

```
python scripts/client-parser/build_demoparser2_wasm_0422.py --work-dir /tmp/cs2pro-demoparser-0422 --out-dir <out>
  git clone LaihoE/demoparser; checkout dd71c09b; verify tag v0.42.2 -> dd71c09b
  wasm_patches.apply_all  (hermetic)
  .cargo/config.toml: stack-size=8 MiB, --remap-path-prefix <src>=/demoparser, <cargo>=/cargo
  wasm-pack build src/wasm --target no-modules --release --mode no-install -- --locked
  check the required exports; write build-report.json
python scripts/client-parser/verify_demoparser2_wasm_0422.py --build b1 --build b2 --committed public/client-parser/demoparser2/0.42.2
```

## 7. State machine

| State                                                                                                                  | Where                 | Meaning                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `INIT` → `LOADING_WASM` → `READY`                                                                                      | Worker `initialize`   | Binding and WASM are checked by SHA-256, the isolated glue is built, the module is compiled once, and the exports are checked on a probe instance                                                                                                         |
| `HASHING`                                                                                                              | service, hash Worker  | SHA-256 over 8 MiB slices                                                                                                                                                                                                                                 |
| `PARSING_HEADER` → `DISCOVERING_EVENTS` → `PARSING_EVENTS` → `PARSING_TICKS` → `BUILDING_RESULT` → `BUILDING_MANIFEST` | `executeClientParse`  | One fresh WASM instance per call                                                                                                                                                                                                                          |
| **`COMPLETE`**                                                                                                         | `COMPLETE` event      | `processingStatus: "COMPLETE"` and `failures: []`. The protocol rejects a `COMPLETE` event carrying anything else                                                                                                                                         |
| **`PARTIAL`**                                                                                                          | new `PARTIAL` event   | The header exists, but some required result is missing. The service **rejects** with `ClientParserPartialError` (code `CLIENT_PARSE_PARTIAL`, with the envelope attached); it never resolves. The validator rejects it first, with `CLIENT_PARSE_PARTIAL` |
| **`FAILED`**                                                                                                           | `ERROR {code, stage}` | Header call failed, header empty or invalid, WASM trap or memory failure, initialization failure, result too large                                                                                                                                        |
| **`CANCELLED`**                                                                                                        | `CANCELLED`           | `assertActive` runs between calls and inside the 8 MiB preload; a running WASM call stops through `Worker.terminate()`                                                                                                                                    |

## 8. Rules for `COMPLETE`, `PARTIAL`, `FAILED` and `CANCELLED`

**Required results** (`CLIENT_REQUIRED_RESULTS`), derived from the validator's required calls and the consumers:

| Requirement               | What must be true                                                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `HEADER`                  | `parseHeader` succeeds, the result is a non-empty object, and `map_name` is a non-empty string. The adapter (`services/cs2-demo-parser/adapter.py`) and the POC both need `map_name`                                     |
| `EVENT_INVENTORY`         | `listGameEvents` returns a list of strings                                                                                                                                                                               |
| `UPDATED_FIELD_INVENTORY` | `listUpdatedFields` returns a list of strings (see F12)                                                                                                                                                                  |
| `EVENTS`                  | `parseEvents` returns rows                                                                                                                                                                                               |
| `ROUND_EVENTS`            | Rows exist for `round_end` and `player_death`, the minimum for round and kill metrics                                                                                                                                    |
| `GRENADES`                | `parseGrenadesColumns` returns equal-length columns that include `grenade_entity_id`, `grenade_type`, `name`, `steamid`, `tick`, `x`, `y` and `z`. The POC used to check for `entity_id`, which the parser does not emit |
| `TICK_PROBE`              | `parseTicks` returns at least one row                                                                                                                                                                                    |

**Outcome rules:**

- `HEADER` missing → `FAILED`.
- Any other requirement missing → `PARTIAL`, never `COMPLETE`.
- A failed call is never replaced with `[]`, `{}` or 0: events become `PRESENT_BUT_FAILED` with `count: null`, grenades `PARSE_FAILED` with `count: null`, and `roundSummary` `UNAVAILABLE`.
- `failures[]` records `stage`, `api`, `requirement`, `code` and `parserErrorKind`.
  - `parserErrorKind` keeps only the identifier-shaped first token of the parser message, such as `EntityNotFound`.
  - Free text, paths and URLs are discarded.
- **Cleanup:** `finish()` runs every step in its own `try`, so a `terminate()` that throws still settles the promise and releases ownership. A test covers this.

## 9. List and digest normalization

- **List order:** `listGameEvents` and `listUpdatedFields` are sorted by **UTF-16 code unit** (`a < b`, never `localeCompare`) with a stable sort. Every item is kept, duplicates included. Only then are they digested, inventoried or put in the manifest.
  - `discoveredEventsRaw` and `discoveredEventNamesInOrder` hold the normalized order. `orderNormalization: "UTF16_CODE_UNIT_ASC"` says so, and the validator requires sorted lists.
- **Maps:** serde-wasm-bindgen `Map` values become objects with keys in code-unit order.
- **Stable JSON:** key order in `stableClientJson` now uses code units instead of `localeCompare`.
- **Digest:** `computeClientResultDigest` ignores `apiCalls[].durationMs`, `authorization.authorizationRef` and `authorization.receivedAt`, in addition to `performance`, the file name and `lastModified`.
- **Contract versions bumped:** schema 2→3, manifest 2→3, contract 4→5. There is a new `upstreamSemantics: "WASM_RETURNS_GAME_EVENT_NAMES"` on `updatedFieldInventory` (F12).
- **`parseEvents` projection.** One pass with the union of every request, then each row is projected back to its own event's request. Removing the union fields that event did not request (in the forms `x`, `user_x`, `attacker_x`, `assister_x`, `victim_x`) gives exactly what `parseEvent` returns for that event, as a strict Node comparison of keys, values and order shows:

| Demo      | Events compared | Identical |
| --------- | --------------- | --------- |
| cache112  | 63              | 63        |
| nuke416   | 63              | 63        |
| mirage266 | 67              | 67        |

- **Event samples.** Round boundaries come first, then one row per event in round-robin. Sampling stops at the validator's budget, measured with the validator's own accounting.
  - Before this change, the first 1,000 samples never reached `round_start`, so `roundEvidence` was always empty.
  - Counts always come from the full table, never from the samples.

**Determinism in the real browser** (Vite build, Chrome 158): two runs per demo gave the same `resultDigest`.

| Demo     | Result digest       | Grenade table digest |
| -------- | ------------------- | -------------------- |
| cache112 | `4b8163eea4fc40c7…` | `eb182fbc…`          |
| nuke416  | `e25904d08482d1fa…` | `c3a98f8c…`          |

## 10. Memory strategy

**What runs in the Worker:**

- each API call gets a **fresh WASM instance** (glue re-evaluated, module compiled once);
- the demo is **written into WASM memory in 8 MiB blocks** through `Blob.slice` (`preloadBlobIntoWasm`);
- the instance is dropped after the call;
- calls are `parseEvents` once (not 38+ `parseEvent`) and `parseGrenadesColumns` (not row-major);
- only the bounded envelope (≈360–370 KB) reaches the main thread, with no long tasks in any run.

**This is not streaming:** the parser still receives the whole demo as one contiguous buffer.

**Why the direct read is safe enough to ship:** it relies on two text markers in the hash-pinned glue. The edit fails closed if the glue changes, and a test against the committed binding and real WASM checks the bytes, instance independence and cancellation.

**Measured with the committed code** (Vite build, Chrome 158 headless, 2 vCPU, 7.8 GiB). "Prod limit" means unmodified code; "lab only" means a build where only `CLIENT_DEMO_MAX_BYTES` was raised:

| Run                        | Bytes       | Outcome                              | Validator | Renderer peak | Chrome peak | Peak WASM memory | Total time | Worst frame |
| -------------------------- | ----------- | ------------------------------------ | --------- | ------------- | ----------- | ---------------- | ---------- | ----------- |
| cache112 #1, prod limit    | 112,183,291 | COMPLETE                             | accepted  | 725 MiB       | 1,504 MiB   | 262,930,432      | 13.7 s     | 16.8 ms     |
| cache112 #2, prod limit    | idem        | COMPLETE                             | accepted  | 745 MiB       | 1,518 MiB   | 262,930,432      | 13.6 s     | 16.8 ms     |
| cache112, cancelled at 6 s | idem        | CANCELLED                            | —         | 655 MiB       | 1,459 MiB   | —                | 6.0 s      | 16.8 ms     |
| mirage266, prod limit      | 266,523,128 | `CLIENT_DEMO_TOO_LARGE` (limit kept) | —         | 132 MiB       | 941 MiB     | —                | 0 s        | —           |
| mirage266, lab only        | idem        | COMPLETE                             | accepted  | 1,443 MiB     | 2,246 MiB   | 610,271,232      | 32.5 s     | 16.8 ms     |
| nuke416 #1, lab only       | 415,821,339 | COMPLETE                             | accepted  | 2,084 MiB     | 2,863 MiB   | 988,872,704      | 49.0 s     | 16.8 ms     |
| nuke416 #2, lab only       | idem        | COMPLETE                             | accepted  | 1,920 MiB     | 2,729 MiB   | 988,872,704      | 48.4 s     | 16.8 ms     |
| nuke416, cancelled at 20 s | idem        | CANCELLED                            | —         | 1,138 MiB     | 1,945 MiB   | —                | 20.0 s     | 16.8 ms     |

**About the memory:**

- After 5 s the total returns to 1,050–1,441 MiB, against a baseline of 901–939 MiB. The Workers are terminated; the remainder is the page itself and garbage not yet collected.
- **Limitation (G8):** on the 396.6 MiB demo the tab peaked at 1.88–2.04 GiB.
  - P1 measured 1.81 GiB with one Worker per call and a full `arrayBuffer` copy.
  - P1 measured 1.37 GiB for the grenade call alone with one Worker per call and the direct read.
  - Inside one Worker, the previous instance's memory is not reclaimed before the next call, because GC timing is not under our control. So the direct read is integrated, but its saving does not show up as a lower peak.
  - Moving the grenade call to right after the header made no difference (1.82–1.94 GiB, runs `L_nuke416_order2`).
  - Getting the P1 laboratory figure requires **one Worker per heavy call** (Worker termination frees the memory deterministically). That is not done in this PR.

**About the time:**

- nuke416 now takes about 48 s, against 28.5 s in P1.
- The extra time comes from the streaming SHA-256 of the full grenade table (about 10 s of `BUILDING_RESULT`), which makes the digest deterministic, plus 6 preloads of the file.
- The main thread is not affected.

**Unchanged:** the 128 MiB limit, the H.2 gate and the admission policy. No hardware calibration was done (that belongs to P2).

## 11. Identity

- **Server path (audited, unchanged):**
  - `services/cs2-demo-parser/parser.py:1226` calls `demo.parse_player_info()`;
  - `adapter.normalize_players` maps `steamid`→`steam_id`, `name`/`player_name`/`user_name`→`name` and `team_number`→`team`;
  - it drops invalid SteamIDs and deduplicates by SteamID.
  - The identity graph and recovery are in `src/lib/identity`, `src/lib/pipeline/identityRecovery.ts` and `pipeline-identity.functions.ts`.
- **What depends on `parse_player_info`:** SteamID, name, team and slot for each player, that is, match identity.
- **Browser:** the WASM wrapper has no `parsePlayerInfo`. `playerInventory` is always `{status: "UNAVAILABLE", identityAuthority: "SERVER", count: null, players: []}`, and the validator requires that.
  - No identifier is inferred.
  - Names are never used as identity keys.
  - SteamIDs that appear in event or grenade rows are raw fields only.
- **Computed in the browser (never authoritative):** header, event inventory, event tables, grenade table and tick probe.
- **Still from the server:** identity, RAW/HOT/CANONICAL and metrics. The Railway fallback is untouched.

## 12. Backend compatibility

- No backend file changed: no Python, migration, Railway or upload/TUS/PGMQ/job change.
- The only server-side code touched is `clientParser.validator.server.ts`, which validates POC envelopes. It is reached only through `verifyClientParserResult` from the dev POC.
- The production build passes, and `scripts/verify-browser-parser-build.mjs` reports `H3E91_BROWSER_PARSER_SEALED:783`: the Worker is not in production.

## 13. Comparison with Python 0.42.2 (same requests)

`scripts`: `/tmp/p11/py_compare.py`, laboratory only.

| Item                              | cache112                           | mirage266                   | nuke416                     |
| --------------------------------- | ---------------------------------- | --------------------------- | --------------------------- |
| Header                            | equal                              | equal                       | equal                       |
| `listGameEvents` (normalized)     | 45 = 45                            | 50 = 50                     | 41 = 41                     |
| `listUpdatedFields`               | Python 980, WASM 45 (= event list) | 984 / 50                    | 985 / 41                    |
| Event rows                        | WASM 9,566; Python 11,219          | 27,030 / 29,586             | 32,083 / 33,736             |
| Events with a different count     | `server_cvar` only (1,865 vs 212)  | `server_cvar` (2,646 vs 90) | `server_cvar` (1,715 vs 62) |
| Grenades                          | 651,012 =                          | 1,862,456 =                 | 3,088,998 =                 |
| Tick rows (same ticks and fields) | 22 =                               | 30 =                        | 30 =                        |
| Browser status                    | COMPLETE, accepted                 | COMPLETE, accepted          | COMPLETE, accepted          |

- The `listUpdatedFields` difference is P1.1-F12.
- The `server_cvar` difference is P1.1-F17. `server_cvar` is not a catalogue event and no metric reads it, but it stays a documented divergence for P3.
- **Field-by-field value parity was not run;** that is P3. Equal counts do not mean equal values.

## 14. Tests run

| Test                                       | Command                                                                                                                                 | Result                                                                                                                                                               |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client-parser, harness and discovery tests | `npx vitest run src/lib/client-parser scripts/__tests__/a91-harness.test.ts src/lib/pipeline/__tests__/h3e91ExecutionDiscovery.test.ts` | 252/252 PASS                                                                                                                                                         |
| Full suite (local)                         | `npx vitest run`                                                                                                                        | 4,560 PASS, 1 FAIL, 2 skipped. The failure is `pipeline-concurrency-harness.py`: `initdb` as the `lovable` user is not available locally (exit 127). It passes in CI |
| Typecheck                                  | `npx tsc --noEmit -p .`                                                                                                                 | PASS                                                                                                                                                                 |
| Lint                                       | `npx eslint .`                                                                                                                          | 0 errors, 123 warnings (no new warnings in the changed files)                                                                                                        |
| Production build                           | `npx vite build`                                                                                                                        | PASS                                                                                                                                                                 |
| Production bundle has no Worker            | `node scripts/verify-browser-parser-build.mjs`                                                                                          | `SEALED:783`                                                                                                                                                         |
| Real Vite build of the Worker              | separate Vite config (`/tmp/p11/vitelab`), `vite build --mode development`                                                              | Worker emitted as **classic IIFE** (`clientParser.worker-*.js`); `importScripts` works                                                                               |
| WASM provenance (CI)                       | `p11-wasm-0422-provenance.yml`                                                                                                          | run 48731250337 **PASS**                                                                                                                                             |
| `parseEvents` vs `parseEvent`              | `/tmp/p11/node_proj.mjs`                                                                                                                | 63/63, 63/63, 67/67 identical                                                                                                                                        |
| Browser, real demos                        | §10                                                                                                                                     | 8 runs                                                                                                                                                               |
| Python comparison                          | §13                                                                                                                                     | 3 demos                                                                                                                                                              |

**New tests:**

- Execution, 31 tests: `EntityNotFound`, header error, empty or invalid header, `parseEvents` failure, grenade failure, missing results (6 cases), multiple failures, cancellation, fatal trap and memory error, initialization error, synthesized `round_end`, projection, bounded samples with server acceptance, determinism (3 tests), durations kept out of the digest.
- Glue, 8 tests on the real WASM.
- Service, 5 tests: `PARTIAL` never resolves; `COMPLETE` carrying a partial envelope is refused; error stage is kept; `terminate()` throwing; cancellation.

## 15. Tests not run

- Real player computers, Firefox, Safari and mobile. These belong to P2; they were not started.
- The authorized 473,748,061-byte demo with the P1.1 code. It is no longer in this environment (deleted after P1), and the mission said not to fetch it again. **NOT_RUN.**
- Compressed formats in the browser path (the POC accepts only `.dem`).
- Field-by-field parity (P3).
- Bit-for-bit reproducibility outside the fixed build directory (not claimed).

## 16. Evidence

**CI:**

- 48731250337: provenance PASS;
- 48723932069: bootstrap, expected failure;
- Quality Gates on `6ac0d1ea`: see §17.

**Laboratory:**

- results JSON in `/tmp/p11/results` (`F_*`, `L_*`, `pycmp_*`);
- `proj_large.log`;
- build logs `/tmp/p11/build_local*.log`.

These are outside the repository and contain no demo bytes.

## 17. CI results

| Workflow                            | Commit     | Result                                                                                                                                       |
| ----------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| P1.1 Browser WASM 0.42.2 Provenance | `a14c3eab` | failure (bootstrap: no artifact committed yet)                                                                                               |
| P1.1 Browser WASM 0.42.2 Provenance | `6ac0d1ea` | **success**                                                                                                                                  |
| Quality Gates                       | `a14c3eab` | success                                                                                                                                      |
| Quality Gates                       | `6ac0d1ea` | web tests, lint and build success; contract-sensitive and parser tests success; F553 R11.2 running when this report was written (see the PR) |

## 18. Remaining risks

- **Memory:** about 2 GiB of tab peak on a 400 MB demo with this Worker model. Per-call Workers (P2 work) and the admission gate (P2) are required before any product use.
- **New CS2 patches:** every CS2 patch can break the WASM before the server. The artifact must follow upstream releases through this same pipeline.
- **wasm-bindgen glue:** the direct read depends on two glue markers, pinned by hash. Any change to the glue fails closed.
- **Upstream divergences F12 and F17:** listed for P3.
- **Trust:** browser results stay untrusted. The SHA-256 identifies the demo bytes, not the correctness of the run.

## 19. PR

- PR #604, `feat/p1-1-wasm-0422-hardening` → `main`.
- Draft, **no merge**, no deploy.

## 20. Acceptance checklist

| Gate                                            | Status                                                                                 | Evidence                                                                                 |
| ----------------------------------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| G1 WASM v0.42.2 correct, provenance verifiable  | PASS                                                                                   | §4, §5                                                                                   |
| G2 Build and toolchain pinned                   | PASS                                                                                   | §4, §6                                                                                   |
| G3 CI validates origin and integrity            | PASS                                                                                   | run 48731250337                                                                          |
| G4 False `COMPLETE` fixed                       | PASS                                                                                   | §7, §8, tests                                                                            |
| G5 Failure and state tests                      | PASS                                                                                   | §14                                                                                      |
| G6 Normalized, deterministic lists              | PASS                                                                                   | §9                                                                                       |
| G7 Deterministic digests after normalization    | PASS                                                                                   | §9: equal digests in the real browser                                                    |
| G8 Memory and Worker lifecycle                  | **PARTIAL**                                                                            | Lifecycle, cancellation and cleanup PASS; direct read integrated; peak not reduced (§10) |
| G9 Identity preserved through the server        | PASS                                                                                   | §11                                                                                      |
| G10 Compatibility with the current pipeline     | PASS                                                                                   | §12                                                                                      |
| G11 Tests, lint, typecheck, build               | PASS locally (except one environment-dependent test that passes in CI); CI in progress | §14, §17                                                                                 |
| G12 Isolated PR, not merged                     | PASS                                                                                   | #604                                                                                     |
| G13 Complete P1.1 report                        | PASS                                                                                   | this document                                                                            |
| G14 No change to Lovable, Railway or production | PASS                                                                                   | —                                                                                        |

## P1.1 COMPLEMENTARY HARDENING — G8 / F12 / F17

Complementary mission on PR #604 only. Commits `2f928cc2` (F12) and `eb1500c5` (G8). No merge, no deploy, no P2.

### A. Resumo executivo

**Final status: PARTIAL.**

| Item | Result                                                                                                                                                                                                                                                   |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F12  | **PASS.** WASM `listUpdatedFields` now returns property names, equal to Python 0.42.2 on 3 demos (980/980, 984/984, 985/985).                                                                                                                            |
| F17  | **Cause proven and formally classified.** It is an upstream parser bug (accumulated `server_cvar` fields) that Python expands into duplicate rows. The unique records are equal. **Event parity WASM/Python is not total**: raw row counts still differ. |
| G8   | **PARTIAL.** One disposable Worker per parser call is implemented and lifecycle-tested: no orphan Workers, cancellation works, cleanup is proven. The measured peak was **not** reduced.                                                                 |

**G8 detail.**

- Measured peak, same instrument and demo: 1915–2036 MiB renderer now, against 1920–2084 MiB before.
- The memory improvement required by the gate is therefore not proven.
- Total time roughly doubled. This is the cost of F12, which now parses entities.

### B. G8 — memory and Worker lifecycle

**Previous architecture** (`d4980133`):

- one parser Worker;
- a fresh WASM instance per call, inside that same Worker;
- the demo read directly into WASM memory in 8 MiB blocks (`preloadBlobIntoWasm`).

Earlier instances were released only by garbage collection.

**Final architecture** (`eb1500c5`):

- **Coordinator Worker.** `clientParser.worker.ts` does INIT, hash verification and validation. It holds no demo bytes in WASM: it has no `preloadBlobIntoWasm`, and `largeDemArchitecture.test.ts` asserts this.
- **Step Workers.** Each API call runs in its own classic step Worker (`clientParser.step.worker.ts`), created by `ClientStepRunner` (`clientParser.stepProtocol.ts`).
- **What a step Worker does:**
  - compiles or receives the verified Module (falls back to the verified bytes if the Module cannot be cloned);
  - reads the `File` directly into its own WASM memory;
  - runs exactly one call and refuses a second;
  - summarizes the grenade column table locally (`summarize: "COLUMN_TABLE"`, `clientParser.columns.ts`), so the full table is never cloned to the coordinator;
  - is terminated on every path.
- **Concurrency.** At most one step Worker is alive. `run()` rejects a second one with `CLIENT_WORKER_FAILED`.

**Transfer and copies:**

- the demo `File` is sent by structured clone. A `File` is a reference to a Blob, not a byte copy;
- the step Worker reads it in 8 MiB slices directly into WASM memory, with no `.arrayBuffer()` of the whole demo (asserted in `largeDemArchitecture.test.ts`);
- no `ArrayBuffer` of the demo is transferred. The only buffer sent is the verified WASM binary (3.28 MB), on the clone fallback.

**Lifecycle tests.** `src/lib/client-parser/__tests__/clientParser.stepRunner.test.ts`, 12 tests, all passing:

| Path                                          | Test                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Success; late and duplicated messages ignored | terminates the step Worker after success and ignores late or duplicated messages                       |
| Parser error                                  | terminates after a parser error and keeps only the identifier-shaped kind                              |
| TRAP / MEMORY / PROTOCOL                      | 3 tests mapping to `CLIENT_WASM_RUNTIME_TRAP`, `CLIENT_WASM_MEMORY_FAILURE` and `CLIENT_WORKER_FAILED` |
| Worker `error` / `messageerror`               | terminates on Worker error and on message error                                                        |
| Timeout                                       | terminates on timeout (`CLIENT_PARSE_TIMEOUT`)                                                         |
| Cancellation                                  | terminates a running step on abort; a late result is ignored                                           |
| No unlimited Workers                          | never runs two step Workers at once                                                                    |
| Module clone failure                          | falls back to the verified bytes once                                                                  |
| Worker creation failure                       | settles and counts a step whose Worker cannot be created                                               |
| Coordinator wiring                            | abort on CANCEL and in `finally`                                                                       |

Also changed:

- `clientParser.execution.test.ts`: the in-step column summary equals the previous coordinator-side summary;
- `scripts/verify-browser-parser-build.mjs`: now also forbids `clientParser.step.worker` and `gamepro-client-parser-step` in the production bundle.

**Measurements.** Laboratory build `/tmp/p12/vitelab`. `dist` keeps the 128 MiB limit; `dist-large` raises it in the laboratory only.

- Driver `/tmp/p12/vrun.mjs`: Playwright with Chrome for Testing 158.0.8127.107, headless.
- Host: Ubuntu 24.04.5, 2 vCPU, 7.8 GiB RAM, no swap; no custom JS heap flags.
- Instrument: `/proc` RSS of the Chrome processes, sampled every second. The renderer includes all dedicated Workers of the page. The total is all Chrome processes. All values are in MiB (2^20).
- "Workers" counts come from `result.performance.stepWorkers`. "Live after" is `page.workers().length` after settling.
- Raw results: `/tmp/p12/results/G_*.json`. The previous architecture's results are `/tmp/p11/results/F_*.json`, from the **same driver and instrument**.

| Run                                                                | Demo (bytes) | Build       | Result                | Wall   | listUpdatedFields | Renderer peak | Total peak | After settle | WASM memory (last step) | Workers created/terminated/max | Live after | OOM / crash |
| ------------------------------------------------------------------ | ------------ | ----------- | --------------------- | ------ | ----------------- | ------------- | ---------- | ------------ | ----------------------- | ------------------------------ | ---------- | ----------- |
| G cache run1                                                       | 112,183,291  | prod limit  | COMPLETE              | 29.8 s | 15.5 s            | 801           | 1580       | 1138         | 262,930,432             | 6/6/1                          | 0          | no          |
| G cache run2                                                       | 112,183,291  | prod limit  | COMPLETE              | 30.4 s | 15.7 s            | 770           | 1577       | 1164         | 262,930,432             | 6/6/1                          | 0          | no          |
| G cache cancel @1.2 s (HASHING, reading)                           | 112,183,291  | prod limit  | CANCELLED             | 1.2 s  | —                 | 216           | 1028       | 951          | —                       | —                              | 0          | no          |
| G cache cancel @10 s (listUpdatedFields step, parsing)             | 112,183,291  | prod limit  | CANCELLED             | 10.0 s | —                 | 337           | 1149       | 953          | —                       | —                              | 0          | no          |
| G mirage reject                                                    | 266,523,128  | prod limit  | CLIENT_DEMO_TOO_LARGE | 0 s    | —                 | 125           | 911        | 908          | —                       | —                              | 0          | no          |
| G mirage run1                                                      | 266,523,128  | lab         | COMPLETE              | 61.0 s | 30.0 s            | 1543          | 2345       | 1410         | 610,271,232             | 6/6/1                          | 0          | no          |
| G nuke run1                                                        | 415,821,339  | lab         | COMPLETE              | 92.6 s | 45.9 s            | 1915          | 2724       | 1356         | 988,872,704             | 6/6/1                          | 0          | no          |
| G nuke run2                                                        | 415,821,339  | lab         | COMPLETE              | 91.7 s | 44.9 s            | 2036          | 2837       | 1472         | 988,872,704             | 6/6/1                          | 0          | no          |
| G nuke cancel @85 s (grenade step: parse and column normalization) | 415,821,339  | lab         | CANCELLED             | 85.0 s | —                 | 993           | 1773       | 1060         | —                       | —                              | 0          | no          |
| G nuke, A/B without in-step summary, run1                          | 415,821,339  | lab variant | COMPLETE              | 97.8 s | 48.4 s            | 1792          | 2571       | 1648         | 988,872,704             | 6/6/1                          | 0          | no          |
| G nuke, A/B without in-step summary, run2                          | 415,821,339  | lab variant | COMPLETE              | 96.8 s | 47.3 s            | 1753          | 2553       | 1671         | 988,872,704             | 6/6/1                          | 0          | no          |

A cancelled run returns no result, so `stepWorkers` is absent. Cleanup is proven by "live after = 0" and by the RSS returning to baseline.

**Same instrument, previous architecture** (`/tmp/p11/results/F_*`, P1.1 head `d4980133`, without the F12 entity parse):

| Demo   | Wall        | listUpdatedFields | Renderer peak | Total peak | After settle |
| ------ | ----------- | ----------------- | ------------- | ---------- | ------------ |
| cache  | 13.6–13.7 s | 0.2–0.3 s         | 725–745       | 1504–1518  | 1105–1109    |
| mirage | 32.5 s      | 0.6 s             | 1443          | 2246       | 1290         |
| nuke   | 48.4–49.0 s | 0.9 s             | 1920–2084     | 2729–2863  | 1394–1441    |

**Reading the numbers (proven facts):**

- **Peak not reduced on nuke.** The renderer peak was 1915–2036 MiB with step Workers against 1920–2084 MiB before.
- **Slightly higher on smaller demos.** Cache and mirage are 4–10 % higher.
- **Where the peak occurs.** The RSS timeline of G nuke run1 puts the peak in the grenade step (`parseGrenadesColumns`, stage BUILDING_RESULT). The renderer grows from ~550 to ~1890 MiB while a single step Worker holds ~989 MB of WASM memory and builds the column table.
- **Why one Worker per call cannot lower it.** The peak is bound by the single largest call. No two parser instances coexist in either architecture at that moment. Splitting calls into separate Workers therefore does not lower the maximum.
- **The in-step summary did not lower the peak.** A/B variant: 1753–1792 MiB without it against 1915–2036 MiB with it, n=2 each. With n=2 and this spread, no direction is proven. The variant was built only in the laboratory; the code was restored, and the branch keeps the in-step summary.
- **Settled memory is also not proven lower.** After-settle RSS on nuke: 1356–1472 against 1394–1441.
- **Time almost doubled.** `listUpdatedFields` rose from 0.2–0.9 s to 15.5–48.4 s. That is the F12 change (entity parse, §C), not the Worker model. The memory comparison is confounded the same way: the step runs now include the entity-parse step.

**Not comparable (kept separate):**

- The P1 laboratory figures (1.81 GiB for "Worker per call + arrayBuffer", 1.37 GiB for the grenade step alone) came from a different driver and different instrumentation. They are not compared with the table above.
- `memory.usedBytes` is WASM linear memory (`memory.buffer.byteLength`), not process RSS. It is not compared with RSS.

**Gate conclusion — G8: PARTIAL.**

| Requirement                                               | State       |
| --------------------------------------------------------- | ----------- |
| Isolation                                                 | PASS        |
| Lifecycle tests                                           | PASS        |
| No orphan Workers                                         | PASS        |
| Cancellation during reading, parsing and normalization    | PASS        |
| Cleanup                                                   | PASS        |
| Memory measured and compared                              | PASS        |
| Real improvement, or a verifiable technical justification | **not met** |

The improvement is not proven. The measurement shows the peak is set by the largest single call. Reducing it needs either less memory inside that call (upstream parser/output format) or admission limits, which is P2 scope. P1.1 does not do this.

### C. F12 — `listUpdatedFields`

**Original difference.** WASM returned game-event names; Python returned property names.

**Cause** (proven from the v0.42.2 source):

- WASM wrapper `src/wasm/src/lib.rs` `listUpdatedFields` builds `ParserInputs` with `parse_ents: false` and returns `output.game_events_counter`.
- Python `src/python/src/lib.rs:158` `list_updated_fields` uses `parse_ents: true` and returns `output.uniq_prop_names`.
- The parser core is the same; only the wrappers differ.

**Change:**

- `scripts/client-parser/build_demoparser2_wasm_0422.py` `apply_p11_wrapper_patches` makes two exact edits, only inside the `listUpdatedFields` body:
  - `parse_ents: false` → `true`;
  - `game_events_counter` → `uniq_prop_names`.
- It fails closed if the text differs. `parserCoreTouched: false` is recorded in `artifact-manifest.json` `patches.p11Wrapper`.
- There is no renaming, no fixed list, no derivation from event names and no heuristic.
- A laboratory build with only the return-value edit returned 0 names (`/tmp/p12/f12_results.txt`), so both edits are required.

**Artifact:**

- `demoparser2_bg.wasm`: 3,278,679 B, sha256 `7b56a1efc39e10b6b22f05d4bdbd4c74f8ad2d107daaee85ef83d9b42b7e725b`.
- JS glue unchanged: `08d78db4…968a`.
- Two local builds were identical, and both CI rebuilds of run 48746249478 produced the same hash.

**Final contract:**

- `updatedFieldInventory.semantics = "UPDATED_PROPERTY_NAMES"` (`clientParser.types.ts`).
- The server validator (`clientParser.validator.server.ts`):
  - requires that value;
  - rejects an inventory whose non-empty `fields` equal `eventDiscovery.discoveredEventsRaw`, which is the old F12 shape.

**Automated tests for the contract** (`src/lib/client-parser/__tests__/clientParser.test.ts`, added in the final verification):

- `rejects pre-P1.1 updated-field semantics (F12)`;
- `rejects updated-field inventory equal to the event inventory (F12)`;
- `accepts a re-signed result whose property inventory differs from the event inventory (F12 control)`.

Both rejection tests are re-signed, so only the F12 rule can reject them. A mutation check proves they test that rule: with both validator conditions removed, both tests fail (2 failed / 75 passed); with the conditions restored, all 77 pass.

**WASM/Python equivalence on real demos is a reproducible laboratory check, not a CI test.** The demos are 112–416 MB, are not in the repository, and must not be downloaded in CI.

- Scripts: `scripts/client-parser/lab/f12_python_reference.py` and `scripts/client-parser/lab/f12_equivalence.mjs`.
- The script loads the committed artifact from `public/client-parser/demoparser2/0.42.2`.
- It exits 0 only when both sets are equal and non-empty.
- Re-run with the committed artifact during the final verification (`/tmp/p13/f12_committed_artifact.txt`): cache 980/980, mirage 984/984, nuke 985/985, all exit 0.

**Equality with Python 0.42.2** (`/tmp/p12/f12_final_artifact.txt`):

| Demo          | WASM | Python | Only WASM | Only Python |
| ------------- | ---- | ------ | --------- | ----------- |
| cache 112 MB  | 980  | 980    | 0         | 0           |
| mirage 266 MB | 984  | 984    | 0         | 0           |
| nuke 416 MB   | 985  | 985    | 0         | 0           |

**Cost.** The call now parses entities, as Python does:

- browser, single-threaded: 15.5–15.7 s on cache and 44.9–48.4 s on nuke;
- Python: 4.82 s on cache, multithreaded on 2 CPUs.

**Consumers audited.** `updatedFieldInventory` is read only by:

- the server validator;
- the client-parser tests.

No product module reads it. The Metrics Engine and the CANONICAL/RAW/HOT contracts are unchanged.

**Conclusion — F12: PASS.**

### D. F17 — `server_cvar` event count

**Original comparison.** The total event rows differed. On cache, Python had 11,219 and WASM 9,566 (difference 1,653). The difference was 2,556 on mirage and 1,653 on nuke. The whole difference is `server_cvar`.

**Cause** (proven):

- Upstream `src/parser/src/second_pass/game_events.rs` `create_custom_event_parse_convars` declares `let mut fields = vec![]` before the `for var in &convars.cvars` loop. The k-th `server_cvar` event therefore carries the name/value/tick fields of cvars 1..k.
- Python `series_from_event` flattens every field into rows. A packet with n cvars yields n(n+1)/2 rows.
- The WASM serializer (`Serialize for GameEvent`, `game_events.rs:1656`) writes a map where repeated keys overwrite each other. The result is one row per cvar, with the correct current cvar.
- Parsing mode is not the cause. A native Rust A/B with the same inputs as Python (`/tmp/p12/f17_ab.txt`) gave the same `server_cvar` count in ForceSingleThreaded, Normal and ForceMultiThreaded: 212 / 90 / 62.

**Counts** (`/tmp/p12/f17_summary.json`):

| Demo   | Python rows | Python unique records | WASM rows (= unique) | Python duplicate rows | Duplicates at | Max copies |
| ------ | ----------- | --------------------- | -------------------- | --------------------- | ------------- | ---------- |
| cache  | 1865        | 212                   | 212                  | 1653 = 58·59/2 − 58   | tick −1 only  | 58         |
| mirage | 2646        | 90                    | 90                   | 2556 = 72·73/2 − 72   | tick −1 only  | 72         |
| nuke   | 1715        | 62                    | 62                   | 1653 = 58·59/2 − 58   | tick −1 only  | 58         |

- The unique record sets are equal on all three demos.
- WASM `parseEvents` equals `parseEvent("server_cvar")`.

**Changes.** None:

- no Python rows removed;
- no WASM rows added;
- upstream not patched. Fixing the accumulation is a parser-core change, outside P1.1.

An unpatched upstream build with current GameTracking and protoc 34 fails (`/tmp/p12/ab2/build.log`). This is one more reason to keep the pinned, hermetic build.

**Impact:**

- `docs/reference/parser_field_reviews.json:787`: `server_cvar` has `consumers: []` and status `IGNORED_APPROVED`.
- `services/cs2-demo-parser/raw_evidence.py:189` keeps it only as RAW evidence.
- No metric, score or product module consumes it.

**Conclusion — F17: classified, not equivalent.**

- The cause is proven and the unique content is equal.
- **Raw event parity between WASM and Python is not total.** Row counts for `server_cvar` differ by design of the two serializers.
- Any future comparison must deduplicate `server_cvar` explicitly, or the parser must be fixed upstream.

### E. CI e qualidade

Validated commit: `eb1500c5`.

| Workflow                            | Run                                                                                   | Result                                                                                                                                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1.1 Browser WASM 0.42.2 Provenance | [48746249478](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48746249478) | success — two rebuilds = committed `7b56a1ef…`, `p11Wrapper` recorded                                                                                                                                            |
| Quality Gates                       | [48746249353](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48746249353) | success on attempt 1 — Web tests / lint / build, CS2 parser tests, Contract-sensitive parser tests, F553 R11.2 EXECUTION, Main required gates (includes the PostgreSQL concurrency test that cannot run locally) |
| Queue Semantics Probe               | [48746249386](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48746249386) | success                                                                                                                                                                                                          |

**Local checks on `eb1500c5`:**

| Check                                                             | Result                                                  |
| ----------------------------------------------------------------- | ------------------------------------------------------- |
| `npx tsc --noEmit`                                                | PASS                                                    |
| `npx eslint .`                                                    | 0 errors, 123 warnings (same count as before, none new) |
| `npx vitest run` (full suite)                                     | 4573 passed, 2 skipped, 1 failed                        |
| `npx vitest run src/lib/client-parser`                            | 245/245                                                 |
| `npx vite build` + `node scripts/verify-browser-parser-build.mjs` | `H3E91_BROWSER_PARSER_SEALED:783`                       |

- **The full-suite failure** is `uploadLifecycleConcurrency.integration.test.ts`. It fails only because `initdb` is missing for user `lovable` on this host (exit 127). It passes in CI; see Quality Gates.
- **Production bundle.**
  - `.output` contains no `clientParser.step.worker` and no `gamepro-client-parser-step`.
  - `demoparser2_bg` appears only in the server static-asset index of `public/` files, which were already present in P1.1.
  - The laboratory bundles in `/tmp/p12/vitelab` are separate and were never built into the repository.

**Limitations:**

- measurements on one 2-vCPU host, n = 1–2 per configuration;
- headless Chrome for Testing only;
- no Firefox or Safari.

### F. Segurança e escopo

**Not done:**

- no merge;
- no deploy;
- no production change;
- no Lovable action or message;
- no Railway change;
- no migration;
- no production database access;
- no change to the Python parser or production worker;
- no Metrics Engine or CANONICAL/RAW/HOT contract change;
- no P2.

**Preserved:**

- `CLIENT_DEMO_MAX_BYTES` stays 128 MiB (mirage rejected with `CLIENT_DEMO_TOO_LARGE`);
- `demoparser2` was not replaced;
- no new demo was downloaded, and the 473,748,061-byte demo was not recovered.

**Preserved P1.1 fixes:**

- provenance and reproducibility (re-verified in CI);
- false-COMPLETE fix and the 7 outcomes;
- ordering and normalization;
- digest exclusions;
- `grenade_entity_id`;
- inventory validation;
- server-side identity;
- POC dev-only;
- Worker absent from the production bundle;
- extension compatibility (no change to the extension or its message contract).

### Final verification (after the owner's review)

**PR #604 commits, in order** (GitHub `pulls/604/commits`):

| Commit     | Content                  |
| ---------- | ------------------------ |
| `a14c3eab` | CI provenance workflow   |
| `6ac0d1ea` | P1.1 implementation      |
| `d4980133` | P1.1 report              |
| `2f928cc2` | F12                      |
| `eb1500c5` | G8                       |
| `b1afc1e9` | complementary report     |
| `ff7810f2` | CI results in the report |

**Final-verification commit.** It adds the F12 validator tests, the F12 laboratory scripts and this subsection. It has no architecture change and no change to the WASM, the manifest, the runtime or the validator code.

**Artifact sync**, checked on `ff7810f2`:

| Source                                                                                                                | Value                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Committed `demoparser2_bg.wasm`                                                                                       | 3,278,679 bytes, sha256 `7b56a1efc39e10b6b22f05d4bdbd4c74f8ad2d107daaee85ef83d9b42b7e725b`                                    |
| `artifact-manifest.json` `wasm`                                                                                       | same bytes and sha256                                                                                                         |
| `clientParser.runtime.ts`                                                                                             | `CLIENT_WASM_BINARY_SHA256` and `CLIENT_WASM_BINARY_BYTES` are the same                                                       |
| Glue                                                                                                                  | `08d78db4e8fa9b2557d248b5cf9910c2a3b4ddace50dff14e121e01a351b968a` in the file, the manifest and `CLIENT_WASM_BINDING_SHA256` |
| CI provenance run [48750161274](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48750161274) on `ff7810f2` | two rebuilds produced `7b56a1ef…`; the verifier reported `"status": "PASS"`, `"problems": []`                                 |

The verifier `scripts/client-parser/verify_demoparser2_wasm_0422.py` also checks the manifest's upstream identity, toolchain, sizes and hashes.

**CI on `ff7810f2`:**

| Workflow                            | Run                                                                                   | Result                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| P1.1 Browser WASM 0.42.2 Provenance | [48750161274](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48750161274) | success                                                                     |
| Quality Gates                       | [48750161279](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48750161279) | success; all 5 jobs, including Main required gates and F553 R11.2 EXECUTION |
| Queue Semantics Probe               | [48750161737](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48750161737) | success                                                                     |

CI for the final-verification commit itself is recorded in the PR #604 body, because a commit cannot contain its own run ids.

**Local checks on the final-verification commit:**

| Check            | Result                            |
| ---------------- | --------------------------------- |
| `tsc`            | PASS                              |
| `eslint .`       | 0 errors, 123 warnings, unchanged |
| `vitest`         | 4576 passed, 2 skipped, 1 failed  |
| Production build | `H3E91_BROWSER_PARSER_SEALED:783` |

The single `vitest` failure is `uploadLifecycleConcurrency`, which needs `initdb` and is not available on this host. It passes in CI.

**Production bundle:**

- `.output/public/assets` contains no client-parser code.
- The server bundle mentions the parser only in its static-file index of `public/client-parser/...`.

**Scope.**

- `CLIENT_DEMO_MAX_BYTES = 128 * 1024 * 1024` (`clientParser.types.ts:21`).
- POC isolation: `src/components/pipeline/ClientParserPoc.tsx` is not imported outside tests. The route `src/routes/_authenticated/client-parser-poc.tsx` is unchanged by this PR and renders only `STATUS: FEATURE_DISABLED`.
- The PR diff against `main` touches only:
  - `.github/workflows`, `docs/client-parser`, `eslint.config.js`;
  - `public/client-parser/demoparser2/0.42.2`;
  - `scripts`;
  - `src/components/pipeline` (the dev-only POC);
  - `src/lib/client-parser`, `src/lib/pipeline/__tests__`.
- It has no migration, no `supabase/` file, no `services/` (Python parser) file and no Metrics Engine file.

### G. Matriz final

| Gate                              | Estado anterior         | Estado final                      | Evidência                                                     | Pendência                                                                                                                                   |
| --------------------------------- | ----------------------- | --------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| G1–G7, G9–G14                     | PASS                    | PASS                              | §20; CI runs above                                            | —                                                                                                                                           |
| G8 Memory and Worker lifecycle    | PARTIAL                 | **PARTIAL**                       | §B; `/tmp/p12/results/G_*`; `clientParser.stepRunner.test.ts` | Peak not reduced; it is set by the largest single call (~989 MB WASM in the grenade step). Needs in-call reduction or admission limits (P2) |
| F12 `listUpdatedFields` semantics | Divergent (event names) | **PASS**                          | §C; `/tmp/p12/f12_final_artifact.txt`; run 48746249478        | Cost: +15–48 s per demo for the entity parse                                                                                                |
| F17 `server_cvar` rows            | Unexplained difference  | **Classified — parity not total** | §D; `/tmp/p12/f17_summary.json`, `/tmp/p12/f17_ab.txt`        | Upstream accumulation bug; fix would be a parser-core change outside P1.1                                                                   |
| P1.1 overall                      | PARTIAL                 | **PARTIAL**                       | this section                                                  | G8                                                                                                                                          |

## P1.1 CONSOLIDATION WITH MAIN (2026-12-11, owner mission "P1.1 + P2 Controlled Consolidation")

This note is appended only. Nothing above it was edited, and the P1.1 status stays **PARTIAL** (G8), as the owner decided on #604.

**What changed:**

- `origin/main` `91a613c0` was merged into this branch as merge commit `69e7535b`. This was not a rebase: the P1.1 checkpoint `63d461bb` stays in the history.
- The merge was automatic, with no conflicts.
- It changed **no** P1.1 file: `git diff 63d461bb 69e7535b -- src/lib/client-parser public/client-parser scripts/client-parser .github/workflows/p11-wasm-0422-provenance.yml` is empty.

**Re-checked on the merged tree:**

| Check                                                                                                | Result                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npx tsc --noEmit`                                                                                   | PASS (56 s)                                                                                                                                                                                         |
| `npx eslint .`                                                                                       | 0 errors, 123 warnings, all pre-existing                                                                                                                                                            |
| `npx vitest run`                                                                                     | 4604 passed, 2 skipped, 1 failed. The failure is `uploadLifecycleConcurrency.integration`, which needs `initdb` for user `lovable` and is absent on this host; it runs in CI (Main required gates). |
| `npx vite build` + `node scripts/verify-browser-parser-build.mjs`                                    | `H3E91_BROWSER_PARSER_SEALED:786`; no client-parser code in `.output/public/assets`                                                                                                                 |
| WASM artifact                                                                                        | unchanged, `7b56a1ef…`                                                                                                                                                                              |
| F12 against Python 0.42.2, re-run on this artifact (`scripts/client-parser/lab/f12_equivalence.mjs`) | cache 980/980, mirage 984/984, nuke 985/985, all exit 0                                                                                                                                             |

**Unchanged:**

- F17: known divergence; raw event parity is not total.
- G8: PARTIAL for P1.1 alone. P2 (#612) is the separate phase that addresses it, and it does not reclassify P1.1.

The CI runs on the merged head are recorded on PR #604 and in `docs/client-parser/P1_1_P2_INTEGRATION_READINESS.md` on the P2 branch.
