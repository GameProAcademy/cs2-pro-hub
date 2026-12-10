# Match Importer 1.3.0 — audit and architecture decision (2026-12-10)

Baseline: `main` 7df6a600 (+ #579–#582). Store item `ofmepknbbknjckefipocnmgecalcdegg` publishes **1.0.0**;
1.2.0 packaged (`docs/match-importer/store/1.2.0`), never submitted. App compatibility constant
`MATCH_IMPORTER_VERSION = "1.0.0"` (`src/components/integrations/MatchImporter.tsx`).

## What existed (1.2.0)

| Piece          | File                                                                                                  | Fact                                                                                                                                                                                                      |
| -------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Service worker | `extensions/match-importer/background.js`                                                             | fetches allow-listed Steam/GC URLs with the browser's own sessions for a CS2 PRO page; tracks FACEIT downloads in `chrome.storage.session`; streams files to the page through a port (1 MB base64 chunks) |
| Content script | `content.js` (CS2 PRO origins only)                                                                   | same-window `postMessage` relay, page → worker                                                                                                                                                            |
| Popup          | `popup/popup.js`                                                                                      | classifies the active tab; **every action opened `/upload?import=…`**, where the player clicked again                                                                                                     |
| Page client    | `src/lib/steam/autoimport/companion.ts`                                                               | `detectCompanion`, `fetchText`, `fetchFile`, `faceitOffers`, `fetchFaceitOffer`                                                                                                                           |
| Importers      | `src/lib/steam/autoimport/acquire.ts`, `src/lib/importer/gamersclub.ts`, `src/lib/importer/faceit.ts` | scan → server report (identity decided server-side, returns `acquire`) → download → prepare → `submitDemo` → link/fail                                                                                    |
| Pipeline       | `src/lib/pipeline/client.ts`                                                                          | `submitDemo`: SHA-256, `createDemoUpload`, private storage, `enqueueDemoJob`, duplicate detection                                                                                                         |

Gap: the popup could not start anything; the player always landed on `/upload` and clicked again.

## Mechanisms evaluated

| Option                                                                                                      | Verdict                                                              |
| ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Extension uploads by itself (own CS2 PRO token)                                                             | **Rejected**: would need CS2 PRO credentials/tokens in the extension |
| Read the Supabase session from the page                                                                     | **Rejected**: token extraction, forbidden                            |
| `window.postMessage` carrying auth                                                                          | **Rejected**: no auth may cross it                                   |
| Deep link `/upload?import=` (1.2.0)                                                                         | Insufficient: still a second click on another page                   |
| **Popup → worker → `chrome.tabs.sendMessage` → content script → signed-in page runs the existing importer** | **Chosen**                                                           |

## Decision

1. **Who initiates**: the player, in the popup (explicit click on "Importar no CS2 PRO (n)" / "Enviar demo para análise").
2. **Authorization**: the click; at most 3 demos per request; selection validated in the worker (`core/direct.js`) and again on the page (`parseDirectRequest`).
3. **Session**: only a page rendered by the authenticated app shell runs the bridge (`DirectImportBridge` in `AppShell`), which announces `appReady`. All server calls use the page's own session; nothing about the session crosses to the extension.
4. **Account ownership**: unchanged — the server's report step (`reportSteamGcpdMatches`, `reportGcMatches`) decides which matches belong to the verified Steam account; the selection can only narrow that list (`only`).
5. **Correlation**: a random request id (UUID). It is a correlation id, never authentication.
6. **Replay / duplicates**: the worker returns the same request for the same running selection; the page handles a request id once per tab session; the pipeline's SHA-256 dedup reports "already imported".
7. **Cancel**: before dispatch locally; after, the page aborts at the next safe point (before download / upload; `submitDemo` signal). A committed upload is never undone.
8. **Expired session / no tab**: the worker opens `https://gamepro.network/upload` (the app's own sign-in gate). After sign-in the page asks the player to confirm before anything runs (`resumed`).
9. **Popup closed**: state lives in `chrome.storage.session`; the import runs in the CS2 PRO page, not in the popup.
10. **Large files**: unchanged transfer path (streamed in 1 MB chunks, 1.5 GB cap in `core/download.js`); no new copy of the demo in the extension.

## Not changed

Parser, Railway worker, RAW/CANONICAL contracts, queue semantics, Score, Player DNA, VGL, RLS, DB schema
(no migration), permissions and hosts of the extension.

## Cannot be verified without external accounts

Real Steam / Gamers Club / FACEIT sessions with a real player, and the Chrome Web Store review.
