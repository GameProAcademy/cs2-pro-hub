# CS2 PRO — Match Importer (browser extension, Manifest V3)

One extension for every platform. It lets CS2 PRO import the demos of **your own** CS2 matches using
**your own sessions in this browser**, and sends them through the normal CS2 PRO upload, so they enter
the same pipeline as a manual upload (SHA-256 de-duplication, parser, Match Room, Player DNA, Coach).

| Platform    | What the extension reads                                                              | Demo file                                                  |
| ----------- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Steam       | your "Personal Game Data" match tabs + profile XML on steamcommunity.com              | `replayN.valve.net/730/…dem.bz2` (decompressed by CS2 PRO) |
| Gamers Club | your account id/SteamID, your recent matches and their demo link on gamersclub.com.br | `demos.gamersclub.com.br/…dem` (plain demo)                |
| FACEIT      | nothing — only the demo download **you** start with FACEIT's own button (v1.1.0)      | `*.faceit-cdn.net/…dem.zst/.gz` (decompressed by CS2 PRO)  |

Design and evidence: `docs/match-importer/` and `docs/steam-auto-import/ACQUISITION.md`.

## Structure

```
manifest.json        MV3 manifest (Chrome ≥ 116, Edge ≥ 116)
background.js        service worker: router, sender checks
adapters/steam.js    Steam URL rules, session refresh
adapters/gamersclub.js  Gamers Club URL rules, /api/v1/user/me reduced to {id, steamid}
adapters/faceit.js   FACEIT demo-CDN rule; reads no FACEIT page or API
core/allowlist.js    the ONLY URLs the extension may fetch = what an adapter accepts
core/download.js     shared streaming download (size cap, interrupted/incomplete detection)
content.js           bridge on CS2 PRO pages only (same window, same origin)
popup/               action popup: current platform, supported platforms, link to Contas Conectadas
icons/               CS2 PRO icons
```

Decompression, validation (CS2 header), SHA-256 and upload run in the CS2 PRO page
(`src/lib/importer/demoFile.ts`, `src/lib/pipeline/client.ts`), so they are covered by the app's tests.

## What it never does

- read, copy or send cookies, passwords, Steam Guard codes or tokens;
- fetch anything an adapter does not allow (`core/allowlist.js`);
- call the CS2 PRO API itself (the CS2 PRO page uploads with its own login);
- forward your Gamers Club e-mail or name (only account id and SteamID leave the extension);
- store anything on disk: `storage` is used only for `chrome.storage.session` (in memory, cleared when
  the browser closes) to keep FACEIT download offers for 15 minutes; no cookies, tabs or history API;
- on FACEIT: use the FACEIT Downloads API or any private endpoint, read faceit.com pages, start a
  download, log in, or touch a CAPTCHA. The `downloads` permission is used only to notice that a
  download **you** started finished on FACEIT's demo CDN; the page only sees an opaque offer id.

## FACEIT flow (v1.1.0)

1. On faceit.com open your match and click FACEIT's own demo download button.
2. When the download finishes and its final URL is `https://*.faceit-cdn.net/…​.dem(.zst|.gz|.bz2)`,
   the extension keeps an offer `{offerId, url, fileName, size, at}` in session memory (max 10, 15 min).
3. In CS2 PRO → Contas Conectadas → FACEIT → "Enviar demo da FACEIT", the page lists offers
   (id, file name, size, time — never the URL) and asks for one by id.
4. The extension re-fetches that same URL with `credentials: "omit"` and no redirects, and streams it
   to the page; CS2 PRO decompresses (zstd/gzip/bzip2), validates the CS2 header and uploads through
   `submitDemo`. Which player is you is decided by the pipeline from your verified SteamID, never by
   nickname or file name.

Known limitation: if FACEIT's CDN link is single-use or requires a cookie, the re-fetch fails with a
network/HTTP error code and nothing is uploaded; the player can still upload the downloaded file
manually at /upload.

## Install

Official listing (published, public):
https://chromewebstore.google.com/detail/ofmepknbbknjckefipocnmgecalcdegg

1. Chrome: open the link and click **Add to Chrome**. Edge: open the same link, accept
   **Allow extensions from other stores**, then click **Get**.
2. Be logged into Steam (steamcommunity.com) and/or Gamers Club in the same browser.
3. In CS2 PRO open **Contas Conectadas**: the extension shows as active. It also works in the
   CS2 PRO app installed on the computer (PWA window), as the owner confirmed on 2026-12-03.

Developer mode (testing an unpublished build only): unzip `cs2pro-match-importer-<version>.zip`,
open `chrome://extensions` / `edge://extensions`, turn on **Developer mode** → **Load unpacked**.

## Update

Installed from the Chrome Web Store, the browser updates the extension automatically after each
new version is approved. A developer-mode install is updated by replacing the folder and clicking
the reload icon on the extension card. The version is shown in the popup.

## Package

`bash scripts/package-match-importer.sh` → `dist/cs2pro-match-importer-<version>.zip`.
