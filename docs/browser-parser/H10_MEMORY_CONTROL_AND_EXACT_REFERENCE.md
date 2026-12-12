# H10 — Memory control, exact production reference and resource limits

> Third round of PR #630 (branch `feat/browser-parser-performance-hardening`). Laboratory work only:
> the official Railway parser, the Metrics Engine, the pipeline, the production contracts, the database and
> `public/**` are not modified. The Browser Parser stays behind its flag and refuses production.

## 1. Exact production environment (read-only Railway evidence)

The owner authorised a **read-only** reading of the Railway build logs of the current deployment. Nothing was
changed, restarted or published, and no variable value was read.

| Item                  | Value                                                                                                                                                                                                                                                                                                                     | Source                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Deployment            | `c372485e-b6b4-4209-8c6b-c4d16678b52d`, commit `4f7466ec`, SUCCESS, 2026-11-25                                                                                                                                                                                                                                            | Railway MCP `list-deployments`                                            |
| Base image            | `docker.io/library/python:3.12-slim@sha256:191083cdf6c7bda8c76158983163ead5d5cf7b77cf3033e805bb0f5296f51b4b`                                                                                                                                                                                                              | build log (`FROM … resolved`)                                             |
| Python of that base   | **3.12.16** (`PYTHON_VERSION=3.12.16`)                                                                                                                                                                                                                                                                                    | docker-library `repo-info` commit `abe9d013` (2026-11-24) for that digest |
| Image digest          | `sha256:10ece6806aee6426ddc2bfd52991ed3ed2c2edab1fe059ea0b79b44a7f5e04fd`                                                                                                                                                                                                                                                 | build log (push)                                                          |
| Image config digest   | `sha256:c3a2fcba8332035220fedbdc0d1c1b882732d989281a8ec9486aaf8aff045cfc`                                                                                                                                                                                                                                                 | build log                                                                 |
| pip                   | 25.0.1                                                                                                                                                                                                                                                                                                                    | build log                                                                 |
| Resolved packages     | pandas 3.1.1, **numpy 2.5.5**, **polars 2.2.0**, polars-runtime-32 2.2.0, pyarrow 26.0.1, python-dateutil 4.0.0, tzdata 2026.6, tqdm 4.70.1, demoparser2 0.42.2, fastapi 0.115.6, uvicorn 0.34.0, httpx 0.28.1, pydantic 2.14.4, pydantic-core 2.50.5, starlette 0.41.3 and the rest of the `Successfully installed` line | build log                                                                 |
| Startup (deploy) logs | none in the queried range                                                                                                                                                                                                                                                                                                 | Railway MCP `get-logs`                                                    |

The earlier reconstruction (`/tmp/bp/prodref`: CPython 3.12.3, numpy 2.5.4, polars 2.1.0) was therefore **not**
exact. It has been replaced.

### Exact reference used now

`/tmp/bp/prodexact`: CPython **3.12.16** built from the `v3.12.16` tag (`tags/v3.12.16:2c2462a`), in a venv with
exactly the 30 packages and versions of the production `pip install` (frozen list in the evidence file). Same
official modules, same runner, `MIRROR_MODULE_PATH=1`.

What remains different from the real image, and why it is not expected to matter:

- the C library and compiler (Ubuntu 24.04 glibc/GCC 13 here, Debian bookworm in `python:3.12-slim`); the
  official parser is pure Python plus wheels, and the wheels are the same manylinux builds;
- the image itself was not pulled or run (no registry access from this session; nothing in production was
  touched).

### Approximate vs exact reference

On all 12 inputs (6 real demos, 6 problematic fixtures) the approximate and the exact reference produce the
same parse output and the same RAW evidence. The comparison tool reports DIFFERENT on the 7 successful inputs
because of exactly one leaf, `$.hot.parser.build_revision`: that is the identity input of the run (the two
reference runs were given different identity files), not a parse result. Every other HOT leaf is identical. The 5 corrupt fixtures fail identically.

## 2. Equivalence on the final code (artifact `bf6e0d34…`, streaming + GPF1 + default instance policy)

Node (Pyodide 314.0.8) against the **exact** reference, digest tree + full HOT, leaf by leaf:

