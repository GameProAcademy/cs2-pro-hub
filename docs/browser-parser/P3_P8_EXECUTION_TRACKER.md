# Browser Parser P3–P8 — execution tracker

> Resume here. Always re-check the real Git state first: `main`, this branch, #604/#612 heads.

| Item | Value |
| --- | --- |
| Branch | `feat/browser-parser-p3-p8` (from `main` `f5e774a0` + merge of #612 `9b8fa650`) |
| Base merge commit | `395e11f0` |
| PRs #604 / #612 | untouched (`7bcad0bd` / `9b8fa650`) |
| Production | untouched. No deploy, no publish, no flag turned on |
| Official engine | `services/cs2-demo-parser/**` and the Metrics Engine: **not modified** (checked per commit with `git diff --stat main -- services/ src/lib/metrics*`) |

## Architecture decision (D1, 2026-12-12)

Do not write a second parser or a second derivation engine in TypeScript. Instead, the browser runs the **official derivation code itself**:

- the files of `services/cs2-demo-parser/*.py`, imported verbatim by the bundler (`?raw`) and pinned by SHA-256;
- executed inside **Pyodide** (CPython on WASM) in a dedicated Worker;
- with a small `demoparser2` **shim** that answers the library calls from the pinned demoparser2 **WASM** build (one fresh WASM instance per call, the demo preloaded from the `File` through the P2 8 MiB reader).

The browser output is therefore the official `RawParserOutput` contract. P5 feeds it unchanged to the existing TypeScript `normalizer` and `demo` adapter. P6 compares it with the same code under CPython.

**Why:** it is the only route that gives results comparable to the official parser without a second engine and without changing the official code. Feasibility was proven by the spike in `P3_P8_INITIAL_AUDIT.md` §6.

**Cost:** about 14 MB of Pyodide assets, loaded lazily and only when the flag is on, plus slower execution (one full WASM pass per call, single-threaded).

## Phases

| Phase | State | Commits | Notes |
| --- | --- | --- | --- |
| Audit | DONE | (docs commit) | `P3_P8_INITIAL_AUDIT.md` |
| P3 | IN PROGRESS | — | — |
| P4 | PENDING | — | — |
| P5 | PENDING | — | — |
| P6 | PENDING | — | — |
| P7 | PENDING | — | — |
| P8 | PENDING | — | — |
| QG + review | PENDING | — | — |

## Log

- 2026-12-12 06:20 UTC: audit done; branch created; spike of the official pipeline under Pyodide succeeded on `test_demo.dem`.
