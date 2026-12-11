# P2 checkpoint — Browser parser memory optimization and admission control

> Resume here for P2. The real GitHub state always wins over this file. Verify the branch, its head, the PR and its CI runs before continuing.

| Item | Value |
| --- | --- |
| Phase | **P2: Browser Parser Memory Optimization & Admission Control** |
| State | See the gate matrix in `P2_MEMORY_OPTIMIZATION_REPORT.md` §11 |
| Branch | `feat/p2-browser-parser-memory-optimization` |
| Base | P1.1 checkpoint `63d461bb` (PR #604, draft, **not merged**, not modified). Not `main`, because P1.1 is not in `main`. |
| PR | [#612](https://github.com/GameProAcademy/cs2-pro-hub/pull/612), draft to `main`. Its diff includes the P1.1 commits until #604 is decided. |
| CI (code head `9fe14d71`) | Provenance 48824663101, Quality Gates 48824663034 (5/5 jobs) and Queue Semantics Probe 48824663109: all success |
| WASM artifact | `public/client-parser/demoparser2/0.42.2/demoparser2_bg.wasm` = `871bf0625ffa18c7b2f282cd8fe6dba93aaa6b9c42b85453fa950bf40174858f` (3,324,974 B) |
| JS glue | `c1fd45519bb5cf8dabd27f5e69317a1f5f5a27635b2cca235d43299ff35f8b4c` (27,278 B) |
| Patches | A9.1 (hermetic build) + `p11Wrapper` (F12) + `p2Wrapper` (compact grenade export) + `p2Core` (list_props memoization; 3 edits in `second_pass/{entities,parser_settings}.rs`) |
| Limit | `CLIENT_DEMO_MAX_BYTES = 128 * 1024 * 1024` (unchanged) |
| F12 | Preserved: 980/984/985, equal to Python 0.42.2 (laboratory check on the final artifact) |
| F17 | Unchanged known divergence. WASM/Python event parity is not total. |

## Results (interleaved, Chrome 158, 5 + 5 runs per demo)

| Demo | Renderer peak, median | Total time, median |
| --- | --- | --- |
| cache 112 MB | 793 → 613 MiB (−22.7 %) | 36.5 → 19.6 s |
| mirage 267 MB | 1426 → 954 MiB (−33.1 %) | 77.0 → 41.3 s |
| nuke 416 MB | 1920 → 1203 MiB (−37.3 %) | 116.8 → 61.4 s |

The semantic result is identical (same semantic digest and same grenade digest).

## Documents

- `P2_MEMORY_BASELINE.md` (Phase A)
- `P2_MEMORY_OPTIMIZATION_REPORT.md` (main report)
- `P2_ADMISSION_CONTROL.md`
- `P2_BENCHMARK_RESULTS.md`
- this file

## Do not repeat

- The baseline, experiment and final batches: raw JSON in `/tmp/p2/results` on the laboratory host, not committed.
- The WASM builds: two local builds are identical; CI rebuilds on every change.
- Do not download demos. Do not raise the limit. Do not merge or deploy.

## Next step (owner)

1. Decide #604 (P1.1) first. After that, this PR's diff shows only P2.
2. Review this draft PR.
3. Recommended next technical step (not started):
   - parser-core string interning for the grenade table (about 165 MiB less WASM on a 416 MB demo);
   - zero-copy views of the compact columns (about 110 MiB less).

   Both need the same equivalence proof as P2.

## Central checkpoint

`docs/CS2_PRO_CONTINUITY_CHECKPOINT.md` was not edited on this branch: `main` changed the same lines after `63d461bb`, and this PR is a draft stacked on #604. Register P2 there when the owner decides the merge order.

## Consolidation with main (2026-12-11, owner mission "P1.1 + P2 Controlled Consolidation")

| Item                       | Value                                                    |
| -------------------------- | -------------------------------------------------------- |
| `main` merged              | `91a613c0`, via P1.1                                     |
| P1.1 head                  | `7bcad0bd`: merge `69e7535b` plus the consolidation note |
| P2 merge                   | `4d4a153d`, then the consolidation documents             |
| Conflicts                  | None                                                     |
| Code changed by the merges | None                                                     |

**CI on the consolidated heads.**

- P1.1 `7bcad0bd`: 48843484247, 48843484240 and 48843484271.
- P2 `4d4a153d`: 48843512413, 48843512327 and 48843512290.
- All success; Quality Gates 5/5 jobs on attempt 1.

**Re-run after consolidation (lab).**

- F12: 980/984/985 on both artifacts.
- C1 cross-demo in one WASM instance: equal.
- Browser, 3 runs per demo: the semantic digests are identical to P1.1/P2 and the memory reproduces (cache 596, mirage 924, nuke 1215 MiB median).
- Admission and cancellation: reproduced.

**Documents.**

- `CONSOLIDATION_INITIAL_AUDIT.md`
- `COMMIT_GRAPH_AND_DEPENDENCY_AUDIT.md`
- `P1_1_P2_SECURITY_AND_ISOLATION_AUDIT.md`
- `P1_1_P2_INTEGRATION_READINESS.md` (overall status: **READY WITH DOCUMENTED LIMITATIONS**)
- `BACKUP_RECOVERY_1_0_PLAN.md`
- `P3_ADVANCED_MEMORY_OPTIMIZATION_PLAN.md`

The two plans are planning only. Neither mission has started.