| Input                                           | Bytes       | Verdict                                                               | Leaves  |
| ----------------------------------------------- | ----------- | --------------------------------------------------------------------- | ------- |
| test60                                          | 60,601,900  | **EQUIVALENT**                                                        | 214,575 |
| cache112                                        | 112,183,291 | **EQUIVALENT**                                                        | 188,810 |
| faceit266                                       | 266,523,128 | **EQUIVALENT**                                                        | 216,496 |
| demo2_362                                       | 362,213,168 | **EQUIVALENT**                                                        | 225,469 |
| mirage390                                       | 390,819,015 | **EQUIVALENT**                                                        | 248,746 |
| nuke415                                         | 415,821,339 | **EQUIVALENT**                                                        | 217,799 |
| trunc50, trunc90, zero4k_at40, header16, magic8 | —           | **NOT_COMPARABLE, same failure** (`CorruptedDemoError` on both sides) | —       |
| bitflip64                                       | —           | **EQUIVALENT**                                                        | 1,372   |

0 semantic and 0 environment differences in every comparable case. Additional checks on the final artifact:

- audit mode (every frame decoded as GPF1 and as JSON, compared exactly, including the float sign bit; every
  batched frame also compared with its own call): test60 and cache112, 0 differences, pipeline EQUIVALENT;
- instance policies: `reuse` vs `fresh` (test60, cache112) EQUIVALENT; `bounded` (the default) vs the exact
  reference: test60, cache112 and faceit266 EQUIVALENT;
- Chrome 158: test60 and cache112 EQUIVALENT against the exact reference (instance policy `reuse`), test60
  EQUIVALENT with `bounded`.

## 3. Memory work in this round

### 3.1 Columns released during encoding (Rust, experimental wrapper only)

`p3_bin_from_df` now takes the frame's column map mutably, counts the uses of every column and removes each
column at its last use, so a column is dropped as soon as it has been encoded instead of when the call ends.
The upstream parser crate is unchanged. New artifact `bf6e0d34…` (3,450,249 bytes, glue `b3e99c93…`),
two byte-identical builds, provenance gate PASS.

Effect: the instance's high-water mark is set by parsing, not by encoding, so the peak instance size did not
move measurably (nuke415 978 MiB in round 2, 979–1,005 MiB now depending on the run; mirage390 1,171 MiB in
both). This is reported as a negative result.

### 3.2 WASM instance policy (bridge)

Three policies, one call in flight at a time in all of them; a call that throws never hands its instance on:

- `fresh`: a new instance per call (the P3 behaviour);
- `reuse`: one instance for the whole run;
- `bounded` (**new default**): reuse while the instance is at most 256 MiB (`BRIDGE_LIMITS.reuseInstanceBytes`),
  release a larger one after its call.

Chrome 158 A/B, same build, peak renderer RSS (one run each):

| Demo      | fresh                      | reuse         | bounded   | Python heap (all) |
| --------- | -------------------------- | ------------- | --------- | ----------------- |
| test60    | 1,331 / 1,370 MiB (2 runs) | **1,705 MiB** | 1,350 MiB | 702 MiB           |
| cache112  | 1,664 MiB                  | 1,704 MiB     | 1,677 MiB | 762 MiB           |
| faceit266 | 3,417 MiB                  | **4,242 MiB** | 3,331 MiB | 1,485 MiB         |
| nuke415   | 5,049 MiB                  | **5,543 MiB** | 5,021 MiB | 2,476 MiB         |

Wall time is the same within noise (test60 48–52 s, faceit266 151–162 s, nuke415 235–240 s).

Findings:

- **`reuse` is worse** (+40 to +825 MiB). A WASM memory never shrinks, so the reused instance keeps the
  high-water mark of the ticks call while the official Python code processes its output. The hypothesis of the
  previous round (that one reused instance would remove the late-freed dead instances) is **refuted**.
- `bounded` reuses 10–13 of 11–14 calls and is equal to `fresh` within run-to-run noise. The noise is large:
  nuke415 `fresh` measured 4,653 MiB in round 2 and 5,049 MiB now with comparable code. The peak is decided
  by when the engine collects the large dead instance, which the page cannot control.
