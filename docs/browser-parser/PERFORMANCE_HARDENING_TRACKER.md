# Browser Parser — performance, memory and equivalence hardening tracker

> This continues Draft PR #629. Always check the real Git state before trusting this file.

| Item                                                       | Value                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Branch                                                     | `feat/browser-parser-performance-hardening`                                                                                                                                                                                                                             |
| Base                                                       | PR #629 head `0e9223b6` (contains #612 `9b8fa650` and #604 `7bcad0bd`)                                                                                                                                                                                                  |
| Draft PR                                                   | **#630**, base `main`. Its own diff is `0e9223b6..HEAD`                                                                                                                                                                                                                 |
| PR #629 / #604 / #612                                      | untouched, Draft, not merged                                                                                                                                                                                                                                            |
| `main`                                                     | `f5e774a0`, not changed by this branch                                                                                                                                                                                                                                  |
| Production                                                 | untouched: no deploy, no publish, flag OFF. Railway was only **read** (owner-authorised, read-only): deployment `c372485e`, commit `4f7466e`, SUCCESS, 2026-11-25, and its build log (base image digest, Python 3.12.16, resolved packages). No variable value was read |
| Official parser `services/**`, Metrics Engine, `public/**` | not modified: `git diff 0e9223b6 -- services/ public/ src/lib/pipeline/metrics.ts` is empty                                                                                                                                                                             |
| Experimental artifact                                      | `scripts/browser-official/artifact/demoparser2-0.42.2/`, WASM `bf6e0d34…` (3,450,249 B), glue `b3e99c93…` (round 3). Two local builds byte-identical; provenance gate PASS                                                                                              |
| Machine                                                    | 2 vCPU, 7.8 GiB, Linux 6.18, Chrome for Testing 158 (headless), Node 22, Pyodide 314.0.8                                                                                                                                                                                |
| Raw evidence                                               | `docs/browser-parser/evidence/hardening_results.json` (round 2) and `evidence/hardening_round3.json` (round 3): counts, digests, timings, memory only; no player data                                                                                                   |

Correction to earlier text: `public/client-parser/demoparser2/0.42.2` is the P1.1 artifact of #604/#612. `main` ships only `0.42.0`. It is byte-identical to the merge base `395e11f0` and to #629. It is **not** "identical to main": that directory does not exist on `main`.

## Round 3 (2026-12-12)

See **`H10_MEMORY_CONTROL_AND_EXACT_REFERENCE.md`** for the exact production environment, the re-verified equivalence on the final code, the instance-policy A/B, the heap cap, the 128 MiB explanation and the compatibility matrix. Sections below that mention the approximate reference (`/tmp/bp/prodref`) or the artifact `f7f290af` describe round 2.

## Status of the nine priorities

| #   | Priority                 | Status                          | Short reason                                                                                                                                                                                                                                                                                                                                                                                           |
| --- | ------------------------ | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Memory                   | **PARTIAL**                     | Round 3: hard cap on the Python heap (Pyodide `getHeapMax` patch, pinned) closes the unbounded post-call growth: 512 MiB budget now fails closed instead of completing. Instance policy `bounded` (default) chosen by Chrome A/B; `reuse` measured and **refuted** (+40 to +825 MiB). Peak still dominated by the official algorithm's Python objects. See `H10_MEMORY_CONTROL_AND_EXACT_REFERENCE.md` |
| 2   | Streaming                | **PARTIAL**                     | Real streaming of the **input** (8 MiB window, demo never whole in WASM memory, cancellable inside a call). The **output** grows with the demo, because the official code holds every row: proven, not fixable without changing the official parser                                                                                                                                                    |
| 3   | Production reference     | **PASS (lab)**                  | Exact production environment proven from the Railway build log (base digest, Python 3.12.16, numpy 2.5.5, polars 2.2.0, …). Exact reference rebuilt: 6/6 real demos EQUIVALENT, 5/5 corrupt same failure, 1 fixture EQUIVALENT. The image itself was not run (glibc/compiler differ)                                                                                                                   |
| 4   | Typed arrays (GPF1)      | **PASS**                        | Versioned, validated contract. Audits are byte- and sign-exact against JSON on real demos                                                                                                                                                                                                                                                                                                              |
| 5   | Firefox / Edge / Windows | **BLOCKED** (Chrome/Linux PASS) | Mozilla, Microsoft and Playwright download hosts refused by the network policy (re-checked in round 3); no Windows/macOS/mobile machine                                                                                                                                                                                                                                                                |
| 6   | Corpus                   | **PARTIAL**                     | 6 real demos (5 maps, 3 sources, 60–416 MB) + 6 problematic fixtures. No other builds or game modes available locally                                                                                                                                                                                                                                                                                  |
| 7   | cache112 `players = 0`   | **PASS**                        | Root cause proven: an official design gap. Fix proposed, not implemented (`H7_CACHE112_PLAYERS_ZERO.md`)                                                                                                                                                                                                                                                                                               |
| 8   | Provenance CI            | **PASS**                        | New gate in CI: two rebuilds, pins, separation. PASS on PR #630                                                                                                                                                                                                                                                                                                                                        |
| 9   | Contract integration     | **PARTIAL**                     | Same validators and the same canonical/integrity/metrics results as the reference (5/5 comparable demos). The production identity lock always refuses browser results, by design. No real persistence was performed                                                                                                                                                                                    |

