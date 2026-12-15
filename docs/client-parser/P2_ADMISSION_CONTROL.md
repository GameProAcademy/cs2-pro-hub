# P2 — Admission control and OOM protection (Phase E)

Module: `src/lib/client-parser/clientParser.admission.ts`. It is wired into `ClientParserService.parse()`, which belongs to the dev-only POC.

Nothing here changes the backend, the upload pipeline, Railway, the database or the H.2 gate (`realDemAdmission.ts`, unchanged). A demo the browser refuses keeps the existing upload flow, which parses it on the server.

## 1. Order of checks (all before any Worker exists)

| # | Check | Result when it fails |
| --- | --- | --- |
| 1 | `import.meta.env.PROD`: the POC is dev-only | `CLIENT_PARSER_UNAVAILABLE` |
| 2 | Name ends with `.dem` and the size is ≥ 1 byte | `CLIENT_DEMO_INVALID` |
| 3 | `size > CLIENT_DEMO_MAX_BYTES` (**128 × 1024 × 1024, unchanged**) | `CLIENT_DEMO_TOO_LARGE` |
| 4 | **Estimated** peak > memory budget | `CLIENT_DEMO_RESOURCE_RISK` |
| 5 | Another heavy parse already running in this page | `CLIENT_PARSER_BUSY`, synchronous |
| 6 | Another heavy parse already running in another tab or window of the origin (Web Locks) | `CLIENT_PARSER_BUSY`, right after start; the new Worker is terminated |

Checks 3 and 4 run in `evaluateClientParseAdmission()`. That function is pure and unit-tested.

The coordinator Worker repeats the 128 MiB check (`clientParser.worker.ts`), as before.

## 2. The memory estimate (rule 4)

`estimatedPeak = (260 MiB + 3.4 × demo bytes) × 1.15`

| Item | Value |
| --- | --- |
| Basis | `LAB_BENCHMARK_ESTIMATE`. The decision object carries this label, so the figure can never be shown as a measurement. |
| Source | P2 final benchmark, maximum renderer RSS of 5 runs per demo (`P2_BENCHMARK_RESULTS.md` §2) |
| Fit check | cache 112 MB: model 624 vs max 623 MiB · mirage 267 MB: 1124 vs 1116 · nuke 416 MB: 1608 vs 1334 (before the 15 % margin) |
| At the 128 MiB limit | 695 MiB, or 799 MiB with the margin |
| Budget | 50 % of `navigator.deviceMemory` when the browser reports it; **2 GiB assumed** when it does not (conservative), so the budget is 1 GiB |

### Consequences

| Device | Budget | Effect |
| --- | --- | --- |
| Reports ≥ 2 GiB, or reports nothing | ≥ 1 GiB | Every demo within 128 MiB is admitted (estimate ≤ 799 MiB). |
| Reports 1 GiB | 512 MiB | Demos above about 56 MB are refused. |
| Reports 0.5 GiB | 256 MiB | Every demo is refused. |

This rule does not reject all large files indiscriminately:
- the hard limit stays the existing 128 MiB;
- the estimate only refuses when the device reports less memory than the measured need.

### Limits of the estimate

- **Instrument.** It is fitted to Chrome 158 on Linux, renderer RSS. Other browsers and operating systems have different allocators and page accounting.
- **`navigator.deviceMemory` is coarse.** It is rounded, capped at 8 GiB, and absent in Firefox and Safari. Free memory is not measurable from a web page at all. The estimate is therefore a guard against obviously unsafe devices, not a guarantee.
- **Demo content.** Grenade rows drive the peak, and a demo with many more projectiles per MB than nuke would need more memory. Nuke has 3.09 M rows for 416 MB, and the model has 274 MiB of headroom there. The `CLIENT_WASM_MEMORY_FAILURE` path still catches an out-of-memory and terminates the step Worker.

## 3. One heavy parse at a time

`acquireClientParseSlot()` works on two levels.

**Page slot (synchronous):**
- A page-level flag means a second `parse()` in the same page is refused immediately, whatever service instance it comes from.
- `ClientParserService.parse()` still cancels its own previous parse first, exactly as before P2, so retry-after-cancel keeps working.

**Origin slot (Web Locks):**
- `navigator.locks.request("gamepro-client-parser-heavy", { ifAvailable: true })` is held for the whole parse.
- It is shared by every tab, window and worker of the origin.
- The browser releases it if the tab closes or crashes.
- Without Web Locks the page slot still applies.

**Release on every path.** `finish()` in the service runs on every outcome: success, error, partial, cancel, timeout and Worker failure. It calls `slot.release()`, which is idempotent.

**Next acquisition in the same page.** It waits until the page's previous lock request has fully settled, so a quick retry is not refused by the page's own lock.

**Within one parse** the P1.1 limits still hold:
- one coordinator Worker;
- at most one step Worker at a time (`ClientStepRunner`), and a second `run()` is refused;
- a timeout per step and per parse (`CLIENT_PARSE_TIMEOUT_MS`);
- cancellation through the service.

## 4. Messages for the person (`clientParseUserMessage`)

| Code | Message (pt-BR) |
| --- | --- |
| `CLIENT_DEMO_TOO_LARGE` | Esta demo tem mais de 128 MiB e não pode ser processada no navegador. Envie-a pelo fluxo normal de upload; ela será processada no servidor. |
| `CLIENT_PARSER_BUSY` | Já existe uma demo sendo processada neste navegador (nesta ou em outra aba). Aguarde terminar ou cancele-a antes de começar outra. |
| `CLIENT_DEMO_RESOURCE_RISK` | Este dispositivo pode não ter memória suficiente para processar esta demo no navegador com segurança. Envie-a pelo fluxo normal de upload; ela será processada no servidor. |
| `CLIENT_WASM_MEMORY_FAILURE` | O navegador ficou sem memória durante o processamento. Nada foi enviado. Envie a demo pelo fluxo normal de upload. |
| `CLIENT_PARSE_TIMEOUT` | O processamento demorou mais que o limite e foi interrompido. Envie a demo pelo fluxo normal de upload. |
| `CLIENT_CANCELLED` | Processamento cancelado. Nenhum recurso ficou em uso; você pode tentar de novo. |

## 5. Evidence

**Unit tests:** `__tests__/clientParser.admission.test.ts`. They cover:
- the 128 MiB limit, unchanged and checked first;
- the estimate label;
- admit and refuse at the budget boundary;
- the assumed device when none is reported;
- the page slot;
- the origin lock (a fake Web Locks with the platform's `ifAvailable` semantics);
- idempotent release;
- the fallback when Web Locks are absent;
- the messages;
- service wiring, statically: admission runs before `new Worker(` and the release sits in `finish`.

The existing service lifecycle suite (`clientParser.service.test.ts`, 27 tests including the new P2 concurrency test) still passes with admission in place.

**Real browser (Chrome 158):** see `P2_MEMORY_OPTIMIZATION_REPORT.md` §8:
- `ADM_p2_cache_twoservices_r1`: two services in one page, then a retry after both settle;
- `ADM_p2_cache_twotabs_r1`: two tabs of the same origin;
- `FIN_p2_mirage_prodreject_r1`: a 266 MB demo in the product-limit bundle, refused with `CLIENT_DEMO_TOO_LARGE`.