- In Node the picture is the same (peak process RSS):

  | Demo      | fresh (round 2 artifact) | reuse     | bounded   |
  | --------- | ------------------------ | --------- | --------- |
  | test60    | 1,118 MiB                | 1,278 MiB | 1,258 MiB |
  | cache112  | 1,096 MiB                | 1,288 MiB | 1,315 MiB |
  | faceit266 | 1,966 MiB                | 2,533 MiB | 1,956 MiB |
  | mirage390 | 3,101 MiB                | 3,888 MiB | —         |

  `fresh` on the final artifact: test60 1,118 MiB, cache112 1,103 MiB. In Node, `bounded` costs up to
  +210 MiB on the small demos and nothing on faceit266; in Chrome it is equal to `fresh` within noise. The
  default follows Chrome, the target runtime; `fresh` stays available as an option.

### 3.3 Hard cap on the Python heap (Pyodide)

Problem proven in round 2: the bridge enforced the budget only at bridge boundaries, so Python growth after
the last bridge call was unbounded (cache112 completed under a 512 MiB budget while its heap reached 762 MiB).

Fix (`browserOfficial.heapCap.ts`): Emscripten decides every growth of the Python heap in
`_emscripten_resize_heap` against `getHeapMax()`. The Worker patches that one definition **in memory**, in the
already verified upstream `pyodide.asm.mjs`, so that it reads `Module.cs2proHeapMax`; the patched text has its
own pin (`PYODIDE_ASM_HEAP_CAP_SHA256 = 3314f0a5…`), and a missing, repeated or drifted definition fails closed
(`AssetIntegrityMismatch`). The pinned asset itself stays the upstream file. After load the Worker sets the cap
to the run's memory budget minus the room of an instance the bridge may keep alive between calls (256 MiB
under `bounded`/`reuse`, 0 under `fresh`), rounded down to 64 KiB pages and never below the heap in use; with
no budget the upstream 4 GiB limit applies. So the Python heap plus a kept instance stay within the budget.
Under `reuse` (laboratory only) a kept instance can exceed 256 MiB; that policy is not covered by the cap.

Evidence:

| Run                                     | Before (round 2)                        | Now                                                                                                                                                  |
| --------------------------------------- | --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node, cache112, cap 600 MiB             | —                                       | `ok: false`, `error_type: MemoryError`, `failure_class: RESOURCE_EXHAUSTED`, after all 11 bridge calls (the growth happened in official Python code) |
| Node, cache112, cap 1,500 MiB           | —                                       | completed, EQUIVALENT                                                                                                                                |
| Chrome, cache112, budget 512 MiB        | **completed** (heap 762 MiB, unbounded) | `CLIENT_WASM_MEMORY_FAILURE` at 36 s; renderer back to 231 MiB                                                                                       |
| Chrome, cache112, budget 1 GiB          | —                                       | completed                                                                                                                                            |
| Chrome, nuke415, default budget (2 GiB) | `CLIENT_WASM_MEMORY_FAILURE` at 246 s   | `CLIENT_WASM_MEMORY_FAILURE` at **111 s**, renderer peak 3,746 MiB                                                                                   |
| Chrome, budget failure then reprocess   | —                                       | second run starts cleanly in a new Worker and fails the same way                                                                                     |

The rows above were measured with cap = budget. After the review fixes (cap = budget − 256 MiB, instance kept
only after every check), re-measured in Chrome: cache112 with a 512 MiB budget fails closed at 32 s; with 1 GiB
it completes; nuke415 with the default budget fails closed at 231 s (renderer peak 4,545 MiB; the failure point
moves between runs because the growth that crosses the cap depends on GC timing); test60 and cache112 with the
default budget complete and are EQUIVALENT to the exact reference.

In Node, Python raised a normal `MemoryError` (no Emscripten abort), the runner reported it and the run failed
cleanly. In Chrome only the final error code is recorded (the lab driver keeps no call log for failed runs),
so the path inside Chrome is inferred, not observed. Not tested: an allocation made from JavaScript (Pyodide
copying a large bridge result into Python) hitting the cap; it could surface as a fatal Pyodide error rather
than `MemoryError`. Either way the run fails closed. Tests: `browserOfficial.heapCap.test.ts` (patch, refusals,
semantics of the patched function, rounding, and the pin against the real upstream file).

