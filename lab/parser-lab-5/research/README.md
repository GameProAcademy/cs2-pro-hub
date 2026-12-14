# Lab 5.0 — research harness (experimental, not wired to any app path)

Reproduces the measurements in `docs/parser-lab/PARSER_LAB_5_RESEARCH_REPORT.md`.
Nothing here is imported by the app, the lab server, or the official parser.

- `bench/extract.mjs` — cs2parser 3.1.1 (Node): events, positions and economy at the official sample ticks; time/RSS.
- `bench/driver.mjs` + `web/` — Chromium (Playwright) page: cs2parser in a dedicated Worker / main thread, with and without `pipeline`; /proc RSS of every Chrome process.
- `bench/cmp2.py`, `bench/cmp3.py` — tick-level comparison with the official HOT output (no silent adaptation).
- `bench/aim.mjs` — eye-angle bit equality against the official aim observations.
- `bench/cancel.mjs` — cancellation and reuse.
- `bench/cg.sh`, `cgrun.sh`, `ab.sh` — container cgroup memory limits; Lab 4.0 A/B (base / Lab 4.0 / no prefetch).
- `parity/` — demoparser2 (native, CPython) `parse_ticks` with the 90 contract props vs cs2parser fields.
- `results/` — raw outputs.

Paths are absolute to the research container (`/tmp/l3/test60.dem`, `/tmp/l4/cpy_base_1.json`, ...);
the demos are the public test demos already used by Lab 3/4 and are not committed.