## Commits

| Commit     | Content                                                                                              |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `b9313168` | GPF1, batching, streaming input, budget, lab instrumentation                                         |
| `a60b716e` | Independent-review fixes, final artifact, CI gate, contract adapter, docs                            |
| `8df65d62` | Tracker, evidence summary, lab GC hook, final docs                                                   |
| (round 3)  | Column release in encoding, instance policies, Pyodide heap cap, exact production reference, H10 doc |

---

## P1 — Memory

### Method (each category measured separately)

| Category                        | How it is measured                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Renderer RSS / total Chrome RSS | `/proc/<pid>/status VmRSS` of every process of the run profile, sampled every 100 ms (`chrome-driver.mjs`)                                                          |
| Worker / page JS heap           | CDP `Runtime.getHeapUsage` (usedSize; excludes WASM and ArrayBuffer backing stores, which appear as `backingStorageSize`), sampled every 250 ms over a flat session |
| Pyodide (Python) heap           | `HEAP8.length`: the high-water mark, never shrinks. Read at each stage (`STAGE.memory`), each bridge call (before/after) and each runner probe                      |
| demoparser2 WASM instance       | `memory.buffer.byteLength` of the call's fresh instance                                                                                                             |
| Python allocations              | `tracemalloc` (profile runs only): live and peak per stage and per API call, split into "official code between calls" and "call + decode"                           |
| Release                         | RSS 10 s after the run settles (with a page GC)                                                                                                                     |

### Where the memory goes (test60, binary + streaming, `profile` run)

| Python allocations                                                   | Peak                                                             |
| -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Official code between API calls (building records/dicts from frames) | **522 MiB** (JSON path: 559 MiB)                                 |
| Inside one API call + frame decode                                   | **191 MiB** (JSON path: 257 MiB; grenades decode 109 vs 197 MiB) |
| Live after `parse_demo_file`                                         | 163 MiB                                                          |

cache112: 219 MiB (official, between calls) vs 196 MiB (call + decode). The JSON path gives 275 / 252 MiB.

**Root causes, in order of size:**

1. The official parser converts every frame to Python dict records and keeps all event, tick, grenade and audit rows at once. This is the same on the server (CPython maxrss 1.56 GiB for cache112).
2. The Pyodide heap never shrinks, so every transient peak becomes permanent.
3. Dead demoparser2 instances (up to 0.98 GiB each) are freed only at the engine's next GC (see the GC experiment below).
4. Before this work, the JSON transport held 3–4 extra copies of every frame (JS object graph, JSON UTF-16 string, Python lists).

### Fixes

- **GPF1** (P4).
- **Batching**: 46 → 1 passes for the events.
- **Streaming input**: the demo is never copied in.
- **Exact pre-sizing** of the GPF1 buffer, with the other outputs freed before encoding.
- **No deep copy** in digests mode.
- **Memory budget**: checked at every call start and end, and at every 8 MiB window read inside a call.

### Real Chrome 158, before → after (same machine, same code base, A/B on transport + input)

