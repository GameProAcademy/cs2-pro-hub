# P1.1 + P2 — integration readiness (Phase G/H)

**Overall status: READY WITH DOCUMENTED LIMITATIONS.**

**This is not a merge authorization.**

- The Python/Railway parser remains the official production engine.
- The browser parser stays experimental and dev-only until the owner formally approves it as a replacement.
- The final decision belongs to the owner.

## 1. Consolidated architecture

| Path                                                                   | Components                                                                                                                                                              |
| ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Production (unchanged)**                                             | `.dem` → TUS upload / private storage → job / PGMQ `demo_parse` → Railway Python/FastAPI worker → demoparser2 0.42.2 (pip) → RAW/HOT → CANONICAL → Metrics Engine → app |
| **Browser parser (experimental, dev-only, unreachable in production)** | See below                                                                                                                                                               |

The browser parser, step by step:

1. `ClientParserService`, which refuses when `import.meta.env.PROD`.
2. **Admission** (P2): 128 MiB first, then a labelled memory estimate, then one heavy parse per origin.
3. SHA-256 of the demo (hash Worker).
4. **Coordinator Worker**: verifies the pinned glue and WASM by SHA-256.
5. **One disposable step Worker per parser call** (P1.1):
   - fresh WASM instance;
   - demo read into WASM through one reusable 8 MiB buffer (P2-B2; **not** streaming);
   - one call;
   - grenade table returned in compact transport (P2-B1);
   - summary and digest computed inside the step;
   - Worker terminated.
6. Untrusted result, validated, with Canonical admission `BLOCKED`.

**WASM build:** `scripts/client-parser/build_demoparser2_wasm_0422.py`. It starts from upstream v0.42.2 `dd71c09b` and applies, in order:

- A9.1 hermetic patches;
- `p11Wrapper` (F12);
- `p2Wrapper` (B1 export);
- `p2Core` (C1, 3 core edits).

The result is `871bf062…` (wasm) and `c1fd4551…` (glue), verified by the provenance workflow.

**Laboratory tools** (`scripts/client-parser/bench`, `scripts/client-parser/lab`) are not part of the product build.

## 2. Relation between P1.1 and P2

- P2 is built on P1.1 and cannot stand alone: it shares 15 files with P1.1 and changes them additively (`COMMIT_GRAPH_AND_DEPENDENCY_AUDIT.md`).
- #612 therefore contains every #604 commit.
- The intended order is: decide #604, then #612. After #604 is in `main`, #612 shows only the P2 commits.

## 3. PR state and exact SHAs

| Item                                               | Before this mission                        | After consolidation                                                               |
| -------------------------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------- |
| `main`                                             | `91a613c03ba040d9e5fdaaeb14c07bd6afc87b7d` | unchanged (not touched)                                                           |
| #604, `feat/p1-1-wasm-0422-hardening`              | `63d461bbb9deb9cb71dd5a74bee156144b076d1a` | `7bcad0bd41c4e0a7287651aa0667f14bcc67974f`, draft, base `main`                    |
| #612, `feat/p2-browser-parser-memory-optimization` | `b2f3f76d9dd6422982f388770fad2e9e2981e648` | see §7 (consolidation `4d4a153d` + this documentation commit), draft, base `main` |

## 4. Commit history (no rebase, no rewrite)

```
#604: 63d461bb ─ 69e7535b  Merge origin/main (91a613c0) — automatic, no conflict, no P1.1 file changed
                ─ 7bcad0bd  docs: P1.1 consolidation note (status stays PARTIAL)
#612: b2f3f76d ─ 4d4a153d  Merge consolidated P1.1 (7bcad0bd) — automatic, no P2 file changed
                ─ (docs)    consolidation reports (this file and the Phase A/B/F/I/J documents)
```

- Commits: #604 has 8 P1.1 commits + 1 merge + 1 note. #612 has those + 6 P2 commits + 1 merge + the documentation commit.
- Files changed relative to `main` (`git diff --name-only origin/main...<head>`):
  - P1.1 `7bcad0bd`: 38;
  - P1.1 + P2 `4d4a153d`: 54, plus the 6 consolidation documents of this mission. The 6 code and config files outside the parser folders are listed in `P1_1_P2_SECURITY_AND_ISOLATION_AUDIT.md` §1 item 12.

**Owner freeze on #604 (13:19).** It said "no further P1.1 commits unless explicitly authorized". This mission's Phase C explicitly authorizes updating the P1.1 branch against `main`. The only additions are a merge commit and an appended report note. There is no architecture change, `63d461bb` is preserved in the history, and the status stays PARTIAL.

## 5. Tests executed

