# P6 — Comparison with the official Python parser

**Status: PASS on 6 real demos (Node host) and 2 real demos in real Chrome 158.** 0 semantic differences in every comparison. Evidence is per-demo counts and digests only; no demo, player name or SteamID is committed.

## 1. What is compared

Two executions of the **same official code** (`services/cs2-demo-parser`, 10 modules pinned by SHA-256) on the same demo bytes:

| Side      | Runtime                                                                                                              | demoparser2                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Reference | CPython 3.x (`/tmp/bp/venv`), `scripts/browser-official/lab/cpython_reference.py`                                    | native wheel 0.42.2 (the production library)                   |
| Browser   | Pyodide 314.0.8 (CPython 3.14.2 on WASM): Node host (`node-host.ts`) or real Chrome (lab page + `chrome-driver.mjs`) | the experimental WASM artifact through the shim and the bridge |

Both run `cs2pro_browser_runner.run` (the app.py durable order): `parse_demo_file` → payload → `raw_evidence.prepare_evidence` → `hot_payload.build_hot_payload`. Output: the parse result, the prepared RAW evidence and the HOT payload.

## 2. Method (`scripts/browser-official/lab/compare.py`)

- **Full mode:** every leaf of the three outputs, exact and type-sensitive (int ≠ float, NaN = NaN, key sets equal, list lengths equal).
- **Digest mode** (large demos; the full JSON of a 266 MB demo exceeds V8's maximum string length): canonical-JSON SHA-256 per subtree down to depth 4 (`digest_tree`), plus the full HOT payload compared leaf by leaf.
- **Excluded:** `$.timings_ms` (wall-clock).
- **Environment-only fields** (reported separately, never counted as equivalence): `installed_runtime_surface.module_path`/`runtime_surface_digest` and the digests that cover them. With `MIRROR_MODULE_PATH=1` the reference imports the native package from the same path as the browser shim, and these differences go to 0.
- **Verdict:** `EQUIVALENT` only if there are 0 semantic differences **and both runs returned `ok: true`**; two failed runs are `NOT_COMPARABLE` (review finding 11).

## 3. Results

| Demo (label)                             | Bytes       | Host             | Mode    | Leaves compared | Semantic diffs | Env diffs                                 | Verdict    | WASM artifact           |
| ---------------------------------------- | ----------- | ---------------- | ------- | --------------- | -------------- | ----------------------------------------- | ---------- | ----------------------- |
| test60 (upstream public `test_demo.dem`) | 60,601,900  | Node             | full    | 9,697,112       | 0              | 0 (14 without mirroring, all environment) | EQUIVALENT | `6531cebe…`             |
| cache112                                 | 112,183,291 | Node             | full    | 11,846,974      | 0              | 0                                         | EQUIVALENT | `6531cebe…`             |
| faceit266                                | 266,523,128 | Node (lab limit) | digests | 216,496         | 0              | 0                                         | EQUIVALENT | `6531cebe…`             |
| demo2_362                                | 362,213,168 | Node (lab limit) | digests | 225,469         | 0              | 0                                         | EQUIVALENT | `6531cebe…`             |
| mirage390                                | 390,819,015 | Node (lab limit) | digests | 248,746         | 0              | 0                                         | EQUIVALENT | `6531cebe…`             |
| nuke415                                  | 415,821,339 | Node (lab limit) | digests | 217,799         | 0              | 0                                         | EQUIVALENT | **`8ab86140…` (final)** |
| test60                                   | 60,601,900  | **Chrome 158**   | digests | 214,575         | 0              | 0                                         | EQUIVALENT | `6531cebe…`             |
| cache112                                 | 112,183,291 | **Chrome 158**   | digests | 188,810         | 0              | 0                                         | EQUIVALENT | `6531cebe…`             |

`6531cebe…` and the final `8ab86140…` differ only in error paths (value/panic tags, event length check); success-path output is unchanged by construction. §5 lists the re-verification with the final code.

HOT counts per demo (both sides equal):

| Demo      | rounds | players | combat events | utility events | objective events |
| --------- | ------ | ------- | ------------- | -------------- | ---------------- |
| test60    | 10     | 10      | 1,802         | 281            | 38               |
| cache112  | 11     | **0**   | 1,975         | 144            | 22               |
| faceit266 | 23     | 10      | 4,358         | 846            | 66               |
| demo2_362 | 28     | 10      | 5,103         | 1,092          | 87               |

`players = 0` on cache112 is the **official** parser's output on that demo (CPython gives the same). It is a property of the demo or of the official code, not a browser divergence; it is listed for the owner (§6).

## 4. Reproduce

```bash
# browser side (Node host); DIGESTS_ONLY=1 for large demos
DEMO=<demo.dem> OUT=/tmp/br.json PYODIDE_DIR=<pyodide 314.0.8 npm dir> WHEELS_DIR=<wheels from the 314.0.8 release> \
  INCLUDE_PARSED=1 [DIGESTS_ONLY=1] npx vitest run --config scripts/browser-official/lab/vitest.lab.config.ts
# reference (same identity as the browser run)
MIRROR_MODULE_PATH=1 [DIGESTS_ONLY=1] python scripts/browser-official/lab/cpython_reference.py <demo.dem> /tmp/cpy.json /tmp/br.json.identity.json
python scripts/browser-official/lab/compare.py /tmp/cpy.json /tmp/br.json /tmp/cmp.json
```

Real Chrome: build the lab (`vite.official.lab.config.mjs`, header), serve it with `serve.mjs`, run `chrome-driver.mjs <demo> <label> <url> digests`, then the reference and `compare.py` on `<label>.runner.json`.

## 5. Re-verification with the final branch code (commit `a00978a9f`)

Final WASM `8ab86140…`, pinned shim/runner, verified-bytes Pyodide loading in the Worker:

| Demo     | Host                                                                                                       | Mode    | Leaves     | Semantic diffs | Env diffs | Verdict    |
| -------- | ---------------------------------------------------------------------------------------------------------- | ------- | ---------- | -------------- | --------- | ---------- |
| test60   | Node                                                                                                       | full    | 9,697,112  | 0              | 0         | EQUIVALENT |
| cache112 | Node                                                                                                       | full    | 11,846,974 | 0              | 0         | EQUIVALENT |
| nuke415  | Node                                                                                                       | digests | 217,799    | 0              | 0         | EQUIVALENT |
| test60   | **Chrome 158** (lab rebuilt from the final code; `build_revision pyodide-314.0.8+runner:a22faceff0076223`) | digests | 214,575    | 0              | 0         | EQUIVALENT |

## 6. Divergences found and fixed (history)

| Divergence                                                                           | Cause                                                              | Fix                                                                    |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `server_cvar` rows (F17), grenade rows 526,259 vs 517,048, updated fields 944 vs 994 | WASM used `ForceSingleThreaded`; native uses `ParsingMode::Normal` | P3 frames use `Normal` (rayon runs it on the current thread on wasm32) |
| event columns/dtypes                                                                 | WASM returned row objects                                          | frames mirror `series_from_event` + pandas dtypes of `to_pandas()`     |
| `module_path` digests                                                                | different import path                                              | environment-only; `MIRROR_MODULE_PATH`                                 |
| constructor exception class                                                          | shim raised `FileNotFoundError`                                    | shim raises `Exception` with the native text                           |

## 7. Limitations of this evidence

- The reference is CPython + native wheel in this VM, **not** the production Railway image (pandas/numpy versions not pinned to production: production resolves pandas 3.1.x, Pyodide ships 3.0.2). Equivalence was exact anyway on all 6 demos.
- 6 demos (1 public, 5 owner-supplied), 5 maps. More demos, especially other game modes and older builds, are needed before any activation (P8 Stage 0).
- Chrome evidence covers 2 demos ≤ 128 MiB.