| Demo                            | Mode                | Wall        | Run stage   | Peak renderer | Peak total    | Pyodide heap (end) | Worker JS heap (peak) | Largest WASM instance | Renderer 10 s after |
| ------------------------------- | ------------------- | ----------- | ----------- | ------------- | ------------- | ------------------ | --------------------- | --------------------- | ------------------- |
| test60 (60.6 MB)                | JSON + preload      | 99.3 s      | 90.9 s      | 1,470 MiB     | 2,091 MiB     | 794 MiB            | 171 MiB               | 224 MiB               | 216 MiB             |
| test60                          | **binary + stream** | **54.2 s**  | **45.0 s**  | **1,295 MiB** | **1,915 MiB** | **702 MiB**        | **22 MiB**            | **207 MiB**           | 224 MiB             |
| cache112 (112.2 MB)             | JSON + preload      | 154.2 s     | 144.0 s     | 1,769 MiB     | 2,415 MiB     | 1,087 MiB          | 228 MiB               | 287 MiB               | 230 MiB             |
| cache112                        | **binary + stream** | **56.1 s**  | **46.8 s**  | **1,627 MiB** | **2,270 MiB** | **762 MiB**        | **20 MiB**            | **232 MiB**           | 221 MiB             |
| nuke415 (415.8 MB, lab limit)   | JSON + preload      | 529.3 s     | 513.6 s     | 5,263 MiB     | 5,920 MiB     | 2,722 MiB          | 537 MiB               | 1,209 MiB             | 241 MiB             |
| nuke415                         | **binary + stream** | **247.2 s** | **230.6 s** | **4,653 MiB** | **5,282 MiB** | **2,083 MiB**      | **20 MiB**            | **979 MiB**           | 220 MiB             |
| faceit266 (266.5 MB, lab limit) | binary + stream     | 170.2 s     | 157.1 s     | 3,415 MiB     | 4,050 MiB     | 1,485 MiB          | 17 MiB                | 733 MiB               | 225 MiB             |

Historical baseline from #629 (old code), for reference: faceit266 356 s / 3,211 MiB; nuke415 479 s / 4,355 MiB, in HOT mode. The JSON + preload rows above were re-measured on the current code base.

### GC experiment (lab only: Chrome `--expose-gc`, `?gc=1` forces a GC after every bridge call)

| Demo      | Peak renderer, normal | Peak renderer, GC after each call | Difference   |
| --------- | --------------------- | --------------------------------- | ------------ |
| cache112  | 1,627 MiB             | 1,392 MiB                         | **−235 MiB** |
| faceit266 | 3,415 MiB             | 3,058 MiB                         | **−357 MiB** |
| nuke415   | 4,653 MiB             | 4,112 MiB                         | **−541 MiB** |

The Worker's `backingStorageSize` timeline confirms the cause. On nuke415 it stays at 2,385 MiB while the Python heap is 1,163 MiB: dead instances' memories are still resident until the engine collects them.

Products cannot call `gc()`. The next step is a deterministic release:

- one instance reused per run, with the budget applied to its high-water mark; or
- WASM calls in a short-lived sub-worker (needs SharedArrayBuffer and cross-origin isolation for a synchronous bridge).

### Memory budget in real Chrome

| Run                                     | Result                                                                                                                                          | Meaning                                                                                                                                                                                                 |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| nuke415 with the default budget (2 GiB) | `CLIENT_WASM_MEMORY_FAILURE` at 246 s, renderer back to 228 MiB                                                                                 | Fails closed instead of exhausting the tab                                                                                                                                                              |
| cache112 with a 512 MiB budget          | **completed** (Python heap 268–322 MiB at the call boundaries; it reached 762 MiB only afterwards, in official Python code with no bridge call) | **Limitation, proven**: Python growth after the last bridge call is not bounded by the budget. Next step: cap the Pyodide memory (`maximum`) or an interrupt buffer, both of which need runtime changes |

### 128 MiB gate and H.2

- `CLIENT_DEMO_MAX_BYTES = 134,217,728` is unchanged. Demos above it run only in the lab bundle (`LAB_RAISE_LIMIT=1`), never in the repository constant.
- The 128 MiB gate limits the **demo file size**, not memory. For demos within it, measured totals are 1.9–2.3 GiB of Chrome RSS, of which the renderer is 1.3–1.6 GiB.

---

## P2 — Streaming

### Architecture

