# P2 — Benchmark results (Phase H)

Same host, browser, driver, instrument, demos and flow for every variant.
- **Host:** Linux 6.18, 2 vCPU, 7.8 GiB RAM, no swap.
- **Browser:** Chrome for Testing 158.0.8127.107, headless.
- **Driver:** `scripts/client-parser/bench/driver.mjs`, which samples `/proc` RSS every 100 ms.

All memory values are MiB (2^20) of RSS unless the row says WASM. Instruments are described in `P2_MEMORY_BASELINE.md` §1.1.

## 1. Variants

| # | Variant | Code | WASM artifact | Laboratory bundle |
| --- | --- | --- | --- | --- |
| 1 | **Baseline P1.1** | `63d461bb` (PR #604) | `7b56a1ef…` | `lab-p11` / `lab-p11-large` |
| 2 | **Best experimental** (B1 compact transport + B2 reusable read buffer, no core patch) | P2 branch before the core patch | `dd9b0c29…` | `lab-p2-large` |
| 2a | B1 only (compact transport, Blob.slice reading) | same, `LAB_DISABLE=byob` | `dd9b0c29…` | `lab-e2only-large` |
| 2b | B2 only (reusable read buffer, per-cell transport) | same, `LAB_DISABLE=compact` | `dd9b0c29…` | `lab-e1only-large` |
| 3 | **Final P2** (B1 + B2 + C1 core memoization) | P2 branch | `871bf062…` | `lab-final` / `lab-final-large` |

How the bundles were built:
- `-large` bundles raise the input limit to 1 GiB **in the laboratory build only**, so mirage (266 MB) and nuke (416 MB) can be measured.
- Bundles without `-large` keep 128 MiB. With it, mirage is refused with `CLIENT_DEMO_TOO_LARGE` in both P1.1 (`BASE_parse_mirage_prodreject_r1`) and P2 (`FIN_p2_mirage_prodreject_r1`).
- The 1 and 3 comparison ran **interleaved**: baseline run, then P2 run, alternating five times per demo (`/tmp/p2/final.sh`). Slow drift of the shared host therefore affects both variants equally.

## 2. Final comparison (variant 1 vs variant 3), 5 valid runs each

### Renderer peak (primary metric)

| Demo | P1.1 median (min–max) | P2 median (min–max) | Median reduction | Worst-case reduction |
| --- | --- | --- | --- | --- |
| cache 112 MB | 793.1 (744.5–825.0) | **612.7** (592.2–623.0) | **−22.7 %** | −24.5 % |
| mirage 267 MB | 1426.2 (1423.7–1710.6) | **953.7** (833.4–1115.9) | **−33.1 %** | −34.8 % |
| nuke 416 MB | 1920.2 (1870.4–1927.6) | **1203.2** (1192.2–1333.6) | **−37.3 %** | −30.8 % |

### Other metrics

| Metric | Demo | P1.1 | P2 |
| --- | --- | --- | --- |
| Chrome total peak, median | cache / mirage / nuke | 1584.9 / 2205.9 / 2700.6 | 1419.2 / 1732.0 / 1983.6 |
| WASM peak (`usedBytes`, max of steps) | cache / mirage / nuke | 262,930,432 / 610,271,232 / 988,872,704 B | 250,609,664 / 549,322,752 / 895,680,512 B |
| Total time, median (min–max) | cache | 36.5 s (33.5–39.4) | **19.6 s** (18.3–20.3) |
| Total time, median (min–max) | mirage | 77.0 s (74.3–78.5) | **41.3 s** (40.1–44.7) |
| Total time, median (min–max) | nuke | 116.8 s (111.4–122.9) | **61.4 s** (58.5–67.3) |
| `listUpdatedFields`, median | cache / mirage / nuke | 19.4 / 38.6 / 59.3 s | **3.8 / 7.4 / 11.8 s** |
| `parseGrenadesColumns` call, median | cache / mirage / nuke | 3.9 / 8.6 / 13.6 s | 3.1 / 6.3 / 9.8 s |
| Result size (`performance.resultBytes`) | nuke | 381,221–381,231 B | 381,219–381,258 B (same) |
| Settled Chrome total 5 s after the end, median | cache / mirage / nuke | 1165.4 / 1254.4 / 1325.6 | 1079.7 / 1000.0 / 1004.5 |
| Step Workers created / terminated / max at once | all | 6 / 6 / 1 | 6 / 6 / 1 |
| Workers alive after settling | all | 0 | 0 |
| Buffers of the whole demo alive at once | all | 1 (in WASM) | 1 (in WASM) |
| Read buffers per preload | nuke | ~50 fresh 8 MiB ArrayBuffers | 1 reused 8 MiB buffer |
| OOM / page crash / timeout | all | 0 / 0 / 0 | 0 / 0 / 0 |

- Total time includes SHA-256 hashing of the demo: 9–10 s on nuke for both variants.
- The WASM peak of P2 mirage varied by one 64 KiB page between runs: 549,322,752 vs 549,257,216 B.

**Results are the same on every run:**
- the server validator accepted the result;
- `updatedFieldInventory` has 980 / 984 / 985 names;
- the grenade digest is the same in both variants: cache `4f9f1d00…`, mirage `a3dba3b6…`, nuke `f55a4a36…`.

## 3. Heaviest operation (the grenade call) — per-phase view

These are `steps`-mode runs on nuke, from `phases.py`:
- P1.1 behaviour: `STEPS_baseinstr_nuke_r1`;
- best experimental: `STEPS_p2_nuke_r1`.

| Measure | P1.1 behaviour | P2 compact |
| --- | --- | --- |
| WASM after parse (probe) | 854 MiB | 854 MiB |
| WASM after building the output (probe) | 943 MiB | **854 MiB** (no growth) |
| Renderer RSS peak during the call | 1420 | **1060** |
| Renderer RSS peak during the summary and digest | 1923 | **1180** |
| Summary time | 9.1 s | 8.8 s |

For this operation:
- the renderer peak fell from 1923 to 1180 MiB, **−38.6 %**;
- WASM linear memory fell from 943 to 854 MiB, −9.4 %.

## 4. Separate experiments (nuke, 5 runs each, not interleaved)

| Variant | Renderer peak median (min–max) | Total time median (min–max) | Grenade call | `listUpdatedFields` |
| --- | --- | --- | --- | --- |
| 1 P1.1 (`BASE_parse_nuke`) | 1921.1 (1871.1–1970.7) | 114.0 s (106.2–121.6) | 12.9 s | 57.0 s |
| 2b B2 only, reusable read buffer | 1881.4 (1879.7–2018.4) | 113.5 s (110.5–116.2) | 13.1 s | 60.2 s |
| 2a B1 only, compact transport | 1189.3 (1183.2–1311.1) | 124.8 s (116.4–129.3) | 11.3 s | 66.3 s |
| 2 best experimental, B1 + B2 | 1186.6 (1177.9–1377.4) | 119.0 s (108.1–129.9) | 10.8 s | 67.4 s |
| 3 final P2, B1 + B2 + C1 (interleaved run) | 1203.2 (1192.2–1333.6) | 61.4 s (58.5–67.3) | 9.8 s | 11.8 s |

**Reading:**
- **B1 carries the whole peak reduction.**
- **B2 does not change the peak.** It lowers the preload windows: nuke `parseHeader` preload went from 663 to 548 MiB, and cache from 269 to 194 MiB (`phases.py`). It is kept because it removes about 50 short-lived 8 MiB buffers per call at no cost.
- **C1 carries the whole time reduction.**
- **2 vs 2a/2b timing.** The total-time differences among 2, 2a and 2b (113–125 s) come mostly from `listUpdatedFields`, which none of them changes. They are host noise between non-interleaved batches. This is why the final comparison was interleaved.

## 5. Cancellation, concurrency, equivalence

See the final section of `P2_MEMORY_OPTIMIZATION_REPORT.md`; the runs are `CAN_*`, `ADM_*` and `EQ_*`.

## 6. Reproduce

```bash
# Laboratory only; demos are local files, never committed or uploaded.
# Without -large (product 128 MiB limit):
NODE_ENV=development npx vite build --mode development \
  --config scripts/client-parser/bench/vite.lab.config.mjs
# With LAB_RAISE_LIMIT=1 (-large):
NODE_ENV=development LAB_RAISE_LIMIT=1 npx vite build --mode development \
  --config scripts/client-parser/bench/vite.lab.config.mjs
(cd /tmp/p2-lab-large && python3 -m http.server 8787 --bind 127.0.0.1) &
# playwright-core is not a repository dependency:
#   npm i --no-save playwright-core in a scratch folder, then
PLAYWRIGHT_CORE=/path/to/playwright-core/index.mjs \
  scripts/client-parser/bench/run-batch.sh P2_nuke /path/nuke.dem http://127.0.0.1:8787 parse 5
python3 scripts/client-parser/bench/summarize.py /tmp/p2/results P2_nuke
```

`LAB_DISABLE=byob` or `LAB_DISABLE=compact` switches one P2 change off in the laboratory bundle. It is used to isolate experiments 2a and 2b.

The raw per-run JSON files (`/tmp/p2/results`) stay in the laboratory and are not committed: they hold local file names and timestamps. Every number above is derived from them with `summarize.py` and `phases.py`.