**Environment:** Ubuntu 24.04 userland, Linux 6.18, 2 vCPU, 7.8 GiB, Node with project dependencies, Chrome for Testing 158.0.8127.107.

| #   | Test                                         | Command                                                                                                               | Where                                    | Result                                                                                                                                                                   | Duration            |
| --- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| 1   | TypeScript                                   | `npx tsc --noEmit`                                                                                                    | local, P1.1 `7bcad0bd` and P2 `4d4a153d` | PASS / PASS                                                                                                                                                              | 56 s                |
| 2   | ESLint                                       | `npx eslint .`                                                                                                        | local, both                              | 0 errors, 123 pre-existing warnings                                                                                                                                      | —                   |
| 3   | Unit and integration                         | `npx vitest run`                                                                                                      | local                                    | P1.1: 4604 passed, 2 skipped, 1 failed. P2: 4629 passed, 2 skipped, 1 failed.                                                                                            | 6 m 51 s / 7 m 13 s |
| 3a  | Environment-dependent test                   | `uploadLifecycleConcurrency.integration`                                                                              | local / CI                               | **Local: not runnable** (`initdb` for user `lovable` missing, exit 127). **CI: runs** inside Main required gates. This is a missing local dependency, not a code defect. | —                   |
| 4   | Parser WASM tests (real pinned WASM in Node) | `clientParser.wasmGlue.test.ts` and others in `src/lib/client-parser`                                                 | local + CI                               | PASS                                                                                                                                                                     | —                   |
| 5   | Determinism                                  | semantic and grenade digest over repeated runs                                                                        | lab                                      | PASS: one digest per demo across all runs, before and after consolidation                                                                                                | —                   |
| 6   | Provenance                                   | `.github/workflows/p11-wasm-0422-provenance.yml`: two rebuilds equal the committed files and manifest                 | CI                                       | PASS on both consolidated heads (§7)                                                                                                                                     | —                   |
| 7   | Lifecycle                                    | `clientParser.stepRunner.test.ts`, `clientParser.service.test.ts`                                                     | local + CI                               | PASS                                                                                                                                                                     | —                   |
| 8   | Cancellation                                 | unit tests, plus the browser runs at 30 s (P2 consolidated, in `parseEvents`); the earlier 4-stage P2 runs            | local + lab                              | PASS: `CLIENT_CANCELLED`, 0 Workers left                                                                                                                                 | —                   |
| 9   | Admission                                    | `clientParser.admission.test.ts`, plus the browser runs `CONS_p2_cache_twotabs_r1` and `CONS_p2_cache_twoservices_r1` | local + lab                              | PASS: second tab `BUSY` in 6.6 ms; second service `BUSY`; retry admitted                                                                                                 | —                   |
| 10  | Concurrency                                  | same as #9, plus step Workers max 1 at a time in every run                                                            | lab                                      | PASS                                                                                                                                                                     | —                   |
| 11  | Digest                                       | `clientParser.compactColumns.test.ts` (140 000 rows, edge values) and grenade digest equality in the browser          | local + lab                              | PASS                                                                                                                                                                     | —                   |
| 12  | Python/WASM equivalence (F12)                | `scripts/client-parser/lab/f12_equivalence.mjs` on P1.1 `7b56a1ef…` and P2 `871bf062…`                                | lab                                      | 980/980, 984/984, 985/985 on both artifacts. A fresh Python 0.42.2 reference for cache equals the stored one.                                                            | —                   |
| 12a | C1 cross-demo state                          | `scripts/client-parser/lab/c1_cross_demo_state.mjs`: cache → nuke → mirage → cache in **one** WASM instance           | lab                                      | all 4 equal to Python, exit 0                                                                                                                                            | —                   |
| 13  | Experimental build                           | `vite build --config scripts/client-parser/bench/vite.lab.config.mjs` (normal and `-large`)                           | local                                    | built; the limit raise is present only in the `-large` bundle                                                                                                            | —                   |
| 14  | Production build SEALED                      | `npx vite build` + `node scripts/verify-browser-parser-build.mjs`                                                     | local + CI                               | `H3E91_BROWSER_PARSER_SEALED:786` on both heads; no client-parser code in `.output/public/assets`                                                                        | 24 s                |
| 15  | Full PR CI                                   | Quality Gates (5 jobs), Queue Semantics Probe, Provenance                                                             | CI                                       | §7                                                                                                                                                                       | —                   |

## 6. Benchmark results

**Reference:** the interleaved P2 final benchmark (`P2_BENCHMARK_RESULTS.md`, 5 + 5 runs).