- **Rust core**, append-only patch in `scripts/client-parser/stream_core/`:
  - `DemoReader` keeps one window (`P3_STREAM_BLOCK` = 8 MiB; it grows only to fit the largest frame, measured ≤ 70 KiB) and refills it from a `DemoSource`.
  - `FirstPassParser::parse_demo_stream`, `SecondPassParser::start_stream` and `Parser::parse_demo_stream` repeat the upstream loops with the same bound, EOF and error rules. The multi-threaded second pass runs one chunk parser per fullpacket in offset order (what rayon does on wasm32).
  - Base files are pinned by SHA-256. The independent review checked equivalence line by line.
- **Exports**: every export also exists as `<name>Stream(source, …)`, where `source = { size, read(offset, length) }`. The bridge reads 8 MiB blocks with `FileReaderSync` in the Worker or `fd` in Node.
- **Backpressure** (pull model): the synchronous bridge has exactly one call in flight and nothing queued. Explicit limits:

| Limit                     | Value                                            |
| ------------------------- | ------------------------------------------------ |
| Frames in flight          | 1                                                |
| Pending frames            | 0                                                |
| Batched events per call   | ≤ 1,024                                          |
| Result per call           | ≤ 512 MiB                                        |
| Input window              | 8 MiB                                            |
| Batched event frames held | until the next non-event API call                |
| Worker → page messages    | STAGE (≤ 8 per run) and one RESULT (HOT ≤ 8 MiB) |

- **Cancellation**:
  - checked at every 8 MiB window read inside a call (a cancelled read makes the call fail as "cancelled" even where the core would treat missing bytes as end of file);
  - checked before every call;
  - the Worker is terminated;
  - timers and listeners are removed.
- **Read failures**: a failed host read is sticky (`io` → `HostReadFailure`, a BaseException), so it can never turn into "this stream has no data".

### Evidence

**The demo never enters WASM memory.** Every streaming call reports a resident window of 8 MiB. Event-pass instances are 37–49 MiB for test60/cache112, against 82–143 MiB with preload. On all demos they are 37–320 MiB and do **not** follow demo size: nuke415 (416 MB) gives 81 MiB, mirage390 gives 320 MiB.

**The peak call is set by the output, not the input.** Grenades/ticks instances: test60 203 MiB, cache112 232 MiB (preload: 220/287), faceit266 708, demo2_362 772, mirage390 1,171, nuke415 978 MiB.

**Total memory still grows with the demo.** The Pyodide heap reaches 703 MiB (60 MB demo) up to 2.5–3.0 GiB (390–416 MB demos). The official algorithm keeps every row as Python objects (P1). Constant total memory would require a streaming version of `parse_demo_file` and the official RAW/HOT builders: changes to the official parser, so only a proposal here.

**Real Chrome cancellation then reprocessing in the same page** (cache112):

| Cancel at               | Result             | Second run | Renderer 10 s later |
| ----------------------- | ------------------ | ---------- | ------------------- |
| 1.5 s (runtime loading) | `CLIENT_CANCELLED` | completed  | 216 MiB             |
| 6 s                     | `CLIENT_CANCELLED` | completed  | 230 MiB             |
| 20 s                    | `CLIENT_CANCELLED` | completed  | 224 MiB             |
| 50 s                    | `CLIENT_CANCELLED` | completed  | 221 MiB             |

**Unit tests with the real WASM:**

- stream equals preload (replies byte-identical);
- reads stay within the file and ≤ 8 MiB;
- cancel inside a call → "cancelled";
- short or throwing read → sticky "io";
- budget inside a call → "memory".

---

## P3 — Production reference

### What was established

| Item                                              | Value                                                                                                                                    | Source                                                                                          |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Current deployment                                | `c372485e-b6b4-4209-8c6b-c4d16678b52d`, commit `4f7466e`, SUCCESS, 2026-11-25 (read-only listing)                                        | Railway MCP `list-deployments`                                                                  |
| Code                                              | parser, adapter, raw_evidence, hot_payload, app.py, requirements.txt and the Dockerfile are identical between `4f7466ec` and this branch | `git rev-parse`, by the read-only investigator                                                  |
| Dockerfile                                        | `python:3.12-slim` (floating tag, no digest), installs `requirements.txt`                                                                | —                                                                                               |
| Pinned in requirements                            | fastapi 0.115.6, uvicorn 0.34.0, httpx 0.28.1, demoparser2 0.42.2; pandas/numpy/polars/pyarrow unpinned                                  | `requirements.txt`                                                                              |
| Resolved versions recorded from production builds | pandas 3.1.1, numpy 2.5.4, polars 2.1.0, **pyarrow 26.0.1**, Python 3.12.14                                                              | `docs/reference/r5_8_24/25/spec.json`, `docs/release-gates/H3-R-CONTROLLED-RUNTIME-EVIDENCE.md` |
| Image digest, build log of `c372485e`             | **BLOCKED**: reading build logs was refused by auto mode; no published image (workflows only `docker build` locally)                     | —                                                                                               |

