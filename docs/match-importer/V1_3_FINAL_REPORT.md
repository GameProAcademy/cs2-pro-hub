# Match Importer 1.3.0 — final report

**Status: IMPLEMENTED BUT PARTIALLY VALIDATED — external validation required (store review, real player sessions).**

## Executive summary
The player now imports from the extension popup: select up to 3 demos (Steam, Gamers Club) or a ready FACEIT
download, click once, follow real progress (popup can be closed), open the analysis. The import is executed by
the player's open, signed-in CS2 PRO tab with the existing importers and upload pipeline; the extension never
handles a CS2 PRO credential and never uploads by itself.

## Architecture
Initial: popup → opens `/upload?import=…` → second click on CS2 PRO.
Final: popup → `chrome.runtime.sendMessage` → worker (`background.js`, state in `chrome.storage.session`) →
`chrome.tabs.sendMessage` → content script → page bridge (`src/lib/importer/directBridge.ts`, mounted by the
authenticated shell via `DirectImportBridge.tsx`) → `runDirectImport` (`src/lib/importer/directImport.ts`) →
existing `acquireSteamDemos` / `acquireGamersClubDemos` / `importFaceitOffer` → `submitDemo` (SHA-256 →
createDemoUpload → private storage → enqueueDemoJob) → `pollJob` → events back the same way.
Decisions and alternatives: `V1_3_AUDIT.md`.

## Security
- No credential, cookie or token in the extension; requests carry a UUID, the platform and up to 3 keys.
- Server-side identity unchanged: the selection only narrows the server's `acquire` list (`only`).
- Worker accepts page messages only from CS2 PRO origins and progress only from the tab that received the
  request; only the extension's own pages can start imports; the content script pushes to the page only messages
  from the extension's own worker.
- No signed-in tab → CS2 PRO opens on its sign-in; the page asks the player to confirm a resumed request.
- Session state writes are serialized (a stale write can no longer overwrite a newer state — found by the E2E).

## Platform behaviour
- **Steam**: "Buscar minhas partidas" → server-approved matches with a replay (map, date) → tick ≤ 3 → import.
  Replays are decompressed in the page (bzip2) as before.
- **Gamers Club**: same flow; only demos the server approves and that are still available.
- **FACEIT**: offers from downloads the player made with FACEIT's button (unchanged compliance model); one click
  per ready offer; expired offers fail as expired.

## Files changed
Extension: `manifest.json` (1.3.0), `background.js`, `content.js`, `core/direct.js` (new), `core/i18n.js`
(+37 keys × 5 locales), `popup/*`, `_locales/*` (descriptions).
App: `src/lib/importer/directImport.ts`, `directBridge.ts` (new), `src/components/integrations/DirectImportBridge.tsx`
(new), `AppShell.tsx` (mounts it), `src/lib/steam/autoimport/acquire.ts` and `src/lib/importer/gamersclub.ts`
(`discover…` + `only` + `signal`), `src/i18n/locales/mi13/*`, `src/routes/extension-privacy.tsx`.
DB changes / migrations: **none**. Parser / Railway: **untouched**.

## Tests
- `src/lib/importer/__tests__/directImport.test.ts` (7), `extensionV13.test.ts` (11 — real `background.js` in a VM),
  updated `extensionV12.test.ts`, `faceit.test.ts`. `vitest run src/lib/importer` → 55/55.
- Packaged-build E2E (`scripts/match-importer-e2e/run_v13.py`, Chrome for Testing 158, packaged ZIP SHA-256
  `5e8dd565…84ad`, real 112,183,291-byte CS2 demo): **20/20** — unsupported page; list without a signed-in tab;
  GC list (server-approved only); GC import with the popup closed (exact demo SHA-256 submitted, neutral name);
  result link after reopening; Steam list + import (real bz2) → already imported; FACEIT real Chrome download →
  one request on double click → already imported; cancel during upload → cancelled, nothing committed;
  signed out → CS2 PRO opened → sign-in → page confirmation → imported; popup in en, pt-BR, pt-PT, es, fr.
  Evidence: `store/1.3.0/e2e/`.

## Release package
`store/1.3.0/cs2pro-match-importer-1.3.0-webstore.zip` (45,611 bytes, SHA-256 in `SHA256SUMS.txt`), screenshots
per locale, promo tile, icon, `LISTING.md`, `../CHROME_WEB_STORE.md` (permissions, data use, steps).

## Compatibility
`MATCH_IMPORTER_VERSION` stays `1.0.0` until the owner confirms the store published 1.3.0 (procedure in
`CHROME_WEB_STORE.md`). Older extensions never send direct-import messages; the bridge only answers them.

## Owner actions remaining
1. Upload the 1.3.0 package and listing in the developer dashboard and submit for review.
2. After approval: confirm, then the version constant is raised in a separate PR.
3. (Optional) real-session check with a real Steam / GC / FACEIT account.

## PRs, merges, deployment
Filled in `docs/CS2_PRO_CONTINUITY_CHECKPOINT.md` and the mission report once merged and deployed.
