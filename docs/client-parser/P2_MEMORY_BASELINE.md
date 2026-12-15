# P2 — Memory baseline of the browser parser (P1.1 checkpoint)

Phase A of P2. Where the browser parser's memory goes, step by step, before any P2 change.

## 1. What was measured

**Code under test:** P1.1 checkpoint `63d461bb` (PR #604, draft). The WASM artifact is `7b56a1ef…`.

**Two laboratory bundles were built from that checkpoint**, with `scripts/client-parser/bench/vite.lab.config.mjs`:
- `lab-p11` keeps the product limit of 128 MiB;
- `lab-p11-large` raises `CLIENT_DEMO_MAX_BYTES` to 1 GiB **in the laboratory bundle only**. This is a build-time transform; the repository constant is never edited.

The POC refuses to run when `import.meta.env.PROD` is set, because it is dev-only. The laboratory bundle is therefore built in development mode, with minification still on.

**Host and browser:**

| Item | Value |
| --- | --- |
| Browser | Chrome for Testing 158.0.8127.107, headless, Playwright `launchPersistentContext` |
| Profile | Fresh profile per run, deleted afterwards |
| OS | Linux 6.18 (Ubuntu 24.04 userland) |
| CPU and RAM | 2 vCPU, 7.8 GiB RAM, no swap |

**Demos** (local, read-only; no new demo was downloaded):

| Demo | File | Bytes |
| --- | --- | --- |
| cache | `2026-11-13__0443__1__28291656__de_cache__team-compra__vs__team-gisele-sapeca.dem` | 112,183,291 |
| mirage | `demo-faceit-mirage.dem` | 266,523,128 |
| nuke | `NOVA-100-thieves-vs-imperial-nuke.dem` | 415,821,339 |

Mirage and nuke are above 128 MiB, so they ran only in the `-large` laboratory bundle. In the product-limit bundle mirage is refused with `CLIENT_DEMO_TOO_LARGE` (run `BASE_parse_mirage_prodreject_r1`).

**Runs:**
- Runs are strictly serial: one Chrome at a time, and nothing else runs on the host during a batch.
- 5 valid runs per demo. Median, minimum and maximum are all reported, never only the best run.

### 1.1 Instruments (kept separate, never added together)

| Instrument | What it is | Limitations |
| --- | --- | --- |
| **Renderer RSS** | `/proc/<pid>/status` VmRSS of the Chrome renderer process, sampled every 100 ms (`driver.mjs`). Dedicated Workers run inside the renderer process, so this includes the page, the coordinator Worker, step Workers, their JS heaps and their WASM linear memory. | RSS counts resident pages, including memory already freed but not yet returned to the OS (allocator caches). A 100 ms sampler can miss a spike shorter than 100 ms. |
| **Chrome total RSS** | Sum of the VmRSS of every process of the profile: browser, GPU, utility and renderers. | Includes processes unrelated to the parser (about 780 MiB at idle on this host). Shared pages are counted once per process. |
| **WASM linear memory** | `WebAssembly.Memory.buffer.byteLength` of each step's own instance, read after preload and after the call (`ClientStepPhases`). | Linear memory never shrinks, so after-call equals the call's high-water mark. It is reserved address space, not RSS. |
| **Parser page probe** | `a91MemoryProbe()`, exported by the artifact (A9.1 patch). Reports WASM pages at the start of the grenade call, after `parse_demo`, and after the output is built. | Only the grenade calls set these marks. |
| **Native heap** | A counting global allocator in a native, single-threaded build of the same parser source (`/tmp/p2/native`). | 64-bit pointers: `Option<String>` is 24 bytes natively against 12 in wasm32. Gives the order of magnitude, not WASM bytes. |

**Not used:**
- `performance.memory`: not available in Workers, and not a process measurement.
- `measureUserAgentSpecificMemory`: needs cross-origin isolation.

The Chrome DevTools heap snapshot was not used: it cannot attach to a headless Worker through Playwright. The per-phase WASM probe and RSS windows replace it.

## 2. Whole-parse baseline

Production path: `ClientParserService` → coordinator Worker → disposable step Workers. All memory values are in MiB.

| Demo | Valid runs | Renderer peak, median | Renderer peak, min–max | Chrome total peak, median | Wall time, median | Wall time, min–max |
| --- | --- | --- | --- | --- | --- | --- |
| cache | 5/5 | **794.6** | 742.2–826.8 | 1601.5 | 35.8 s | 34.1–39.2 s |
| mirage | 5/5 | **1421.2** | 1397.8–1541.8 | 2205.5 | 73.9 s | 70.6–76.2 s |
| nuke | 5/5 | **1921.1** | 1871.1–1970.7 | 2707.9 | 114.0 s | 106.2–121.6 s |

- Runs: `/tmp/p2/results/BASE_parse_{cache,mirage,nuke}_r1..5.json`.
- Every run had 6 step Workers created, 6 terminated and at most 1 at a time. No Worker was alive after settling.
- Each demo produced the same result digest in all 5 runs: cache `09efb4f7…`, mirage `91c4869d…`, nuke `278ae960…`.

These numbers agree with the P1.1 references (cache 770–801, mirage 1543, nuke 1915–2036 MiB). Times are a little longer here because the measured wall time includes SHA-256 hashing of the demo (9 s on nuke).

## 3. Memory by step and phase

These runs use the `steps` mode of the laboratory page:
- the same `executeClientParse()` call sequence and arguments;
- the real step Worker;
- the page acting as coordinator, so each phase can be timed.

They ran on the instrumented bundle with the two P2 changes switched off (`LAB_DISABLE=byob,compact`). That is P1.1 behaviour plus timestamps.

Runs: `STEPS_baseinstr_{demo}_r1` and `r2`; the r2 values matched r1 within about 50 MiB.

Columns:
- **WASM after call** is linear memory.
- **RSS** columns are renderer RSS peaks inside each phase window.

### nuke (415,821,339 bytes)

| Call | Duration | WASM after preload | WASM after call | Parser probe: after parse / after output | RSS: preload | RSS: call | RSS: summary |
| --- | --- | --- | --- | --- | --- | --- | --- |
| parseHeader | 0.0 s | 405 | 406 | — | 663 | — | — |
| listGameEvents | 1.3 s | 405 | 426 | — | 619 | 637 | — |
| listUpdatedFields | 61.2 s | 405 | 411 | — | 720 | 591 | — |
| parseEvents | 7.7 s | 405 | 469 | — | 684 | 719 | — |
| parseTicks | 7.3 s | 405 | 411 | — | 982 | 859 | — |
| **parseGrenadesColumns** | 12.7 s | 405 | **943** | **854 / 943** | 997 | **1420** | **1923** |

### mirage (266,523,128 bytes)

| Call | Duration | WASM after call | Parser probe | RSS: call | RSS: summary |
| --- | --- | --- | --- | --- | --- |
| listUpdatedFields | 44.5 s | 306 | — | 532 | — |
| parseEvents | 4.9 s | 348 | — | 623 | — |
| **parseGrenadesColumns** | 10.9 s | **582** | 523 / 582 | 1045 | **1422** |

### cache (112,183,291 bytes)

| Call | Duration | WASM after call | Parser probe | RSS: call | RSS: summary |
| --- | --- | --- | --- | --- | --- |
| listUpdatedFields | 17.3 s | 126 | — | 327 | — |
| **parseGrenadesColumns** | 3.2 s | **250** | 239 / 250 | 643 | **793** |

The complete tables are produced by `scripts/client-parser/bench/phases.py`. Normalization (the column-table summary and digest) is the "summary" window. The digest of the other calls is computed in the coordinator after the transfer, and is small.

## 4. The largest consumer: the grenade call

The renderer peak of every demo falls inside `parseGrenadesColumns`, in two stages. The figures below are for nuke.

**Inside WASM (402 MiB of the 943 MiB):**
- Demo bytes: 405 MiB.
- `parse_demo` adds 449 MiB, the WASM high-water at 854 MiB. The grenade table has 3,088,998 rows × 8 columns, stored as `Vec<Option<Variant>>` columns. `grenade_type` and `name` are one heap `String` per row.
- Serialization adds another 89 MiB, ending at 943 MiB. `OutputSerdeHelperStruct::serialize` first builds a `Vec<Option<String>>` copy of the u64 `steamid` column, one string per row.

**Outside WASM, in the renderer:**
- `serde_wasm_bindgen` turns the table into one JS value per cell: about 24.7 M values, strings included.
- The renderer then goes from about 1000 to 1420 MiB during the call.
- The digest pass over those JS arrays (in 65,536-row batches) pushes it to 1923 MiB. That pass takes 9.1 s.

**Native check of the parse alone** (same parser source, single-threaded, counting allocator; nuke):
- Heap high-water over the demo bytes: 476.5 MiB.
- Live after the parse: 471.7 MiB, almost all of it the grenade table.
- This is the 64-bit equivalent of the 449 MiB WASM growth.

**Other calls are small.** No other call grows WASM by more than 64 MiB over the demo bytes.

**listUpdatedFields is the largest time cost** (17–61 s), not a memory cost: WASM grows by only 6 MiB. Phase C (optimization report) shows why.

**Preload garbage.**
- Each call reads the whole demo again into its own instance, in 8 MiB blocks.
- With `Blob.slice().arrayBuffer()` that is about 50 fresh 8 MiB ArrayBuffers per call on nuke.
- RSS around the preload windows rose from 663 to 997 MiB across the steps, with the WASM part constant at 405 MiB.

## 5. WASM, renderer and browser are different quantities

| Quantity | nuke, grenade call | Meaning |
| --- | --- | --- |
| WASM linear memory | 943 MiB | Address space of one step's instance. Grows, never shrinks. Released only when the step Worker terminates. |
| Renderer RSS peak | 1923 MiB | WASM pages actually touched, plus every JS heap in the renderer (page, coordinator, step Worker), plus allocator caches. |
| Chrome total RSS peak | 2708 MiB (median) | Renderer, plus browser, GPU and utility processes (about 780 MiB at idle). |

The renderer peak is what an out-of-memory kill sees first, so it is the primary metric. The other two are reported next to it and never added to it.

## 6. Baseline conclusion

- The peak of the heaviest operation comes from the grenade table existing twice at the same time: once in WASM and once as millions of JS values. On top of that sits a digest pass over the JS copy.
- The demo bytes (405 MiB on nuke) must stay in WASM for the whole parse, because the parser needs one contiguous `&[u8]` (Phase D).
- `listUpdatedFields` dominates time (54 % of the nuke wall time) but not memory.
