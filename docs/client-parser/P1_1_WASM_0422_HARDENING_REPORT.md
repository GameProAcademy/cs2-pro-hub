# P1.1 — Browser parser: WASM v0.42.2, provenance, determinism and outcomes

**Status: PARTIAL.** Gates G1–G7 and G9–G14 are met. G8 (memory and Worker lifecycle) is only partly met:

- cancellation, cleanup and Worker termination are proven;
- direct reading into WASM memory is integrated;
- the measured peak of the browser tab was **not** reduced compared with P1. The P1 laboratory used one separate Worker per call; this version uses a fresh instance inside a single Worker, and garbage collection does not reclaim the previous instance in time (§10).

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
