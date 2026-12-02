# Gamers Club — demo acquisition: what was observed (2026-12-02)

Method: the owner's real Chrome session (Claude in Chrome), read-only requests to the same endpoints the
Gamers Club site calls, plus ONE real demo download authorised by the owner. No Gamers Club credential or
cookie was read, copied or stored. Values that identify people are omitted.

## Facts (proven)

| #   | Fact                                                                                                                                                                                                                          | Evidence                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 1   | "My matches" list = `GET /players/get_playerLobbyResults/{YYYY-MM}/{page}` → `{success, selectDates, data, currentUser, lista, pagination}`                                                                                   | network log of `/my-matches` when switching month                                                                        |
| 2   | The owner's GC account (nick THG) has **0 matches** in every month 06/2025–12/2026 (`pagination.total "0"`)                                                                                                                   | 10 month queries                                                                                                         |
| 3   | Logged-in account = `GET /api/v1/user/me` → `{id, nick, steamid, email, name, …}`; `steamid` is a SteamID64 and equals the owner's OpenID-verified Steam (suffix 8385)                                                        | shape + format check (value not printed)                                                                                 |
| 4   | Recent matches of a player = `GET /api/box/init/{playerId}` → `lastMatches[{id, map, type:"lobby", …}]`                                                                                                                       | public player page network log                                                                                           |
| 5   | Match detail = `GET /lobby/match/{id}/1` → `data "dd/mm/yyyy hh:mm"`, `demoAvailable`, `jogos.map_name`, `jogos.demo` (file name)                                                                                             | match 28291656 (13/11, `demoAvailable:false`, block "Demo expirada"), match 28390000 (29/11, `true`, "Expira em 5 dias") |
| 6   | The "Demo" button has no href; its React handler refetches `GET /lobby/demoDownload/{id}` → `{success, message, demo}` and sets `window.location.href = demo`                                                                 | button onClick + component source read from the React fiber; XHR seen in resource timing                                 |
| 7   | `demo` = `https://demos.gamersclub.com.br/<YYYY-MM-DD__HHMM__1__<matchId>__<map>__<teamA>__vs__<teamB>>.dem` — no query string, no signature; returned even for expired matches                                               | two matches                                                                                                              |
| 8   | The file is a **plain CS2 demo** (`PBDEMS2\0`), no compression: match 28390000 → 148,653,731 bytes, SHA-256 `1742c5fc…4015`, saved by Chrome with the same name                                                               | owner-authorised download, staged and hashed                                                                             |
| 9   | From a gamersclub.com.br page, `fetch(demo)` fails (`Failed to fetch`, no CORS); `no-cors` gives an opaque response → **pages / content scripts cannot read the bytes**; an extension service worker with host permission can | page-context probe                                                                                                       |
| 10  | Non-demo paths on `demos.gamersclub.com.br` redirect to `gamersclub.com.br` (404 page)                                                                                                                                        | `/`, `/robots.txt`                                                                                                       |
| 11  | Official help: demos may take up to 48 h to appear and stay 7 days                                                                                                                                                            | help.gamersclub.com.br "How to download and watch a demo on GC"                                                          |

## Not observed (no evidence → not assumed)

- The shape of `lista` items (owner has no matches): ids are taken only from id-like keys or
  `/lobby/match/<id>` links inside `lista`, and `/api/box/init/{me}` is read too.
- Whether an expired demo answers 404 or redirects: both map to `GC_DEMO_EXPIRED` (redirect off the demo
  host / 404 / 410).
- Size limits beyond the pipeline's own cap (1.5 GB).

## Decision

Automatic acquisition is technically possible → no assisted fallback needed: the Match Importer extension
fetches the endpoints above with the player's own session, the demo file with `credentials: "omit"`, and
the CS2 PRO page validates and uploads it through `submitDemo()`. Identity: the GC session's SteamID64
must equal the OpenID-verified SteamID64 (server rule `gcIdentityDecision`).
