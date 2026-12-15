# P4 — Memory and streaming (measured; no fake streaming)

**Status: PARTIAL.** Memory is measured on real demos in Node and in real Chrome 158 (Linux). The 128 MiB gate is kept. True streaming (constant memory) is **not** implemented: this document shows why, what was done instead, and the path to it.

## 1. Gates kept

| Gate                                         | Where                                                     | State                                                                                                                                                   |
| -------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 128 MiB demo limit (`CLIENT_DEMO_MAX_BYTES`) | `browserOfficial.service.ts` (admission, before any read) | **unchanged**. Only the lab bundle `official-lab-large` raises it (`LAB_RAISE_LIMIT=1`), to measure larger demos; the repository constant never changes |
| H.2 gates (envelope runner, P2)              | `src/lib/client-parser/**`                                | untouched (client-parser suite 274/274 PASS)                                                                                                            |
| One heavy parse per page/tab                 | shared `acquireClientParseSlot`                           | reused; second run → `CLIENT_PARSER_BUSY` (unit test)                                                                                                   |
| HOT ≤ 8 MiB                                  | envelope                                                  | as the server                                                                                                                                           |
| Demo never in the JS heap as a whole         | bridge `preload`                                          | 8 MiB `FileReaderSync` blocks copied straight into the WASM input buffer                                                                                |

## 2. Method

