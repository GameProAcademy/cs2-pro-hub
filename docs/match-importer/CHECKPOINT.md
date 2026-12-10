# Match Importer (Steam + Gamers Club + FACEIT) — checkpoint

Mission: "Extensão única de importação de partidas" (owner prompt 2026-12-02 03:40 BRT).

## Audit at start (2026-12-02 ~03:45 BRT)

| Item           | State                                                                                                          | Evidence                        |
| -------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| GitHub `main`  | `52767431` (#490), CI green (H.3-E activation gate duplicate push run = known)                                 | check-runs API                  |
| Lovable        | synced `52767431`, published                                                                                   | `get_project.latest_commit_sha` |
| Railway parser | `/health` ok; `/version` demoparser2 0.42.2, build_revision `git:4f7466ec…`, `declared_revision_matches: true` | owner Chrome                    |
| DB             | 61 demo_jobs, 21 matches, 65 uploads; Steam auto-import tables RLS on, 0 policies, empty                       | query_database                  |

## Gamers Club investigation

See `GAMERSCLUB_INVESTIGATION.md`. Automatic acquisition proven possible (plain `.dem`, extension-only).

## Implemented (branch `feature/match-importer-gc`)

- Extension renamed and modularised: `extensions/match-importer` v0.2.0 — adapters (steam, gamersclub),
  core allowlist + shared streaming download (interrupted / incomplete / size cap), popup, icons; package
  `public/downloads/cs2pro-match-importer-0.2.0.zip` (served to players) via `scripts/package-match-importer.sh`.
- App: `src/lib/importer/demoFile.ts` (shared dem/bzip2/gzip + CS2 header), `src/lib/importer/gamersclub.ts`
  (GC adapter: parsers, scan, acquire), `companion.fetchFile`.
- Server: `src/lib/gcImport.functions.ts` (flag `GC_IMPORT_ENABLED`, default OFF → admin only; identity =
  GC session SteamID equals OpenID SteamID; job link; origin `gamers_club`), migration
  `20261202100000_match_importer_gc.sql` (gc_match_imports, RLS, server-only).
- UI: `/connected-accounts` (Central de Integrações: summary, extension card, Steam / Gamers Club (+ GC
  import) / FACEIT cards reused), sidebar "Conectar Contas" (logos colored/gray + text state), Profile keeps
  a shortcut and forwards Steam/FACEIT callbacks; popups (8 s, latched) on the new page.

## Tests

- Unit/integration (CI): `src/lib/importer/__tests__/*`, `src/components/integrations/__tests__/connectedAccounts.test.ts`,
  GC allowlist + e-mail stripping in `steam/autoimport/__tests__/guarantees.test.ts`; full suite: only the
  disposable-PostgreSQL test fails locally (same on `main`).
- Real extension, simulated platforms (`scripts/match-importer-e2e`, Chrome for Testing):

| Mode                                       | Result                                                                                                                                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| gc_ok                                      | v0.2.0 detected; `/me` reaches the page as `{id, steamid}` only; 6 forbidden URLs refused; expired match not downloaded; submitted `gamersclub_28390000.dem` 148,653,731 B, SHA-256 `1742c5fc…4015` = the real GC file |
| gc_mismatch                                | `GC_ACCOUNT_MISMATCH`, nothing downloaded                                                                                                                                                                              |
| gc_expired                                 | redirect off demo host → `GC_DEMO_EXPIRED`, nothing submitted                                                                                                                                                          |
| gc_interrupted                             | connection cut after 5 MB → `DOWNLOAD_INTERRUPTED`, nothing submitted                                                                                                                                                  |
| gc_login                                   | `GC_LOGIN_REQUIRED`                                                                                                                                                                                                    |
| steam ok / corrupt / mismatch (regression) | identical SHA `985f5b78…`; `CRC_MISMATCH`; `STEAM_ACCOUNT_MISMATCH`                                                                                                                                                    |

## Merged and published (2026-12-02)

- PR #491 merged → `main` `88a5e3a8`; Lovable synced `88a5e3a8`, deploy `f82e5bdc`, public bundle `index-CIPZZ5FT`.
- Production checks (admin session): `/connected-accounts` renders title, summary (1/3, Steam connected), extension
  card, Steam/GC/FACEIT cards, GC panel in admin preview; zip `/downloads/cs2pro-match-importer-0.2.0.zip` → 200
  `application/zip`; sidebar order Ver perfil → Conectar Contas → Sair, aria-label states per platform, Steam logo
  colored, GC/FACEIT grayscale; `/profile` shows only the "Gerenciar contas" shortcut; `/profile?connection=faceit_error`
  forwards to `/connected-accounts` and the result dialog closes ≈ 8 s after navigation (8711 ms incl. load);
  `/upload` unchanged (`input[type=file]` accept `.dem`).
- Railway `/version`: demoparser2 0.42.2, build `4f7466ec`, `declared_revision_matches: true` (unchanged).

## Global release (2026-12-02, owner decision)

- Owner decision (2026-12-02 06:21 BRT): release Steam and Gamers Club import to every user without waiting for a
  real E2E with his account (no recent own matches available). Owner recreated `GC_IMPORT_ENABLED=true` and
  `STEAM_AUTOIMPORT_ENABLED=true` in Lovable Secrets; app republished (deploy `db328604`).
- Extension 1.0.0 (store release): published manifest no longer injects on `localhost`; the background only honours
  localhost when the loaded manifest itself does (the harness patches its own copy). `homepage_url` added.
  Packages: `public/downloads/cs2pro-match-importer-1.0.0.zip` (unpacked install) and
  `dist/cs2pro-match-importer-1.0.0-webstore.zip` (manifest at root, for the Chrome Web Store).
- Public privacy policy for the store listing: `/extension-privacy` (pt-BR + en).
- Real extension harness re-run on 1.0.0 with a real GC demo: gc_ok (identical SHA `985f5b78…`, `/me` → `{id, steamid}`,
  6 forbidden URLs refused), ok, gc_mismatch → `GC_ACCOUNT_MISMATCH`, gc_expired → `GC_DEMO_EXPIRED`, corrupt →
  `CRC_MISMATCH`. Tests: 235/235 in steam/importer/integrations.
- Chrome Web Store: Chrome refuses automation on the developer console ("The extensions gallery cannot be
  scripted"); submission is done by the owner with the prepared package and listing material.
- PR #493 merged (`e31d36ab`), deploy `8d9ba48d` (bundle `index-D2s1wKNu`). Production: GC panel without the
  admin-preview notice (flag on), "Baixar extensão v1.0.0", `/downloads/cs2pro-match-importer-1.0.0.zip` → 200
  `application/zip`, `/extension-privacy` served without login. Railway `/health` ok, `/version` demoparser2 0.42.2
  build `4f7466ec` (unchanged). Store assets: `docs/match-importer/store/`.
- Still not proven: a real E2E with a fresh match of a common user (Steam or GC) through upload → Railway parser →
  persistence. Accepted by the owner as a known gap.

## Blocked / pending (not claimed)

- Migration `20261202100000`: first attempt refused by the session permission guard; applied after the
  owner's explicit authorization (2026-12-02): table created, RLS on, 0 policies, `anon`/`authenticated`
  no privileges, `service_role` read/write, registered in `schema_migrations`; demo_jobs 61 / uploads 65
  unchanged.
- Real E2E with the backend: needs a match of the owner's own (GC: ≤ 7 days; Steam Valve: ≤ 1 month)
  and the extension installed in his browser. The owner's GC account has 0 matches; no recent Valve match.
- Release to all players: Connected Accounts page is for everyone; Steam/GC import stay admin-only
  (`STEAM_AUTOIMPORT_ENABLED` / `GC_IMPORT_ENABLED` unset) until real E2E + common-user validation.
- Chrome Web Store: not published (owner decision).

## 1.3.0 — direct import (2026-12-10)
Implemented and packaged; NOT submitted to the store. Audit: `V1_3_AUDIT.md`; report: `V1_3_FINAL_REPORT.md`;
kit: `CHROME_WEB_STORE.md` (1.3.0 section). Packaged E2E 20/20 with a real 112 MB demo.