### Reference used

`/tmp/bp/prodref`: CPython 3.12.3 (production records 3.12.14) with exactly those packages. Same official modules, same runner, `MIRROR_MODULE_PATH=1`.

**This is a reconstruction, not the real image.** Known gaps: the Python patch version, and unpinned transitive packages.

### Comparisons

Method: digest tree (canonical JSON SHA-256 per subtree, depth 4, covering parse output and prepared RAW evidence) plus the full HOT, compared leaf by leaf.

| Demo      | Bytes       | Map / source              | Node, final artifact            | Chrome 158, final        |
| --------- | ----------- | ------------------------- | ------------------------------- | ------------------------ |
| test60    | 60,601,900  | public upstream test demo | **EQUIVALENT** (214,575 leaves) | **EQUIVALENT** (214,575) |
| cache112  | 112,183,291 | de_cache, GamersClub GOTV | **EQUIVALENT** (188,810)        | **EQUIVALENT** (188,810) |
| faceit266 | 266,523,128 | de_mirage, FACEIT         | **EQUIVALENT** (216,496)        | — (memory run only)      |
| demo2_362 | 362,213,168 | owner demo                | **EQUIVALENT** (225,469)        | —                        |
| mirage390 | 390,819,015 | de_mirage, owner          | **EQUIVALENT** (248,746)        | —                        |
| nuke415   | 415,821,339 | de_nuke, pro match        | **EQUIVALENT** (217,799)        | — (memory run only)      |

- 0 semantic and 0 environment differences in every case. pandas 3.0.2 (Pyodide) vs 3.1.1 + pyarrow (reference) made no difference to any compared leaf.
- The comparison classification is now EQUIVALENT / DIFFERENT / NOT_COMPARABLE / FAILED. Two failed runs are never EQUIVALENT.

### Audits on the final WASM

`TRANSPORT=audit`, streaming. Each frame is decoded as binary and as JSON, compared exactly (values, dtypes, column order and float sign bit). Every batched frame is also compared with its own individual call.

| Demo     | Batched event frames | Frame calls | Result                                                           |
| -------- | -------------------- | ----------- | ---------------------------------------------------------------- |
| test60   | 47                   | 54          | 0 differences, run ok, full pipeline EQUIVALENT vs the reference |
| cache112 | 46                   | 50          | same                                                             |

---

## P4 — GPF1 typed-array transport

See `H4_GPF1_BINARY_TRANSPORT.md`: contract v1, layout, validation, semantics, tests.

Node A/B on the same code:

| Demo     | Mode           | Wall    | WASM time | Calls | Peak RSS  |
| -------- | -------------- | ------- | --------- | ----- | --------- |
| test60   | JSON           | 115.6 s | 62.4 s    | 58    | 1,306 MiB |
| test60   | binary + batch | 65.5 s  | 15.5 s    | 14    | 1,151 MiB |
| cache112 | JSON           | 218.6 s | 164.4 s   | 54    | 1,615 MiB |
| cache112 | binary + batch | 83.0 s  | 32.8 s    | 11    | 1,086 MiB |

The Worker JS heap peak in Chrome drops from 171–537 MiB to 17–22 MiB.

The JSON path is kept as:

- a fallback (`GPU1`: stickers, input history and subtick columns);
- `transport=json`;
- `audit` mode.

---

## P5 — Browsers

| OS                                    | Browser            | Version      | Result                                                                                                                                                  |
| ------------------------------------- | ------------------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux (Ubuntu 24.04, 2 vCPU, 7.8 GiB) | Chrome for Testing | 158 headless | **PASS**: equivalence (2 demos), memory, cancel/reprocess, budget, streaming, Worker/Pyodide/WASM loading                                               |
| Linux                                 | Firefox            | —            | **BLOCKED**: `ftp.mozilla.org`, `download.mozilla.org`, `packages.mozilla.org` refused by the network policy; Ubuntu's `firefox` package is a snap stub |
| Linux                                 | Edge               | —            | **BLOCKED**: `packages.microsoft.com` refused                                                                                                           |
| Windows (Chrome, Edge, Firefox)       | —                  | —            | **BLOCKED**: no Windows machine here, and installing tools on the owner's Windows is not authorized                                                     |
| macOS / Safari / mobile               | —                  | —            | **NOT TESTED**                                                                                                                                          |