- **Chrome:** `scripts/browser-official/lab/chrome-driver.mjs`. A fresh profile per run; every Chrome process of that profile sampled from Linux `/proc/<pid>/status` `VmRSS` every 100 ms. Reported: idle total, peak total, peak renderer (the dedicated Worker runs inside the renderer process), and — since this review — total/renderer 10 s after the run settles with a forced GC.
- **Node host:** `process.memoryUsage().rss` peak (`peakRssBytes`).
- **Per bridge call:** `wasmMemoryBytes` (the fresh instance's linear memory when the call ends), `preloadMs`, `durationMs`, `resultChars`.
- **CPython reference:** `ru_maxrss` of the child.
- Host: 2 vCPU, 7.8 GiB RAM, Linux 6.18. All runs strictly sequential (`flock`).

## 3. Results (real demos; names and players not reported)

### Real Chrome 158 (headless, Linux)

| Demo                                     | Bytes       | Mode    | Wall                      | Peak renderer     | Peak total        | Pyodide heap at end | Largest call (WASM memory)      |
| ---------------------------------------- | ----------- | ------- | ------------------------- | ----------------- | ----------------- | ------------------- | ------------------------------- |
| test60 (upstream public `test_demo.dem`) | 60,601,900  | digests | 109 s                     | 1,312 MiB         | 1,953 MiB         | 795 MiB             | grenades 218 MiB                |
| test60, HOT only, run 1 / 2              | 60,601,900  | HOT     | 87 s / 86 s               | 1,316 / 1,309 MiB | 1,935 / 1,928 MiB | —                   | —                               |
| cache112 (owner demo)                    | 112,183,291 | digests | 181 s                     | 1,805 MiB         | 2,427 MiB         | 1,088 MiB           | grenades 293 MiB, ticks 204 MiB |
| cache112, cancelled at 60 s              | 112,183,291 | HOT     | 60 s → `CLIENT_CANCELLED` | 908 MiB           | 1,527 MiB         | —                   | —                               |

See §6 for the repeat runs, the > 128 MiB lab demos and the release measurements.

### Node host (same browser code; Pyodide + the same WASM)

| Demo                            | Bytes       | Wall  | Peak RSS | Largest call (WASM memory) | CPython maxrss |
| ------------------------------- | ----------- | ----- | -------- | -------------------------- | -------------- |
| test60                          | 60,601,900  | ~93 s | ~1.5 GiB | —                          | —              |
| cache112                        | 112,183,291 | 162 s | 1.94 GiB | 287 MiB                    | 1,557 MiB      |
| faceit266 (lab only, > 128 MiB) | 266,523,128 | 447 s | 3.00 GiB | 847 MiB                    | 3,315 MiB      |
| demo2_362 (lab only)            | 362,213,168 | 637 s | 3.42 GiB | 979 MiB                    | 3,549 MiB      |

## 4. Where the memory goes (from the per-call log)

1. **Pyodide + numpy + pandas idle:** ≈ 790–830 MiB total Chrome RSS before the run (the browser itself is part of this).
2. **WASM, per call:** one fresh instance per call, freed after it. Input buffer = the demo (copied in 8 MiB blocks) + the parser's working set. Small event calls stay near demo size + 30–40 MiB; `parse_ticks` and `parse_grenades` peak at 2–3× the demo size.
3. **Pyodide heap:** the official parser keeps every DataFrame it needs (ticks, grenades, events) at the same time, as on the server. It grows to ≈ 0.8–1.1 GiB for 60–112 MB demos and does not shrink (Emscripten heaps only grow).
4. **Result transport:** frames cross the bridge as JSON text (up to 49 MB for grenades on cache112), then are decoded into pandas. This is a transient spike on top of 2 and 3.

The CPython server process uses the same order of memory (1.56 GiB for cache112; 3.3–3.5 GiB above 266 MB). **The browser cost is the official algorithm's cost, plus about 0.8 GiB of runtime.**

## 5. Streaming: what exists and what does not

| Item                                                                         | State                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Demo read in 8 MiB blocks, never a single JS `ArrayBuffer` of the whole file | **implemented** (bridge `preload`, unit test with 8 MB+ synthetic input)                                                                                                                                                                                                                      |
| WORKERFS mount for the official integrity check (reads by offset)            | **implemented**                                                                                                                                                                                                                                                                               |
| Fresh WASM instance per call (memory returned between calls)                 | **implemented**                                                                                                                                                                                                                                                                               |
| Constant-memory streaming of the parse                                       | **NOT implemented.** demoparser2 0.42.2 needs the whole demo in linear memory for every call (it mmaps on native), and the official parser holds all DataFrames together. Streaming would need a parser-core change and a different official algorithm, which this mission does not authorise |

**Next steps (feasible without touching the official code):**

1. Typed-array frame transport (numeric columns as `Float64Array`/`Int32Array` copied straight into numpy) instead of JSON text. This removes the step-4 spike and most of the decode time.
2. Free each call's JSON string before decoding the next (already per-call; measure after 1).
3. Lower the Worker's start memory by loading only the pandas modules the official code imports (needs a Pyodide package rebuild; measure first).

## 6. Additional runs (real Chrome 158; HOT only; idle total ≈ 788 MiB)

| Run                                       | Demo bytes  | Wall                      | Run stage | Peak renderer | Peak total | Pyodide heap at end | Renderer / total 10 s after settle (+GC) |
| ----------------------------------------- | ----------- | ------------------------- | --------- | ------------- | ---------- | ------------------- | ---------------------------------------- |
| hot_test60_r2                             | 60,601,900  | 86 s                      | 78 s      | 1,308 MiB     | 1,928 MiB  | 794 MiB             | 217 / 835 MiB                            |
| hot_test60_r3                             | 60,601,900  | 84 s                      | 76 s      | 1,497 MiB     | 2,118 MiB  | 794 MiB             | 217 / 835 MiB                            |
| hot_cache112_r1                           | 112,183,291 | 135 s                     | 127 s     | 1,801 MiB     | 2,423 MiB  | 1,086 MiB           | 216 / 834 MiB                            |
| hot_faceit266 (lab limit only)            | 266,523,128 | 356 s                     | 344 s     | 3,211 MiB     | 3,848 MiB  | 1,748 MiB           | 217 / 842 MiB                            |
| hot_nuke415 (lab limit only)              | 415,821,339 | 479 s                     | 464 s     | 4,355 MiB     | 4,989 MiB  | 2,330 MiB           | 219 / 841 MiB                            |
| final_chrome_test60 (final code, digests) | 60,601,900  | 113 s                     | 105 s     | 1,338 MiB     | 1,958 MiB  | —                   | 230 / 849 MiB                            |
| final_cancel_cache112 (cancel at 60 s)    | 112,183,291 | 60 s → `CLIENT_CANCELLED` | —         | 947 MiB       | 1,565 MiB  | —                   | **223 / 839 MiB**                        |

**Memory is returned after every run, including cancel:** 10 s after the Worker is terminated the renderer is back to ≈ 220 MiB and the total to idle + ≈ 50 MiB.

Above 128 MiB the peak grows to 3–4.4 GiB renderer; the 128 MiB gate stays the right production limit for 8 GiB machines.

## 7. Verdict

| Item                                       | Classification                                                                     |
| ------------------------------------------ | ---------------------------------------------------------------------------------- |
| Real memory measurement, Chrome and Node   | **PASS** (tested, real demos, real browser)                                        |
| 128 MiB gate                               | **PASS** (unchanged; unit test)                                                    |
| Demo never whole in the JS heap            | **PASS** (implemented, tested with synthetic input)                                |
| True streaming                             | **NOT IMPLEMENTED** (blocked by the parser core design; documented, no fake claim) |
| Memory released after run and after cancel | **PASS** (real Chrome, §6)                                                         |