### 3.4 Independent review (read-only agent) and fixes

| Finding                                                                                                                    | Severity | Status                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------- |
| M1: a call that failed after the export returned (post-call budget, result-size limit, conversion) still kept its instance | Medium   | **Fixed**: the instance is kept only after every post-call check; `fail()` drops it. New test, which fails on the previous code |
| M2: a kept instance was not counted in the heap cap                                                                        | Medium   | **Fixed**: cap = budget − 256 MiB under `bounded`                                                                               |
| L1: doc comments still said the default was `reuse`                                                                        | Low      | Fixed                                                                                                                           |
| L2: `ru_maxrss` is in bytes on macOS                                                                                       | Low      | Fixed                                                                                                                           |
| L3: JS-side allocation hitting the cap could abort instead of raising                                                      | Low      | Documented, untested (above)                                                                                                    |
| L4: Chrome failure runs record only the error code                                                                         | Low      | Documented                                                                                                                      |

The review found the Rust column release, the pin of the patched module, the bounded threshold and every
other throwing path correct, and the doc tables consistent with the evidence file.

### 3.5 Not done

- `gc.collect()` between shim calls: not measured in this round.
- A short-lived sub-worker per WASM call (deterministic release of instance memory): needs
  SharedArrayBuffer and cross-origin isolation for the synchronous bridge; not implemented.

## 4. How the 128 MiB limit relates to the 266–416 MB benchmarks

- `CLIENT_DEMO_MAX_BYTES = 134,217,728` (128 MiB) is an **admission limit on the demo file size**, checked
  before any parsing (`browserOfficial.service.ts`). It is unchanged in the repository.
- Demos larger than that (faceit266, demo2_362, mirage390, nuke415) were run **only** in the laboratory
  bundle built with `LAB_RAISE_LIMIT=1`, which replaces the constant in that bundle alone
  (`scripts/browser-official/lab/vite.official.lab.config.mjs`). They are stress tests of the pipeline, not a
  supported configuration.
- The memory needed is not the file size. It is dominated by the official Python algorithm's objects and the
  WASM instance of the largest call: for demos within the gate (60–112 MB) Chrome needs 1.3–1.7 GiB of
  renderer RSS (2.0–2.3 GiB total); for 266–416 MB demos it needs 3.3–5.5 GiB.
- The production server needs comparable memory for the same work: the exact CPython reference peaks at
  **1,094 MiB** (test60), **1,346 MiB** (cache112), **3,323 MiB** (faceit266), **3,554 MiB** (demo2_362),
  **4,737 MiB** (mirage390) and **4,488 MiB** (nuke415) of resident memory (`ru_maxrss`).
- With the default 2 GiB budget and the heap cap, demos within the gate complete in Chrome and the large ones
  fail closed with `CLIENT_WASM_MEMORY_FAILURE` instead of exhausting the tab.

## 5. Compatibility matrix (unchanged environments, re-checked)

| OS / browser                  | Status                                                                                               |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| Linux, Chrome for Testing 158 | **PASS** (equivalence, memory, cancel/reprocess, budget, heap cap, streaming)                        |
| Linux, Firefox                | **BLOCKED**: Mozilla and Playwright download hosts refused by this session's network policy          |
| Linux, Edge                   | **BLOCKED**: Microsoft package and Playwright hosts refused                                          |
| Windows (any browser)         | **BLOCKED**: no Windows machine available; installing tools on the owner's machine is not authorised |
| macOS, Safari, iOS, Android   | **NOT TESTED**: no such machine available                                                            |

Requirements read from the code (not test results): module Worker, `import()` of blob URLs inside a Worker,
`FileReaderSync`, growable WASM memory up to 4 GiB, `crypto.subtle`. Safari's and mobile browsers' per-tab
memory limits are expected to be below the 2.0–2.3 GiB that demos within the gate need; this is untested.