These are the API requirements, from the code; they are not test results on other browsers:

- module Worker;
- `import()` of blob URLs in a Worker;
- `FileReaderSync`;
- growable WASM memory up to 4 GiB;
- `crypto.subtle`.

With 8 GiB machines, demos within the 128 MiB gate need about 2.3 GiB of browser RSS in Chrome.

---

## P6 — Corpus and validation matrix

| Fixture     | Bytes       | Origin                    | Browser                  | Reference          | Comparison                    | Wall (Node, final) |
| ----------- | ----------- | ------------------------- | ------------------------ | ------------------ | ----------------------------- | ------------------ |
| test60      | 60,601,900  | public (upstream repo)    | ok                       | ok                 | EQUIVALENT                    | 67.2 s             |
| cache112    | 112,183,291 | owner upload (GamersClub) | ok, players 0 (official) | ok, players 0      | EQUIVALENT                    | 72.3 s             |
| faceit266   | 266,523,128 | owner upload (FACEIT)     | ok                       | ok                 | EQUIVALENT                    | 221.3 s            |
| demo2_362   | 362,213,168 | owner upload              | ok                       | ok                 | EQUIVALENT                    | 263.9 s            |
| mirage390   | 390,819,015 | owner upload              | ok                       | ok                 | EQUIVALENT                    | 332.6 s            |
| nuke415     | 415,821,339 | owner upload (pro match)  | ok                       | ok                 | EQUIVALENT                    | 330.9 s            |
| trunc50     | 30,300,950  | test60 cut at 50 %        | CorruptedDemoError       | CorruptedDemoError | NOT_COMPARABLE (same failure) | —                  |
| trunc90     | 54,541,710  | test60 cut at 90 %        | CorruptedDemoError       | CorruptedDemoError | NOT_COMPARABLE (same failure) | —                  |
| zero4k_at40 | 60,601,900  | 4 KiB zeroed at 40 %      | CorruptedDemoError       | CorruptedDemoError | NOT_COMPARABLE (same failure) | —                  |
| bitflip64   | 60,601,900  | 64 random bytes flipped   | ok                       | ok                 | EQUIVALENT                    | —                  |
| header16    | 16          | first 16 bytes            | CorruptedDemoError       | CorruptedDemoError | NOT_COMPARABLE (same failure) | —                  |
| magic8      | 8           | magic only                | CorruptedDemoError       | CorruptedDemoError | NOT_COMPARABLE (same failure) | —                  |

Not available locally (no demos requested from the owner):

- other CS2 builds;
- game modes other than competitive 5v5;
- more than 10 players;
- demos with unusual rounds.

---

## P7 — cache112

See `H7_CACHE112_PLAYERS_ZERO.md`. The cause is the official single source of identity (`parse_player_info` ← `EndOfMatchAllPlayersData`), which is absent from this GOTV recording. The browser reproduces it. A fix is proposed for the official parser and needs the owner's authorization.

## P8 — Provenance CI

`.github/workflows/browser-official-wasm-provenance.yml` runs on any PR touching the parser scripts, artifact or pins. It:

- builds the browser-official variant twice;
- runs `verify_experimental_artifact.py`, which checks:
  - reuse of the P1.1 verifier on the experimental directory (byte identity, upstream tag/commit, toolchain);
  - the manifest variant and the patch source SHA-256 of `p3_official_frames.rs` and `stream_core/*.rs` against this checkout;
  - TypeScript pins;
  - separation: the production artifact has different bytes, none of the experimental exports, and is not a browser-official manifest; no experimental WASM under `public/`.

Results:

- **PR #630: PASS** ("Rebuild experimental browser-official WASM and verify provenance and separation").
- The existing production gate (`p11`) also PASS, and is not relaxed.
- A local negative test (one edited stream source) gives FAIL `manifest_stream_source_sha256`.

## P9 — Contract integration

