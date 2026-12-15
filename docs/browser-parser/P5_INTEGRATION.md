# P5 — Integration with CS2 PRO (experimental, branch only)

**Status: IMPLEMENTED and tested (Node + real Chrome); not connected to any backend; flag OFF.**

## 1. What the browser produces

The browser runs the **official** server code, in the same order as the durable path of `services/cs2-demo-parser/app.py`. The modules are loaded unchanged and pinned by SHA-256 in `OFFICIAL_MODULE_SHA256`:

```
parser.parse_demo_file(path)                       # RAW material -> RawParserOutput
payload = {parser, contract_version, header, players, rounds, events, warnings,
           match_end_evidence, round_trajectories}  # the dict app._parse_downloaded builds
evidence = raw_evidence.prepare_evidence(...)      # governed RAW evidence
hot = hot_payload.build_hot_payload(...)           # the HOT payload the app consumes
```

The result is therefore the **official contracts**, not a parallel format:

- `RawParserOutput` (parse output);
- the prepared RAW evidence (`forensic_contract_v2` and gates);
- the HOT payload, schema 1, with these sections:
  - `aim_observations`, `combat_events`, `contract_version`, `demo`, `economy_snapshots`, `header`, `match_end_evidence`, `objective_events`, `parser`, `players`, `position_snapshots`, `provenance`, `quality`, `round_trajectories`, `rounds`, `schema_version`, `utility_events`, `warnings`.

**There is no second Metrics Engine.** Metrics still come only from the app's existing pipeline. The browser only produces the payload the server would produce.

## 2. Contract and field coverage

Since the producing code is the official code, every field the server path marks `available` in `canonical-demo-v3` is produced by the same derivation:

- 72 fields `available` on the server path;
- 13 `unsupported`, 10 `legitimately_empty` and 10 `not_authorized`, identical on both paths.

That includes match identity (header/map), players and identity (`parse_player_info` via `parsePlayerInfoFrame`), teams, rounds and round winners (both sources: `round_end` and game state), kills/deaths/assists/headshots, damage, weapons, grenades, positions and timing.

P6 proves the produced values equal CPython's (§P6 report).

**The browser Canonical path stays `not_authorized` (105/105).** This mission does not change the contract. Section 5 lists what would have to exist first.

## 3. Identity, origin, idempotency, duplicates

| Item                                     | Value                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Parser identity in HOT                   | `name demoparser2`, `version 0.42.2`, `revision browser-official:<officialSourcesDigest[:16]>`, `build_revision pyodide-314.0.8+runner:<runnerDigest[:16]>` (runner digest = shim + runner SHA-256 pins, bridge protocol version, WASM and glue pins), `runtime pyodide-wasm-browser`. A server revision can never collide with it |
| Envelope (`browserOfficial.envelope.ts`) | `origin BROWSER`, `processingSource browser-official-pipeline`, `trust UNTRUSTED_CLIENT_RESULT`, `canonicalAdmission BLOCKED`, `persisted false`                                                                                                                                                                                   |
| Idempotency key                          | SHA-256 of `schema \| demo SHA-256 \| official-sources digest \| runner digest \| WASM SHA-256 \| glue SHA-256 \| Pyodide version \| contract`. Same demo + same runner → same key; any change of official code, shim, runner, bridge protocol or runtime → new key                                                                |
| Artifact binding                         | The envelope is refused (`ENVELOPE_ARTIFACT_MISMATCH`) unless it names exactly the pinned experimental WASM and glue. Callers can override asset **URLs** (lab), never the SHA-256 pins                                                                                                                                            |
| Source pins                              | The worker refuses to run unless the 10 official modules, the shim and the runner match their SHA-256 pins (`verifyOfficialSources`)                                                                                                                                                                                               |
| Binding checks                           | `hot.demo.sha256` = the SHA-256 the service computed; `hot.parser.revision` = the envelope's; `hot.contract_version` = 1; HOT ≤ 8 MiB (server value); all required HOT sections present                                                                                                                                            |
| Missing RAW evidence                     | The runner returns `ok:false`, `error_type RawEvidenceMissing` (→ `CLIENT_PARSE_FAILED`), as `app._parse_durable_request` fails the job ("RAW evidence was not produced")                                                                                                                                                          |
| `upload_id`                              | `browser-local` (no upload exists). A future endpoint would bind its own id                                                                                                                                                                                                                                                        |

## 4. Failures and fallback

**Every refusal is a `ClientParserError` code with a plain-language message** (`clientParseUserMessage`):

- flag off / production build → `CLIENT_PARSER_UNAVAILABLE`;
- size → `CLIENT_DEMO_TOO_LARGE`;
- magic → `CLIENT_DEMO_INVALID`;
- another heavy parse → `CLIENT_PARSER_BUSY`;
- asset integrity → `CLIENT_WASM_INTEGRITY_MISMATCH`;
- official demo errors → `CLIENT_DEMO_INVALID` / `CLIENT_DEMO_CORRUPTED` / `CLIENT_DEMO_UNSUPPORTED`;
- memory → `CLIENT_WASM_MEMORY_FAILURE`;
- timeout → `CLIENT_PARSE_TIMEOUT`;
- cancel → `CLIENT_CANCELLED`.

**The fallback is the official server pipeline, untouched.** No code on this branch changes upload, PGMQ, Railway, the parser or metrics.

## 5. What a production integration would still need (proposal; NOT implemented here)

A browser result is computed on an untrusted machine. Before any browser payload could feed persisted data, the platform would need:

1. **A server endpoint** that accepts the envelope, re-validates it (`validateBrowserOfficialEnvelope` is ready to share), binds it to a real upload or job id, and enforces the idempotency key.
2. **A trust strategy.**
   - (a) Use browser results only as a **preview**, while the server parse stays authoritative. Recommended first.
   - (b) **Sampled server re-verification**: the server re-parses a random share of demos and compares HOT digests. This needs the demo bytes, which defeats part of the bandwidth goal.
   - (c) Accept browser results for non-competitive or private stats only.
3. **Contract work.** `canonical-demo-v3` would need `browser` path states with evidence for each field. The evidence exists for the 3 demos compared in P6; more demos are needed.
4. **Demo retention policy** for re-verification.

These are backend changes. They are outside this mission and documented only.
