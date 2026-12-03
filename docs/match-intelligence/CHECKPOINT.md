# Checkpoint — Steam Dual Connect · Import environment · FACEIT Match Intelligence

Last updated: 2026-12-03 (session `session_012aG79D5h8yCsYxNjWpDaHG`). Architecture: `README.md`.

## Audit findings (before the code)

- **Codes vs extension.** The extension path never needed the codes on the server
  (`reportSteamGcpdMatches` checks the flag, the verified SteamID and the account match). Only
  the UI disabled it without codes. Both paths share `steam_discovered_matches`
  `UNIQUE(user_id, valve_match_id)`.
- **FACEIT in production.** On 2026-12-03, 8 `faceit_sync_jobs` were completed, there were
  0 `match_sources` with `source='faceit'`, and all 21 matches came from demos. There is no real
  FACEIT match to associate a demo with, so association is tested with controlled fixtures and
  with facts from a real FACEIT demo, as allowed by the prompt §7.
- **Automatic convergence** uses only graph-proven SteamIDs, and a test enforces that no SteamID
  is derived from the FACEIT payload. This was kept. FACEIT `game_player_id` is used only as
  evidence for the explicit, player-initiated association.
- **Protected file.** `src/lib/pipeline/client.ts` is byte-pinned (`uploadProtectedFlows`). A
  change to it was reverted, so the Match Room hashes the file once more inside `submitDemo`.

## Implemented

All items below are implemented and tested. Their production status is in the "Production" table.

| Front | Main item                                                                                                                                                                                                                            |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A     | Two independent methods on `/steam-import` (`methods.ts`). The extension no longer requires codes: "import now" and auto-run on visit depend only on the verified Steam.                                                             |
| B     | `importEnvironment.ts` + `useImportEnvironment.ts`: one shared handshake. Contextual cards (`ImporterEnvironment.tsx`) on Connected Accounts, Steam method 2 and the Gamers Club panel. The summary shows "Available on a computer". |
| C     | FACEIT snapshot in sync; `consolidation.ts`; `association.ts`; `requests.server.ts` hooked into `jobs.server.ts`; `matchIntelligence.functions.ts`; `MatchDemoIntelligence.tsx` in the FACEIT room and the demo room summary.        |
| DB    | `20261203100000_match_demo_requests`, applied in production with owner authorization. Verified: RLS on, 0 policies, no anon/authenticated privileges, service_role read/write, registered. `matches` = 21, unchanged.                |
| i18n  | New module `src/i18n/locales/msi/` in all 5 locales (pt-BR, en, es, fr, pt-PT).                                                                                                                                                      |

## Tests (evidence, by kind)

