# P3 — Compatibility, correction and equivalence of the browser demoparser2 surface

**Status: DONE (implemented, tested; validated on real demos — see P6).**

## 1. Root cause of every WASM/Python divergence seen so far

The F17 `server_cvar` row counts, the grenade row counts and the `list_updated_fields` set all had the same cause.

|                              | Native Python binding (`src/python/src/lib.rs`, production)                                                                                                   | Upstream WASM wrapper (`src/wasm/src/lib.rs`)                                   |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Parsing mode                 | `ParsingMode::Normal` → multi-threaded second pass: one `SecondPassParser` per full packet, outputs combined in offset order                                  | `ForceSingleThreaded` → one pass                                                |
| `parse_event` inputs         | `only_header: true`                                                                                                                                           | `only_header: false`                                                            |
| Event result                 | pandas DataFrame built by `series_from_event`: every key of every event becomes a column, typed by its first value, missing cells as NaN/None, columns sorted | one JS object per row. Missing keys are absent; an `event_name` column is added |
| `parse_grenades` extra props | `wanted_other_props`                                                                                                                                          | `wanted_player_props`                                                           |
| `parse_player_info`          | exported                                                                                                                                                      | **not exported**                                                                |

**Consequences.**

- Chunk boundaries of the multi-threaded pass decide which convars, grenade samples and updated properties are emitted, so single-threaded output differs.
- On `test_demo.dem` (upstream public demo, 60.6 MB):
  - grenade rows were 526,259 (WASM) against 517,048 (Python);
  - updated-field names were 944 against 994.

**F17 is therefore not a "Python duplicates rows" bug.** Both builds run the same parser core under two different parsing modes.

**G8** (memory/Worker lifecycle) was closed by P2 for the evidence-envelope runner. For the new runner, memory is measured again in P4.

## 2. Fix: `p3Wrapper` (wrapper only; the parser core is untouched)

