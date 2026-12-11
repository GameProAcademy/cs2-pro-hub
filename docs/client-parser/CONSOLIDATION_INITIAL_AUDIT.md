# P1.1 + P2 consolidation — initial forensic audit (Phase A)

**Date:** 2026-12-11, 14:55 America/Sao_Paulo.

**Method:** written **before** any file was changed in this mission. Every fact below was read from GitHub (`gh api`) or from the repository at the given SHA.

## Evidence classes

Each fact below is tagged with one class:

| Class             | Meaning                                                                       |
| ----------------- | ----------------------------------------------------------------------------- |
| **CODE**          | Confirmed by reading the code at the SHA.                                     |
| **CI**            | Confirmed by a GitHub Actions run on that SHA.                                |
| **BENCH**         | Confirmed by a laboratory benchmark run with raw JSON on the laboratory host. |
| **DOC**           | Documented by an earlier report, but not re-executed in this audit.           |
| **NOT CONFIRMED** | Not yet confirmed.                                                            |
| **BLOCKED**       | Cannot be confirmed in this mission.                                          |

## 1. Repository state

| Item                         | Value                                                                                                                                                                                                                                      | Class     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| `main`                       | `91a613c03ba040d9e5fdaaeb14c07bd6afc87b7d` (merge of #613, PX 2.0 docs)                                                                                                                                                                    | CI/GitHub |
| PR #604 (P1.1)               | open, **draft**, base `main`, head `feat/p1-1-wasm-0422-hardening` = `63d461bbb9deb9cb71dd5a74bee156144b076d1a`. 8 commits, 38 files, +4980/−807. `mergeable: true`, `mergeable_state: clean`.                                             | GitHub    |
| PR #612 (P2)                 | open, **draft**, base `main`, head `feat/p2-browser-parser-memory-optimization` = `b2f3f76d9dd6422982f388770fad2e9e2981e648`. 14 commits, of which the 8 P1.1 commits plus 6 P2 commits. 54 files, +7844/−807. `mergeable: true`, `clean`. | GitHub    |
| Known heads vs real heads    | **Equal** for both PRs. No commit was added after the last reported state; all 14 commits are by the session account.                                                                                                                      | GitHub    |
| Remote branches of this work | Only the two above.                                                                                                                                                                                                                        | GitHub    |
| Reviews and inline comments  | None, on both PRs.                                                                                                                                                                                                                         | GitHub    |
| Issue comments on #604       | 2: the CI evidence comment, and the **owner decision of 13:19** ("P1.1 frozen as PARTIAL; preserve head `63d461bb`; no further P1.1 architecture changes or commits unless explicitly authorized").                                        | GitHub    |
| Issue comments on #612       | None.                                                                                                                                                                                                                                      | GitHub    |

### Owner freeze vs this mission

- **The conflict.** The 13:19 comment froze P1.1 at `63d461bb`. This mission (Phase C) explicitly authorizes updating the P1.1 branch against current `main`, while preserving its history and its PARTIAL status.
- **How it is resolved.** The update is a **merge commit only**:
  - no architecture change and no rewrite;
  - `63d461bb` stays in the history as the checkpoint;
  - the P1.1 status stays PARTIAL;
  - the P1.1 report sections are not edited, only appended to with a consolidation note.

## 2. Divergence from `main`

- **Base.** Both branches fork from `main` at `c6413d5d`. `main` has since gained **32 commits** (PX 2.0 work, #601–#613), touching 131 files.
- **Overlap with parser files.** Only one of those files touches the parser area: `src/routes/_authenticated/client-parser-poc.tsx`, where the page title changed to "CS2 PRO INSIGHTS". Neither branch edits that file.
- **Dry-run merge.** Running `git merge --no-commit origin/main` on each head merged automatically with **no conflict**, for both `63d461bb` and `b2f3f76d`. Nothing was committed during the dry run.
- **No overlap** in `package.json`, `vite.config.ts`, `eslint.config.js`, `.github/workflows`, `scripts/a91`, `public/client-parser`, the h3e91 tests or `scripts/verify-browser-parser-build.mjs`.

## 3. Implemented code

### P1.1 (`63d461bb`)

| Item                                                         | Where                                                                                                           | Class                                                 |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| WASM 0.42.2 artifact `7b56a1ef…` with its manifest           | `public/client-parser/demoparser2/0.42.2/`                                                                      | CODE + CI (provenance 48784080515)                    |
| Pinned build script and verifier                             | `scripts/client-parser/build_demoparser2_wasm_0422.py`, `scripts/client-parser/verify_demoparser2_wasm_0422.py` | CODE                                                  |
| Provenance workflow                                          | `.github/workflows/p11-wasm-0422-provenance.yml`                                                                | CODE                                                  |
| COMPLETE/PARTIAL/FAILED/CANCELLED and the 7 required results | `clientParser.execution.ts`, validator                                                                          | CODE + CI (Quality Gates 48784080553)                 |
| Deterministic ordering                                       | UTF-16 code unit; digest exclusions                                                                             | CODE                                                  |
| One disposable step Worker per call                          | `clientParser.stepProtocol.ts`, `clientParser.step.worker.ts`                                                   | CODE + DOC (browser runs)                             |
| F12 wrapper fix and validator guard (3 tests)                | —                                                                                                               | CODE + CI. Three-demo equality with Python: DOC (lab) |
| F17                                                          | Classified                                                                                                      | DOC                                                   |
| G8                                                           | PARTIAL                                                                                                         | DOC                                                   |

### P2 (`b2f3f76d`, on top of `63d461bb`)

| Item                                              | Where                                                                                                                                | Class                                                                                |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| B1 `parseGrenadesColumnsCompact`                  | `scripts/client-parser/p2_grenade_columns_compact.rs`, appended by `apply_p2_wrapper_patches`; JS side `summarizeCompactColumnTable` | CODE                                                                                 |
| B2 BYOB preload                                   | `clientParser.wasmGlue.ts`                                                                                                           | CODE                                                                                 |
| C1 memoization (`apply_p2_core_patches`, 3 edits) | —                                                                                                                                    | CODE                                                                                 |
| Admission control                                 | `clientParser.admission.ts`, wired in `clientParser.service.ts`                                                                      | CODE                                                                                 |
| WASM `871bf062…` and glue `c1fd4551…`             | —                                                                                                                                    | CODE + CI (provenance 48824663101 / 48830829735: verifier PASS, both rebuilds equal) |
| Benchmark numbers in the P2 reports               | Raw JSON in `/tmp/p2/results` on the laboratory host (not committed)                                                                 | BENCH                                                                                |

### Toolchain

Pinned by the build script and the manifest:

- rustc 1.91.1;
- wasm-pack 0.13.1;
- wasm-bindgen 0.2.100;
- upstream `LaihoE/demoparser` tag v0.42.2 = `dd71c09b…`, built with `cargo --locked`.

The A9.1 hermetic patches mean no protoc and no GameTracking network access are needed. Class: CODE + CI.

### Build isolation

| Check                                                                                                                                                                                                                 | Class                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `scripts/verify-browser-parser-build.mjs` forbids the parser Worker markers in the production bundle; `ClientParserService` throws when `import.meta.env.PROD`; the POC route renders only `STATUS: FEATURE_DISABLED` | CODE                                                                     |
| The SEALED check passes                                                                                                                                                                                               | CI (Web tests / lint / build), and local on `b2f3f76d` in the P2 session |

## 4. Workflows on the current heads (all `pull_request`, attempt 1)

| Head       | Provenance          | Quality Gates (5 jobs) | Queue Semantics Probe |
| ---------- | ------------------- | ---------------------- | --------------------- |
| `63d461bb` | 48784080515 success | 48784080553 success    | 48784080696 success   |
| `b2f3f76d` | 48830829735 success | 48830829721 success    | 48830829713 success   |

These runs tested the PR merge ref against `main` **as it was then** (`c6413d5d` / `fc17f87f`). They do **not** cover the current `main` `91a613c0`. **Class: NOT CONFIRMED** for the current `main` until new runs exist (Phase E).

## 5. Laboratory resources still available (no download needed)

| Resource                | State                                                                     |
| ----------------------- | ------------------------------------------------------------------------- |
| Demos (read-only)       | cache 112,183,291 B · mirage 266,523,128 B · nuke 415,821,339 B           |
| Python 0.42.2 reference | `/tmp/p1/pyenv`; `list_updated_fields` references in `/tmp/p13/py_*.json` |
| Pinned Rust toolchain   | `/tmp/p1/mm/env`, `/tmp/p1/cargohome`                                     |
| Browser                 | Chrome for Testing 158.0.8127.107                                         |

## 6. Open points going into consolidation

1. Both branches need the 32 `main` commits. A merge commit is chosen, never a rebase (AGENTS.md: no rewriting published history).
2. CI must run again on the merged heads, because current `main` is not yet covered (§4).
3. F12 three-demo equality must be re-run on the artifact that is current after consolidation.
4. C1 has not been tested for cross-demo state (one instance parsing two different demos). **Class: NOT CONFIRMED.**
5. Admission on low-memory devices: analysis only. Headless Chrome reports 8 GiB. **Class: NOT CONFIRMED** in a real device.
6. **BLOCKED in this mission:**
   - other browsers and operating systems (not available here);
   - real low-memory devices.
