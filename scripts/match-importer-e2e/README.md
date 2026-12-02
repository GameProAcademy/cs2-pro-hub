# Match Importer E2E harness (manual, local only)

Runs the **real** extension (`extensions/match-importer`) in Chromium against local fakes of
`steamcommunity.com` and `replayN.valve.net`, with the **real** page code (`companion.ts`,
`acquire.ts`, `bunzip2.ts`). Nothing touches Steam, Valve, Lovable Cloud or production.
Only the CS2 PRO upload is stubbed (it hashes the file it would submit).

```
sudo python3 scripts/match-importer-e2e/run.py path/to/real.dem ok        # happy path
sudo python3 scripts/match-importer-e2e/run.py path/to/real.dem mismatch  # other Steam account
sudo python3 scripts/match-importer-e2e/run.py path/to/real.dem login     # Steam logged out
sudo python3 scripts/match-importer-e2e/run.py path/to/real.dem corrupt   # damaged replay
sudo python3 scripts/match-importer-e2e/run.py path/to/real.dem vanity    # /id/<vanity> profile
```

Results of 2026-12-01 (Chrome for Testing 153, real 112,183,291-byte CS2 demo): see
`docs/steam-auto-import/CHECKPOINT.md` § "Companion E2E (simulated Steam, real extension)".

Gamers Club modes (`gc_ok`, `gc_mismatch`, `gc_expired`, `gc_interrupted`, `gc_login`) serve the given
`.dem` uncompressed as the Gamers Club demo and use `harness_gc.ts`. Results of 2026-12-02 (real GC demo,
148,653,731 bytes): `docs/match-importer/CHECKPOINT.md`.