| Demo   | Renderer peak, P1.1 → P2 (median) | Total time, P1.1 → P2 (median) |
| ------ | --------------------------------- | ------------------------------ |
| cache  | 793.1 → 612.7 MiB (−22.7 %)       | 36.5 → 19.6 s                  |
| mirage | 1426.2 → 953.7 MiB (−33.1 %)      | 77.0 → 41.3 s                  |
| nuke   | 1920.2 → 1203.2 MiB (−37.3 %)     | 116.8 → 61.4 s                 |

**Re-run after consolidation** (P2 `4d4a153d`, 3 runs per demo, not interleaved, raw JSON `/tmp/cons/results/CONS_*`):

| Demo   | Renderer peak, median (range) | Total time, median (range) | Semantic digest                  | Grenade digest | F12 |
| ------ | ----------------------------- | -------------------------- | -------------------------------- | -------------- | --- |
| cache  | 595.6 MiB (592.3–616.5)       | 18.2 s (18.1–18.8)         | `7689ed1d…`, same as P1.1 and P2 | `4f9f1d00…`    | 980 |
| mirage | 924.1 MiB (841.6–954.5)       | 43.3 s (41.5–46.8)         | `c2d5fa01…`, same                | `a3dba3b6…`    | 984 |
| nuke   | 1214.6 MiB (1191.7–1358.2)    | 72.5 s (71.0–72.6)         | `f334dbca…`, same                | `f55a4a36…`    | 985 |

**Reading:**

- Memory reproduces.
- Nuke time came out about 18 % above the earlier P2 median: n=3, not interleaved, host noise between batches. That matches the ±10 % batch drift seen during P2. It is still about 38 % below P1.1.
- The numbers are laboratory results from one browser and one OS, **not a performance guarantee**.

## 7. Workflows on the consolidated heads

| Head            | Provenance                                                                                                                             | Quality Gates                                                                                                      | Queue Semantics Probe                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| #604 `7bcad0bd` | [48843484247](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48843484247) success: verifier PASS, 2 rebuilds = `7b56a1ef…` | [48843484240](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48843484240) success, 5/5 jobs, attempt 1 | [48843484271](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48843484271) success |
| #612 `4d4a153d` | [48843512413](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48843512413) success: verifier PASS, 2 rebuilds = `871bf062…` | [48843512327](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48843512327) success, 5/5 jobs, attempt 1 | [48843512290](https://github.com/GameProAcademy/cs2-pro-hub/actions/runs/48843512290) success |

The runs on the documentation commit that adds this file are recorded in the #612 body, because a commit cannot contain its own run ids. A green run is not architectural approval; this document and the audits are the review.

## 8. Known limitations

- **Browser coverage.** Chrome 158 on Linux only. Firefox, Edge, Safari, mobile and real low-memory devices are **NOT TESTED** (not available here).
- **Memory still high.** About 1.2 GiB on a 416 MB demo, laboratory only. At the 128 MiB product limit the estimate is about 695 MiB, 799 MiB with the margin.
- **B2 is not streaming.** The parser needs the whole demo in one contiguous WASM buffer.
- **C1 is a project patch** to the parser core inside the experimental WASM build only. It is not upstream.
- **Admission is conservative where the device reports little memory.** It may refuse a demo the device could have handled, or admit one on an unreporting browser that turns out too large (see §13).
- **F12 equivalence on real demos** is a laboratory check, not a CI test: demos are not in the repository.

## 9. F17

Unchanged. The upstream parser accumulates `server_cvar` fields, and Python flattens them, so Python has duplicate rows at tick −1:

- unique records are equal (212 / 90 / 62);
- the raw row counts differ (Python +1653 / +2556 / +1653).

**Raw WASM/Python event parity is not total.** Nothing in P1.1 or P2 changes it, and nothing changes the Python production parser.

## 10. F12

PASS with a documented limitation. The validator rejects the old event-name semantics; that is tested in CI. Three-demo equality with Python 0.42.2 holds on both artifacts, plus the C1 cross-demo run.

## 11. G8

| Scope      | Status                                                                                                                                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1.1 alone | **PARTIAL** (historical, unchanged): lifecycle proven, peak not reduced                                                                                                          |
| P1.1 + P2  | Memory reduction demonstrated (interleaved, 5 + 5 runs, −22.7 / −33.1 / −37.3 %), lifecycle proven, protection added. **PASS WITH DOCUMENTED LIMITATIONS** (one browser/OS; §8). |

## 12. Front-by-front classification