`scripts/client-parser/p3_official_frames.rs` is appended to the wrapper by `build_demoparser2_wasm_0422.py --variant browser-official` (`apply_p3_wrapper_patches`, fail-closed anchors). The default `--variant production` does not apply it and refuses to emit any of these exports, so the production artifact under `public/client-parser/demoparser2/0.42.2/` stays byte-identical to the merge base `395e11f0` (`871bf062…`; this is the P1.1 artifact of PRs #604/#612 — `main` itself ships only `0.42.0`; correction from the hardening review), rebuilt and verified with `verify_demoparser2_wasm_0422.py`: PASS). It adds six exports:

| Export                                             | Mirrors (Python binding)                                                                                                                                                   |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parseEventFrame(file, event_name, player, other)` | `parse_event`: same `ParserInputs`, `Normal` mode, `series_from_event` column assembly (including its `U32Vec → U64Vec` typing and its `[]` answer when there are no rows) |
| `parseTicksFrame(file, props, ticks, players)`     | `parse_ticks` (`prop_states` not supported; the official parser never passes it)                                                                                           |
| `parseGrenadesFrame(file, extra, grenades)`        | `parse_grenades`                                                                                                                                                           |
| `parsePlayerInfoFrame(file)`                       | `parse_player_info` (`steamid`, `name`, `team_number`)                                                                                                                     |
| `listUpdatedFieldsNormal(file)`                    | `list_updated_fields`                                                                                                                                                      |
| `listGameEventsNormal(file)`                       | `list_game_events`                                                                                                                                                         |

- Frames are column-major: `{columns, kinds, data, emptyList}`. u64 values travel as decimal strings, so they stay exact.
- **ParsingMode::Normal on wasm32.** rayon-core 1.12.1 cannot spawn threads on wasm32, so `default_global_registry` falls back to a one-thread pool on the current thread (`registry.rs` l.200–217). The multi-threaded _algorithm_ then runs sequentially, with the same chunking and the same ordered combination as native.
- **Every earlier export is unchanged** (lab evidence: the production artifact `871bf062…` and the first experimental artifact `6531cebe…` gave identical digests for `listGameEvents`, `listUpdatedFields`, `parseEvents`, `parseTicks` and `parseHeader` on `test_demo.dem`). Production does not use the experimental artifact at all.

**Artifact.**

- Location: `scripts/browser-official/artifact/demoparser2-0.42.2/` (lab only; copied by `vite.official.lab.config.mjs`; never in `public/`).
- Files (final): `demoparser2_bg.wasm` `8ab86140a4128f01edabcd577fe0ea8b607a329945516dc9ba70cc6576594c47` (3,375,518 B) and `demoparser2.js` `d0df2bb5c774e7e1516057633bc565ffd3fd4ea42bd3a0e535c53af498893cc6` (32,192 B). Frames source `p3_official_frames.rs` SHA-256 `f90b19c4…`. The earlier `6531cebe…` lacked only the error tags and the event length check.
- Two local builds with the pinned toolchain (rustc 1.91.1, wasm-pack 0.13.1, wasm-bindgen 0.2.100, build directory `/tmp/cs2pro-demoparser-0422`) are byte-identical.
- The bytes depend on the build directory: two builds in different directories differed. This was already documented in `artifact-manifest.json`.
- CI (`p11-wasm-0422-provenance.yml`) rebuilds and verifies the **production** artifact; it is unchanged by this branch. The experimental artifact is verified locally (2 identical builds) and pinned in `browserOfficial.constants.ts` + `browserOfficial.bridge.test.ts`; adding it to CI provenance is a next step.

## 3. The `demoparser2` shim (`src/lib/browser-official/python/demoparser2/__init__.py`)

The shim is the same Python surface the official code imports:

- the 12 public methods, with the native signatures (`inspect.signature`) and the same "has docstring" flags. `capability_catalog.py` records both into the RAW evidence; the unit test asserts all 12;
- the results are **real pandas DataFrames** (Pyodide pandas 3.0.2), built with the dtypes `polars.DataFrame.to_pandas()` gives under CPython (production resolves pandas 3.1.x). This matters because `_parse_round_state_transitions` uses `sort_values`, `groupby`, `unstack`, `iterrows` and `.at`.

**Kind → dtype → record values.**

| kind                         | dtype                                        | record values                                                 |
| ---------------------------- | -------------------------------------------- | ------------------------------------------------------------- |
| `f32`                        | float32                                      | float, missing NaN                                            |
| `i32` / `u32` / `u64`        | int32 / uint32 / uint64                      | int; **any missing → float64**: every cell float, missing NaN |
| `bool`                       | bool                                         | **any missing → object**: True/False/None                     |
| `str`                        | `str` (pandas 3)                             | missing NaN                                                   |
| `null`                       | float64                                      | NaN                                                           |
| `py*` (lists, xyz, stickers) | object, inserted first (last inserted first) | as is                                                         |
| player info                  | UInt64 / string / Int32 (nullable)           | missing None (native: pyarrow extension arrays, same records) |

**Errors.** The host returns `errorKind`. The shim raises the same class the native build raises:

| `errorKind`               | Raised                                                                       | Official parser behaviour                                                                                                                                                                                                             |
| ------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error` (parser `Err`)    | `Exception`                                                                  | recorded as evidence                                                                                                                                                                                                                  |
| `panic` (WASM trap)       | `PanicException` (a `BaseException`, like pyo3's)                            | —                                                                                                                                                                                                                                     |
| `memory`                  | `MemoryError`                                                                | re-raised: process failure, not "no data"                                                                                                                                                                                             |
| `cancelled`               | `KeyboardInterrupt`                                                          | re-raised                                                                                                                                                                                                                             |
| `value` (tag `[[value]]`) | `ValueError` in `parse_event`/`parse_grenades`, `Exception` in `parse_ticks` | mirrors the native mapping of a name-resolution error. Note: `rm_user_friendly_names` never fails (`parser_settings.rs` l.170–181), so this path is unreachable on both builds; unknown names fail later as plain `Exception` on both |
| `panic` (tag `[[panic]]`) | `PanicException`                                                             | event keys with series of different lengths: native `DataFrame` construction panics; the frame does the same (review finding 8)                                                                                                       |

The constructor raises `Exception('FileNotFound("No such file or directory (os error 2)"). File name: <path>')`, the native text (`create_mmap` → `DemoParserError::FileNotFound`, Display = Debug), not `FileNotFoundError` (review finding 6).

## 4. Invalid, incomplete and corrupted files (official classification, unchanged)

The browser runs `demo_integrity.validate_demo_structure` and `parser.classify_parser_exception` unchanged, so it classifies exactly as the server does. Real Chrome 158:

| Input                      | Result                                                                                                     |
| -------------------------- | ---------------------------------------------------------------------------------------------------------- |
| CS:GO `HL2DEMO` header     | `CLIENT_DEMO_INVALID` (the service's CS2 magic check, the same check as `app._require_cs2_magic`)          |
| 4 MB prefix of a real demo | `CLIENT_DEMO_CORRUPTED` (official `CorruptedDemoError`)                                                    |
| empty file                 | `CLIENT_DEMO_INVALID` (unit test)                                                                          |
| > 128 MiB                  | `CLIENT_DEMO_TOO_LARGE` (limit unchanged; lab bundles may raise it, the repository constant never changes) |

## 5. Tests

| Test                                                                | Result                                                                                                                  |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `src/lib/client-parser/__tests__/clientParser.wasmGlue.test.ts`     | **unchanged from `main`** (an earlier relaxation was reverted when the P3 exports moved out of the production artifact) |
| All 15 client-parser test files                                     | 273/273 PASS (the same files as the base)                                                                               |
| `src/lib/browser-official/__tests__/browserOfficial.bridge.test.ts` | 6 tests, including the real pinned experimental WASM (SHA-256 and size asserted) on synthetic bytes, and the error tags |
| `scripts/browser-official/tests/test_demoparser2_shim.py`           | 9 tests (CPython + pandas), including the native constructor error and the error-class mapping                          |

## 6. Known limitations

- `parse_player_info` with a missing value returns `None`, as pandas nullable dtypes do. The native pyarrow-backed column yields the same record value under pandas 3; this is not observed on the lab demos.
- `prop_states`, `parse_weapons`, `parse_skins`, `parse_item_drops`, `parse_voice` and `parse_events` raise `NotImplementedError`. The official parser does not call them.
- WASM uses the multi-threaded _algorithm_ on one thread. It is not faster than single-threaded (P4/P7 timings).
