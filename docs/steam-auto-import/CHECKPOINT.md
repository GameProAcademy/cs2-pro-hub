# Steam Auto-Import 2.0 — checkpoint

Real state verified 2026-12-01 14:10 BRT: `main` = `a300d472` (merge of #484; feature commit
`05a2a8df`); checks on `a300d472` green except the known duplicate "H.3-E activation gate" push run;
deploy `90f2aff9` (bundle `index-Ch4jMlg-`) from the previous session.

| #   | Item                                                                          | State                                                             | Evidence                                                           |
| --- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| 0   | Audit                                                                         | PASS                                                              | `PHASE0_AUDIT.md` (Railway `/version` NOT_TESTED)                  |
| 1   | History API client + admin probe                                              | PASS (code, CI, prod gate)                                        | #484; `historyApi.test.ts`, `historyProbe.test.ts`                 |
| 1   | History API real proof                                                        | **BLOCKED — owner has no eligible recent Valve match**            | `PHASE1_HISTORY_API.md`                                            |
| 2   | Acquisition route                                                             | Decided: browser companion (user session); server GC/bot rejected | `ACQUISITION.md`                                                   |
| 3   | Encrypted persistence                                                         | Implemented (this PR)                                             | migration `20261201140000`, `crypto.server.ts`, `crypto.test.ts`   |
| 4   | Incremental discovery (cron + manual, cursor-safe, revocation)                | Implemented (this PR)                                             | `sync.server.ts`, `sync.test.ts`, cron block in `pipeline-cron.ts` |
| 5   | Acquisition (extension, bunzip2, GCPD reader, upload via existing flow, link) | Implemented (this PR)                                             | `extensions/steam-companion`, `acquire.ts`, `bunzip2.ts`, tests    |
| 6   | UI `/steam-import` (3 guided steps, status, list) + entry points              | Implemented (this PR)                                             | `SteamAutoImport.tsx`, `UX_REFERENCES.md`                          |
| 7   | Production E2E with a real Valve demo                                         | **BLOCKED — needs an eligible match + owner actions (below)**     | —                                                                  |

Tests separated:

- **Simulated** (unit/integration, CI): codec, History API classification, crypto, cursor/idempotency/
  revocation/backoff, scheduler flag gating, GCPD reader, acquisition orchestration, extension
  allowlist, source guarantees, bzip2 vectors produced by libbzip2.
- **Real, local** (not CI): bzip2 port on a real 112 MB CS2 demo → identical SHA-256.
- **Real, production**: pending (see owner actions).

Migration `20261201140000_steam_autoimport_history` is in the repo but **NOT applied** to Lovable Cloud:
the session's permission guard refused the production DDL (2026-12-01). Until it is applied, the code
degrades safely: status shows "not configured", connect refuses before calling Valve, the cron step
finds nothing due (`42P01` → empty).

Owner actions still needed (each depends only on him): 0. Approve applying the additive migration (or apply it via Lovable) — then it gets registered in
`supabase_migrations.schema_migrations`.

1. Create secrets in Lovable Cloud: `STEAM_HISTORY_ENC_KEY_V1` (32 random bytes, base64 or 64 hex) —
   without it the feature refuses to store any code. Leave `STEAM_AUTOIMPORT_ENABLED` unset/false.
2. When he has a Valve matchmaking match ≤ 1 month old: open `/steam-import` as admin, connect with his
   own codes (never sent to Claude), install the companion extension (developer mode) and run
   "Buscar demos agora". This is the E2E proof.
3. Decide if/when to publish the extension in the Chrome Web Store.

Secrets named (no values): `STEAM_WEB_API_KEY` (existing), `STEAM_HISTORY_ENC_KEY_V1` (new),
`STEAM_AUTOIMPORT_ENABLED` (new, default OFF). FACEIT, Gamers Club, OpenID, parser, worker, Railway and
the `/upload` intake were not changed.

## Production (2026-12-01)

| Stage                   | State        | Evidence                                                                                                                                                                                                                                                         |
| ----------------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Implemented             | PASS         | PR #485                                                                                                                                                                                                                                                          |
| Tested locally          | PASS         | tsc, eslint, 92 feature tests; full vitest except the DB-only test (fails on `main` too locally)                                                                                                                                                                 |
| CI                      | PASS         | 7/7 checks on `9f6e67d3` (incl. F553 R11.2, Main required gates)                                                                                                                                                                                                 |
| Merged                  | PASS         | `main` = `5ab76e01`                                                                                                                                                                                                                                              |
| Published               | PASS         | Lovable deploy `3a713541`, bundle `index-D0bq7hoe` (was `index-Ch4jMlg-`)                                                                                                                                                                                        |
| Validated in production | PARTIAL      | non-admin test account: `/steam-import` shows "not available" (flag OFF); `/upload` keeps `input[type=file][accept=.dem]`; Steam tile shows no import entry. Admin view not exercised (no admin session in the validation browser; Claude never types passwords) |
| Migration applied       | **NOT DONE** | production DDL refused by the session's permission guard; code degrades to "not configured"                                                                                                                                                                      |
| Real E2E                | BLOCKED      | needs the migration, `STEAM_HISTORY_ENC_KEY_V1`, an eligible Valve match and the extension in the owner's browser                                                                                                                                                |
