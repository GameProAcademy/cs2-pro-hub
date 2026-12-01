# Steam Auto-Import 2.0 — ADR: discovery, acquisition and security (Phases 2–5)

Status: **accepted (implemented behind `STEAM_AUTOIMPORT_ENABLED`, default OFF)** — 2026-12-01.
Supersedes the "BLOCKED" conclusion of `PHASE2_GC_FEASIBILITY.md` for the _user-session_ route; the
server-side Game Coordinator route stays rejected.

## 1. The problem split in two

| Step            | What it gives                                             | Who can do it                                                                          | Implemented with                                               |
| --------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **Discovery**   | Match Sharing Codes of the player's new matchmaking games | Server, with the player's Game Authentication Code + our Web API key                   | `GetNextMatchSharingCode` (Phase 1 client), cron + manual sync |
| **Acquisition** | The `.dem.bz2` replay of each match                       | Only a **logged-in Steam session** (Game Coordinator, or the player's Steam web pages) | Browser companion extension in the player's own browser        |

A share code alone never yields a demo URL: the replay host (`replayN.valve.net`) is only known to
the Game Coordinator or shown on the player's own "Personal Game Data" pages. We do **not** construct
or guess replay URLs.

## 2. Evidence for acquisition through the player's own browser session

- Valve lists recent matches with a **"Download GOTV Replay"** link on
  `steamcommunity.com/my/gcpd/730?tab=matchhistorypremier` (also `matchhistorycompetitive`,
  `matchhistorywingman`); the file is a `.dem.bz2`; Valve keeps replays only for a limited time.
- Leetify's open-source, now archived, extension `leetify/leetify-gcpd-upload` (MV3) did exactly this:
  it requested `https://steamcommunity.com/my/gcpd/730?ajax=1&tab=…&continue_token=…` with the
  browser's own cookies, parsed `td.val_left` → `table.csgo_scoreboard_inner_left`, accepted only
  `^https?://replay\d+\.valve\.net/730/\d+_\d+\.dem\.bz2$`, refreshed an expired Steam web session with
  `https://login.steampowered.com/jwt/refresh?redir=…`, and stopped paging once demos were older than
  30 days. (Source read on 2026-12-01: `src/gcpd.ts`, `src/offscreen/dom-parser.ts`, `manifest.json`.)
- The match id in the replay file name equals the `matchId` decoded from the share code, so discovery
  (History API) and acquisition (GCPD) correlate on `valve_match_id` without guessing.

## 3. Options compared

|                                          | A. Bot service account                                    | **B1. Browser extension (chosen)**                                | B2. Desktop agent                            | C. Assisted                           |
| ---------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------- | ------------------------------------- |
| Credentials on our side                  | Bot user + password + shared_secret on the server         | **None**                                                          | None (local Steam client)                    | None                                  |
| Player's Steam session leaves the device | n/a                                                       | **No** — fetches run inside the browser                           | No                                           | No                                    |
| Works for                                | Any player who shared codes                               | Players with the extension, logged into Steam in that browser     | Players running the agent + Steam client     | Everyone                              |
| Valve ToS / ban risk                     | High (automated GC client, one account for everyone)      | Low — the player reads his own pages, same as clicking "Download" | Medium (GC protocol from a 3rd-party client) | None                                  |
| Install friction                         | None for players                                          | One extension                                                     | Native installer, updates, OS signing        | None                                  |
| Pipeline reuse                           | Needs server download + decompress (worker/parser change) | **Uses the existing browser upload flow unchanged**               | Same                                         | Same                                  |
| Decision                                 | Rejected (not built, not configured)                      | **Implemented**                                                   | Not now (higher cost, same reach)            | Kept as fallback, labelled "assisted" |

Why the extension over a desktop agent: identical security property (session never leaves the
device), but no native code, no installer signing, no Steam-client protocol, and it reuses the page's
authenticated upload, so the agent never needs any CS2 PRO credential.

Why **not** A: requires storing a Steam password/2FA secret on the server, one account multiplexing
all players' GC requests (rate limits, bans), and a server-side `.dem.bz2` path that would touch the
worker/parser contract. The master prompt forbids creating/configuring such an account without a
specific decision; nothing was created.

## 4. Architecture

```
            server (TanStack server fns, service role)                 player's browser
 ┌──────────────────────────────────────────────────────┐   ┌──────────────────────────────────────────┐
 │ connectSteamMatchHistory: validate codes with Valve  │   │ /steam-import page (logged-in CS2 PRO)   │
 │  → AES-256-GCM(auth code) → steam_history_authoriz.  │   │   │ postMessage (same window/origin)     │
 │ cron / sync now: GetNextMatchSharingCode walk        │   │   ▼                                      │
 │  → steam_discovered_matches (persist, then cursor)   │   │ content.js ──► background.js (MV3)       │
 │ reportSteamGcpdMatches: SteamID == OpenID-verified?  │◄──┤   allow-listed fetches with Steam cookies│
 │  → availability facts → list of ids to acquire       │   │   GCPD pages · profile XML · replay file │
 │ linkSteamDemoUpload: job owned? → link + source=steam│◄──┤ bunzip2 (worker, CRC) → PBDEMS2 check    │
 └──────────────────────────────────────────────────────┘   │ submitDemo() = EXISTING upload flow:     │
             existing pipeline (unchanged) ◄────────────────┤ hash → createDemoUpload → bucket → enqueue│
 demo_jobs → Railway parser → RAW/CANONICAL → matches → DNA/Coach └──────────────────────────────────────┘
```

### Pipeline integration (no second pipeline)

- The acquired file is a normal `File` passed to `submitDemo()` — the same function `/upload` uses —
  so hashing, `createDemoUpload` (quarantine check, `reserve_demo_upload`, parser-upgrade attempts),
  private-bucket TUS upload, `enqueueDemoJob`, admission gates, Railway parsing, attestation, RAW/
  CANONICAL, Match Identity Resolver, Player DNA and AI Coach are all untouched and all apply.
- Duplicates: content-addressed by SHA-256 in `reserve_demo_upload` (a Steam demo already uploaded
  manually returns the existing job; it is linked, not re-processed).
- Provenance: `steam_discovered_matches.demo_job_id` + `uploads.source` moved from the default
  `manual` to `steam` (only from `manual`; any other label is never overwritten).
- Processing state shown to the player is read from `demo_jobs` at query time — never copied.

### Security model

- Game Authentication Code: POST body over HTTPS → format check → **proven with Valve before storage**
  → AES-256-GCM, 96-bit random IV, AAD = `user_id|steam_id64|v<version>`, key
  `STEAM_HISTORY_ENC_KEY_V1` (server secret, 32 bytes) → never returned (only a 2+2 hint), never logged.
  Missing key = feature fails closed. Valve rejecting the code erases it. Revocation erases it.
- SteamID64: only `readVerifiedSteamId64` (OpenID). The GCPD report carries the browser's logged-in
  SteamID only to **refuse** a mismatch; it is never authority.
- Tables: RLS enabled, no client policy, `REVOKE ALL` from `anon`/`authenticated`; server-only.
- Extension: `permissions: []`; host permissions limited to Steam/Valve; content script only on
  CS2 PRO origins; strict URL allowlist (`allowlist.js`); no storage, no cookie API, no CS2 PRO API
  calls, no credentials of any kind. Replay download uses `credentials: "omit"`, `redirect: "error"`,
  800 MB cap; decompression capped at `MAX_DEMO_SIZE_BYTES` (bomb guard) with block + stream CRC.

### Feature flag and rollout

- `STEAM_AUTOIMPORT_ENABLED` (server env) — anything but `true` = OFF. While OFF, only master admins
  see and use the feature (production validation); scheduled discovery runs only for them.
- Secrets the owner creates (values never shared): `STEAM_HISTORY_ENC_KEY_V1`, `STEAM_AUTOIMPORT_ENABLED`.
  Existing: `STEAM_WEB_API_KEY`.

## 5. Honest limits

- Automatic acquisition happens when the player has CS2 PRO open in a browser with the extension and
  is logged into Steam there (on visit of the import page, at most every 15 min, or "Fetch demos now").
  Discovery itself is fully server-side and periodic.
- Valve keeps replays for a limited, unpublished window; expired matches are shown as "no demo".
- A match without a replay link cannot be identified on the GCPD page (Steam shows no id there); it is
  marked "no demo" only after a _complete_ scan and at least 1 h after discovery.
- The extension is not yet published in the Chrome Web Store (developer "Load unpacked" install);
  publishing is an owner decision (store account, privacy policy).
- GCPD HTML is Valve markup, not an API: if it changes, the reader reports `STEAM_PAGE_UNREADABLE` and
  nothing is submitted.

## 6. Rollback

- Flag OFF (default) hides everything for players and stops scheduled discovery for them.
- Code: revert the PR; the cron block is isolated in a `try/catch`.
- Data: `DROP TABLE` the three new tables (see migration header). No existing table was altered.

## THIRD_PARTY_NOTICES

`src/lib/steam/autoimport/bunzip2.ts` is a TypeScript port of **seek-bzip 2.0.0** (MIT):
Copyright © 2013-2015 C. Scott Ananian; © 2012-2015 Eli Skeggs; © 2011 Kevin Kwok; based on
micro-bunzip by Rob Landley and bzip2 by Julian Seward; CRC32 from jbzip2 © 2011 Matthew Francis (MIT).
Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense,
and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so,
subject to the following conditions: The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS",
WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED.

Verification of the port (2026-12-01, local): a real 112,183,291-byte CS2 demo compressed with
`bzip2` and decompressed by the port gives SHA-256 `985f5b78…a5` = the original, header `PBDEMS2\0`,
15.4 s in Node. The upstream package produced the same hash (14.0 s).