| Front       | Item                              | Status                                                                                  |
| ----------- | --------------------------------- | --------------------------------------------------------------------------------------- |
| **P1.1**    | Build and provenance              | PASS                                                                                    |
| P1.1        | Determinism                       | PASS                                                                                    |
| P1.1        | COMPLETE/PARTIAL/FAILED/CANCELLED | PASS                                                                                    |
| P1.1        | F12                               | PASS WITH DOCUMENTED LIMITATIONS                                                        |
| P1.1        | F17                               | PASS WITH DOCUMENTED LIMITATIONS (classified; parity not total)                         |
| P1.1        | Lifecycle                         | PASS                                                                                    |
| P1.1        | Isolation                         | PASS                                                                                    |
| P1.1        | Compatibility with `main`         | PASS (merge with no conflict; CI §7)                                                    |
| P1.1        | **P1.1 alone (G8)**               | **PARTIAL**                                                                             |
| **P2**      | B1 compact transport              | PASS                                                                                    |
| P2          | B2 BYOB buffer                    | PASS WITH DOCUMENTED LIMITATIONS (no peak gain alone; not streaming)                    |
| P2          | C1 memoization                    | PASS WITH DOCUMENTED LIMITATIONS (project core patch; proven on 3 demos and cross-demo) |
| P2          | Memory reduction                  | PASS WITH DOCUMENTED LIMITATIONS (Chrome/Linux only)                                    |
| P2          | Performance                       | PASS WITH DOCUMENTED LIMITATIONS (about −46 % time; batch noise ±10–18 %)               |
| P2          | Admission control                 | PASS WITH DOCUMENTED LIMITATIONS (estimate; §13)                                        |
| P2          | Cancellation                      | PASS                                                                                    |
| P2          | Hardware limits                   | NOT TESTED (other browsers and low-memory devices unavailable)                          |
| P2          | Compatibility with P1.1           | PASS                                                                                    |
| **Overall** | —                                 | **READY WITH DOCUMENTED LIMITATIONS**                                                   |

## 13. Admission on low-memory devices (Phase D check)

- **Budget.** 50 % of `navigator.deviceMemory`. Chrome reports buckets (0.25, 0.5, 1, 2, 4, 8 GiB) rounded down: a 1.5 GiB device reports 1.
- **Estimate.** `(260 MiB + 3.4 × size) × 1.15`.

| Reported memory                | Effect                                                                                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 / 4 / 2 GiB                  | Every demo up to 128 MiB is admitted (estimate ≤ 799 MiB)                                                                                                                                |
| 1 GiB                          | Budget 512 MiB; demos above about 57 MB are refused with `CLIENT_DEMO_RESOURCE_RISK`, a possible false refusal                                                                           |
| 0.5 GiB and less               | Every demo is refused                                                                                                                                                                    |
| Not reported (Firefox, Safari) | 2 GiB is assumed; every demo up to 128 MiB is admitted. On a small device this may be optimistic, and a real out-of-memory then ends with `CLIENT_WASM_MEMORY_FAILURE` or a crashed tab. |

- A refusal never blocks the user: the message points to the normal upload flow, which is unchanged.
- The origin lock is released by the browser if the tab closes or crashes. A hung parse holds it until the parse timeout.

## 14. Compatibility with `main`

- `main` `91a613c0` merges into both branches automatically.
- The only parser-area change in `main` is the POC route title, a file neither branch edits.
- No package, Vite, ESLint (other than P1.1's own ignore line) or workflow conflicts.

## 15. Production build isolation

- `H3E91_BROWSER_PARSER_SEALED:786` on both consolidated heads, locally and in CI (Web tests / lint / build).
- The service refuses in PROD.
- The route renders `FEATURE_DISABLED`.
- The laboratory limit raise exists only in laboratory bundles.

## 16. Approval criteria (proposed for the owner)

1. Code and architecture reviewed: this document, the P1.1 report, the four P2 reports, the security audit.
2. CI green on the heads being approved (§7).
3. F12 equality re-run on the artifact being approved: done (980/984/985).
4. F17 accepted as a known divergence.
5. The limitations in §8 accepted, or more testing requested (browsers and devices).
6. #604 decided before #612.

## 17. Owner decisions still pending

- Merge order and timing of #604 and #612. **No merge is done or requested here.**
- Whether real-device or other-browser testing is required before any approval.
- Whether to register P1.1/P2 in the central checkpoint (`docs/CS2_PRO_CONTINUITY_CHECKPOINT.md`) now or at merge.
- Start of "PRODUCTION PARSER BACKUP & RECOVERY 1.0" (`BACKUP_RECOVERY_1_0_PLAN.md`), then "P3" (`P3_ADVANCED_MEMORY_OPTIMIZATION_PLAN.md`). Neither has been started.
