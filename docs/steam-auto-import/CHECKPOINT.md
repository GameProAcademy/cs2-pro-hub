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

## Session 2026-12-01 (evening)

- Admin master account in production (`ia@gamepro.academy`): `/steam-import` opens in admin preview;
  **no Steam identity is linked to it** — no account in production has an OpenID-verified Steam
  (only one test account had a _correlated_, unverified one). Step 2 stays locked until the owner
  links Steam (OpenID) on the admin account.
- Status reported "server configuration incomplete" right after the owner created
  `STEAM_HISTORY_ENC_KEY_V1`; a safe diagnostic (`webApiKey`/`encryptionKey: missing|malformed|ok`/
  `storage`, no values) was added to tell which prerequisite is missing.

## Companion E2E (simulated Steam, real extension)

`scripts/steam-companion-e2e/run.py` — the real unpacked extension in Chrome for Testing 153, Steam and
Valve hostnames mapped to local fakes, the real page code; only the CS2 PRO upload is stubbed.
Replay = a real 112,183,291-byte CS2 demo, bzip2-compressed (71,257,260 bytes).

| Scenario        | Result                                                                                                                                                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ok              | detected v0.1.0; 3 tabs + continue token read; same match in 2 tabs downloaded **once**; submitted `steam_<id>.dem`, 112,183,291 B, SHA-256 `985f5b78…a5` = original; expired replay → `REPLAY_EXPIRED`; scan complete; ~16 s |
| URL restriction | 6 forbidden URLs (inventory, `/profiles/…`, other GCPD tab, foreign host, non-`.bz2`, page URL as replay) → `URL_NOT_ALLOWED`, none reached the fake server                                                                   |
| mismatch        | other SteamID logged in → `STEAM_ACCOUNT_MISMATCH`, no download                                                                                                                                                               |
| login           | Steam logged out → refresh attempt → `STEAM_LOGIN_REQUIRED`                                                                                                                                                                   |
| corrupt         | 1 flipped byte → `CRC_MISMATCH`, nothing submitted                                                                                                                                                                            |
| vanity          | `/id/<vanity>` → SteamID from profile XML; submitted with identical SHA                                                                                                                                                       |

Not covered by this harness (needs production + a real match): real Steam markup, real Valve replay
hosts, the real `submitDemo()` upload and server-side de-duplication by SHA-256 (`reserve_demo_upload`).

- Owner could not link his Steam on the admin account after unlinking it from a test account:
  `steam_link_commit` treats ANY row of another player carrying the SteamID (even `disconnected` /
  non-verified) as a takeover. With the owner's request, the SteamID was released on the test
  account's 2 rows (`external_id` → NULL, rows kept, no match data touched), audited as
  `steam_id_released`. Product defect recorded: an unlinked Steam can never be linked elsewhere; a
  permanent fix in `steam_link_commit` (ignore disconnected / non-verified rows, release them inside
  the link transaction) needs owner approval because it touches the OpenID flow.

## Production after #487 (2026-12-01 ~21:00 BRT)

| Stage                             | State    | Evidence                                                                                                                                                                                                                                           |
| --------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CI #487                           | PASS     | 5/5 on `877967d2` (first run failed on a personal e-mail in this file — fixed)                                                                                                                                                                     |
| Merged                            | PASS     | `main` = `17e34208`                                                                                                                                                                                                                                |
| Published                         | PASS     | deploy `4be33562`, bundle `index-BLr4aiUG`                                                                                                                                                                                                         |
| Server config (admin diagnostics) | PASS     | integration enabled, realm https, return URL in realm, endpoint, Web API key, OpenID ready, Web API ready; auto-import storage + encryption key ready. Root cause of the earlier "not configured": secrets only reach the live app after a publish |
| Flag OFF                          | PASS     | admin still sees "admin preview" ⇒ `STEAM_AUTOIMPORT_ENABLED` is not `true` at runtime; players get `disabled`                                                                                                                                     |
| Result popups                     | PASS     | `/profile?connection=steam_error&reason=cancelled` → dialog "Não foi possível conectar a Steam / Você cancelou o login na Steam"; closing it cleans the URL; success overlay (existing) unchanged                                                  |
| `/upload`                         | PASS     | `input[type=file][accept=.dem]`; admin sees the Steam import entry                                                                                                                                                                                 |
| Owner decision                    | recorded | end users can NOT change a linked Steam (SteamID = most trusted identity); the SteamID release above was a one-off test exception                                                                                                                  |
| Next (owner)                      | pending  | link Steam via OpenID on the admin account; then, with an eligible Valve match, connect history + extension → real E2E                                                                                                                             |

## 2026-12-02

- Owner linked his Steam on the admin account via OpenID: `player_identities` STEAM `verified` /
  `openid` (verified 2026-12-02 03:57 UTC), `player_connections` `connected`, SteamID suffix 8385.
  Step 1 of `/steam-import` is now satisfied; step 2 waits for an eligible Valve match.
- Owner decision: connection popups stay **8 s** before closing by themselves (success overlay was
  6 s; the error / Gamers Club dialog had no auto-close).

* Production measurement after #489 (bundle `index-CsP55ljy`): error dialog visible 8.16 s ✓;
  success overlay disappeared after ~1.06 s ✗ — pre-existing defect: cleaning `?connection=` made the
  page pass `provider=null`, which unmounted it. Fixed by latching the provider and decoupling the 8 s
  timer from `provider` (PR after #489).