The adapter is `scripts/browser-official/contractAdapter.ts` (lab and tests only). It runs, in order: `validateBrowserOfficialEnvelope` → `assertHotDemoPayload` → `hotToRawParserOutput` → `normalizeParserOutput` → `validateCanonicalMatch` → `demoToCanonicalBundle` / `applyServerPolicyV3` → `validateCanonicalBundle` → `evaluateMatchIntegrity` → `computeMetrics` (all players).

| Demo      | Production gate                    | Contract gate (declared identity override)     | Reference through the same validators | Canonical / integrity / metrics                                                                        |
| --------- | ---------------------------------- | ---------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| test60    | refused `PARSER_IDENTITY_MISMATCH` | PASS                                           | PASS                                  | **EQUIVALENT** (10 rounds, 2,050 events, 10 participants, metrics for 10)                              |
| faceit266 | refused                            | PASS                                           | PASS                                  | **EQUIVALENT** (23 / 5,073 / 10)                                                                       |
| demo2_362 | refused                            | PASS                                           | PASS                                  | **EQUIVALENT** (28 / 6,002 / 10)                                                                       |
| mirage390 | refused                            | PASS                                           | PASS                                  | **EQUIVALENT** (34 / 8,933 / 10)                                                                       |
| nuke415   | refused                            | PASS                                           | PASS                                  | **EQUIVALENT** (24 / 4,772 / 10; integrity `MATCH_LIFECYCLE_INCONSISTENT`, not eligible on both sides) |
| cache112  | refused                            | `VALIDATION_ERROR` at `validateCanonicalMatch` | the same error                        | NOT_COMPARABLE (same failure: no players, see P7)                                                      |

**Idempotency:**

- the same envelope given twice is detected as a duplicate and not re-validated;
- the key changes when the runner, shim, bridge, WASM, transport or input mode changes (unit tests and real runs);
- cancel → reprocess gives a complete second run.

**Gaps (never invented):**

- job/message/attempt/worker identity;
- real `upload_id` and user;
- the RAW artifact (id, manifest, root digest, chunks);
- the deployed server parser identity and attestation.

No persistence was performed.

---

## Tests and quality gates

| Gate                      | Result                                                     |
| ------------------------- | ---------------------------------------------------------- |
| `browser-official` vitest | 31/31                                                      |
| Shim (CPython)            | 29 tests, of which 4 are new for the review fixes; base 17 |
| `client-parser`           | 273/273                                                    |
| Contract adapter tests    | 4/4                                                        |
| H3E91 governance          | PASS                                                       |
| `tsc`, eslint, prettier   | clean                                                      |

Full suite, production build and seal: see the final report (the run from the final commit).

## Independent review (read-only agent, code + evidence)

| Finding                                                                       | Fix                                                                          |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| H1: host read failure became "no data"                                        | sticky `io` → `HostReadFailure`                                              |
| M1: streaming did not lower the peak call                                     | pre-sizing + free outputs; peak call now 203/232 vs 220/287 MiB with preload |
| M2: audit on an older WASM and blind to -0.0                                  | sign-bit check, batched-frame audit, re-run on the final WASM                |
| M3: JSON fallback preloaded the demo                                          | JSON `*Stream` exports                                                       |
| M4: budget only at call boundaries                                            | also inside calls; Python growth after the last call documented as a limit   |
| M5: false "identical to main" claim                                           | corrected                                                                    |
| L1                                                                            | `streamStats` cannot mask the error                                          |
| L3                                                                            | a failed batch falls back to individual calls                                |
| L4                                                                            | transport and input in the runner digest                                     |
| L5                                                                            | alignment comment corrected                                                  |
| L7                                                                            | runs filtered to `run-node`; PROFILE reset                                   |
| L2 (in-call cancel is a no-op in the Worker; terminate is what stops the run) | documented                                                                   |
| L6 (window grows to the largest frame)                                        | documented                                                                   |
| L8 (CI gate untracked at review time)                                         | now committed and green                                                      |

## Next steps

1. Release dead WASM instances deterministically: reuse one instance per run, or a sub-worker with SharedArrayBuffer (measured gain 235–541 MiB).
2. Bound Python memory between calls: Pyodide `maximum` or an interrupt buffer.
3. Official parser (needs authorization): streaming record building and the cache112 roster fallback.
4. Firefox, Edge and Windows on real 8 GiB machines, with network or host authorization.
5. A real production image digest or `pip freeze` from Railway (needs owner approval to read build logs).
