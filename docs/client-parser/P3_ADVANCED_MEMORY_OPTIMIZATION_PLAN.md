# Plan — "CS2 PRO — P3 BROWSER PARSER ADVANCED MEMORY OPTIMIZATION 1.0" (Phase J)

**Research and planning only.** No P3 branch, PR or code exists. This plan starts from the P2 measurements (`P2_MEMORY_BASELINE.md`, `P2_MEMORY_OPTIMIZATION_REPORT.md`, `P2_BENCHMARK_RESULTS.md`).

## Where the memory is after P2

On nuke (416 MB, 3.09 M grenade rows), the renderer peak is about 1.2 GiB. At the grenade step it is made of:

| Part                                                       | Size                                    |
| ---------------------------------------------------------- | --------------------------------------- |
| Demo bytes in WASM                                         | 405 MiB                                 |
| Parser grenade table in WASM                               | +449 MiB, giving the 854 MiB high-water |
| Compact typed arrays on the JS heap                        | ~110 MiB                                |
| Rest of the renderer (page, coordinator, allocator caches) | ~200–300 MiB                            |

## J.1 String interning (parser core, grenade table)

**Current cost:**

- `collect_projectiles` stores `grenade_type` and `name` as one heap `String` per row: about 56 B per row of the ~128 B/row in wasm32;
- `steamid` is a u64 per row.

**Idea:** keep a per-parse dictionary for those two columns, and store a `u32` index per row. Estimated gain: about 165 MiB less WASM on nuke, which needs measuring.

**Evaluate:**

- **Contract scope.** `VarVec` is shared by every API (`parseGrenades`, `parseTicks`, …). The change must either stay inside a grenade-only column type, or be converted back to strings for the other APIs.
- **Output.** The compact transport already sends a dictionary, so output can pass the indices directly, with no string conversion.
- **Digest.** Unchanged if the JS side yields the same cells. Proof: the same grenade digest and semantic digest on all demos.
- **Determinism.** Dictionary order must not leak into the output. The JS cell values are unchanged.
- **Cost.** A hash lookup per row, against one allocation per row today.

## J.2 Zero-copy

**Today (P2):** each column is copied from Rust into a new JS typed array (`copy_from` through 64 Ki staging). That is about 110 MiB on nuke.

**Option:**

- Rust keeps the encoded columns in a `Vec` owned by the instance and exports `(ptr, len)`;
- JS builds views on `WebAssembly.Memory.buffer` and digests them;
- a final `free` export releases them.

**Risks:**

- **A grow detaches the views.** Nothing may allocate during the digest; re-acquire views after any call.
- **Use after free.** Mitigated by the one-call-per-step-Worker model, since the instance dies with the Worker.
- **Transferable `ArrayBuffer`s cannot carry WASM memory.** Transferring would need a copy, so zero-copy holds only inside the step Worker.
- **`SharedArrayBuffer`** needs cross-origin isolation (COOP/COEP). That is not available to this app without header changes, so it is out of scope unless the owner decides otherwise.

**Rule:** call it zero-copy only if no full-column copy remains. The proof is the per-phase WASM and RSS measured with `phases.py`.

## J.3 True streaming

**What blocks it today:**

- `FirstPassParser<'a>` and `SecondPassParser<'a>` borrow the whole demo `&'a [u8]`;
- there are two passes;
- the second pass seeks by offsets found in the first pass (full packets, start/end offsets);
- some state depends on later data (string tables, class info).

**To investigate:**

1. Can the first pass emit only the offsets and tables needed, so the second pass reads frames from a `Read + Seek` source (the Blob through async reads) without the whole buffer?
2. What must stay resident: string tables, serializers, baselines? How large are they compared with the demo?
3. **Determinism and interruption.** Resuming after a cancellation, and getting the same output order.
4. **Browser feasibility.** WASM cannot block on async reads without Asyncify or JSPI; this needs a cost evaluation.

**Expected outcome:** a feasibility report, possibly "NOT WORTH IMPLEMENTING" if the rewrite size and risk exceed the 405 MiB gain.

## J.4 Benchmark and hardware matrix

| Target                             | Instrument                                                                                               | Note                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Chrome (Linux and Windows desktop) | `/proc` RSS on Linux; Task Manager / `performance.measureUserAgentSpecificMemory` where isolation allows | Baseline: P2 numbers                                                                       |
| Edge                               | Same as Chrome on Windows                                                                                | —                                                                                          |
| Firefox                            | `about:memory` reports; OS RSS                                                                           | `navigator.deviceMemory` absent, so the admission estimate falls back to the assumed 2 GiB |
| Desktop with 4 GiB                 | Real device or a VM with a memory cap                                                                    | Must show admission behaviour and OOM handling                                             |
| Conventional desktop (8–16 GiB)    | —                                                                                                        | —                                                                                          |
| Mobile (Android Chrome)            | Remote debugging                                                                                         | Only if the owner provides a device                                                        |

Same demos (cache, mirage, nuke; no new downloads without authorization), 5 or more runs per variant, interleaved, median and range. Measured and estimated values are always labelled apart.

## J.5 Safety and fallback (hard limits)

P3 must not:

- change the Python parser or production;
- change the upload flow or disable its fallback;
- remove or raise the 128 MiB limit;
- bypass the H.2 gate;
- change RAW/HOT/CANONICAL, the Metrics Engine or the extension.

## J.6 Acceptance criteria for P3

1. Reproducible benchmarks (the committed `scripts/client-parser/bench` harness).
2. Memory gain measured with the same instrument.
3. Time gain or no significant time loss measured.
4. Parity of relevant data: the same semantic digest and grenade digest as P2 on all demos, and F12 equal to Python.
5. Determinism across runs.
6. Hash integrity: provenance workflow green, two identical builds.
7. Safe lifecycle.
8. Working cancellation.
9. No orphan Workers.
10. A sealed production build.
11. Fallback kept.
12. A regression report.

Without a proven gain, P3 ends as **PARTIAL** or **NOT WORTH IMPLEMENTING**.

## J.7 Dependencies

- The P1.1 + P2 consolidation reviewed and approved by the owner.
- The parser state documented (this consolidation).
- Backup & Recovery 1.0 executed and validated, where needed to protect the official engine.
- Explicit owner approval to start P3.