| Kind                                                       | What                                                                                                                                                                                                                                                       | Result                                                                  |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Unit                                                       | `environment/importEnvironment` (14 cases: every row of §3.2, PWA desktop with and without a bridge, tablets, iPadOS, bridge-not-name)                                                                                                                     | pass                                                                    |
| Unit                                                       | `steam/autoimport/methods` (states of both methods; never "installed" without an answer)                                                                                                                                                                   | pass                                                                    |
| Unit                                                       | `matchIntelligence/consolidation` (§9.4: 18/21, 18/18, not measured, zero vs value, null, unvalidated, invalid, partial extraction, pending, re-processing determinism, coverage cases A–F)                                                                | pass                                                                    |
| Unit                                                       | `matchIntelligence/association` (attach, map, time, other player's demo, score, roster, substitution 8/10, no-roster proof, unverifiable)                                                                                                                  | pass                                                                    |
| Unit                                                       | `matchIntelligence/faceitSnapshot` (valid SteamIDs only; merge keeps other players and old values)                                                                                                                                                         | pass                                                                    |
| Real demo + controlled fixture                             | facts parsed locally from a real FACEIT demo (`demo-faceit-dust2.dem`, demoparser2 0.42.2; pseudonymised roster) checked against controlled FACEIT records: attach / other match / other map / player not in demo                                          | pass — no real FACEIT correspondence is claimed                         |
| Rendered UI (SSR)                                          | Match Importer card per environment: phone, phone app, desktop app with and without a bridge, desktop without extension, detecting; translated in 4 other locales                                                                                          | pass                                                                    |
| Browser (real extension 1.0.0, Chromium for Testing, Xvfb) | Normal tab: handshake ok, version 1.0.0, disallowed URL → `URL_NOT_ALLOWED`. Without the extension: no answer. `PWA.install` + `PWA.launch` through CDP succeeded, **but the launched window reported `display-mode: browser`** in this Linux test browser | Tab: proven. **Standalone desktop app: NOT proven here** (see Pending). |
| Full suite                                                 | `vitest run`: all pass except `uploadLifecycleConcurrency` (needs a disposable PostgreSQL; fails on `main` locally too)                                                                                                                                    | as noted                                                                |

## Production (2026-12-03)

- PR #503 merged with 7/7 checks green on `main` `effb2f3d`. Lovable synced `effb2f3d`;
  deploy `73caa56f`; public bundle `index-DYIS13NQ`.
- Railway: `/health` ok; `/version` demoparser2 0.42.2, build `git:4f7466ec`,
  `declared_revision_matches: true`. Unchanged and not redeployed.
- Checked in production with the session open in the owner's Chrome. That session has **no**
  "Administração" link; Steam is not connected, FACEIT is connected and 12 matches are visible.

  | Page                  | What was seen                                                                                                                                                                                                                                                                                        |
  | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `/steam-import`       | Title "Steam — conectar sua conta". Two methods: `codes:not_configured` and `extension:not_installed`. Method 2 shows "Disponível depois do passo 1", since Steam is not verified on this account. The coexistence note is present. No admin-preview notice.                                         |
  | `/connected-accounts` | Desktop Chrome without the extension: install steps, download `/downloads/cs2pro-match-importer-1.0.0.zip` and "Já instalei — verificar de novo" are shown. No environment notice, which is correct on desktop. The Gamers Club "import" button is visible. Summary shows extension "Não instalada". |
  | A demo Match Room     | Renders. All server functions return 200. The intelligence card is not shown, because that match has no FACEIT source.                                                                                                                                                                               |

- Database: `match_demo_requests` holds 0 rows. FACEIT has 0 matches in production, so the demo
  invite cannot appear for anyone yet. That is the correct behaviour: there is no FACEIT match
  to complete.

## Owner confirmations (2026-12-03, 09:52 BRT)

- **Desktop PWA + extension: works.** In the owner's installed "CS2 PRO AI Coach" app window on
  Windows, the extension list shows "CS2 PRO — Match Importer" with full access, and `/steam-import`
  shows Method 2 as "EXTENSÃO INSTALADA", with "Extensão CS2 PRO — Match Importer ativa (v1.0.0)"
  and "Buscar demos agora". The bridge answers inside the installed app window, so the normal flow
  is shown there, as designed. Evidence: the owner's screenshots.
- **Chrome Web Store: approved and public.** Developer console: "CS2 PRO — Match Importer",
  version 1.0.0, status "Publicada - público", item id `ofmepknbbknjckefipocnmgecalcdegg`,
  https://chromewebstore.google.com/detail/ofmepknbbknjckefipocnmgecalcdegg. The app's install
  instructions now point to the store (`MATCH_IMPORTER_STORE_URL`). The developer-mode ZIP is no
  longer offered in the UI; the file is still served so old links keep working.

- Published: #505 merged (`3158ff59`), deploy `955929c5`, bundle `index-C2XVlzJd`. In production
  the store id is in the shipped chunk. In the owner's Chrome, where the extension is now
  installed, the card shows "Ativa · v1.0.0" and no `.zip` link is offered.

## Pending (real, not hidden)

1. ~~Desktop PWA + extension on a real installed app window~~ — confirmed by the owner (see above).
   Kept for history:
   - What was not achieved: the automated test could not open a true standalone window.
   - How the code behaves: it decides by the handshake, so it is correct either way.
   - What the owner can do to confirm: open the installed CS2 PRO app on the PC and go to Contas
     Conectadas. The card says "Ativa vX" if the bridge works there, or "Para importar demos,
     abra o CS2 PRO no navegador" if it does not.
2. **Phones and tablets.** No physical Android or iOS device was used. The evidence is unit tests
   plus rendered markup.
3. **Real E2E.** There is no FACEIT match in production and no fresh Steam match, so these were
   not run:
   - demo → FACEIT match association in production;
   - a real Steam import by the extension without codes.
4. **ELO before/after** is not read by the current FACEIT integration and is not consolidated.
