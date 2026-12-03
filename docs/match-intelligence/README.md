# Steam Dual Connect · Import environment · FACEIT Match Intelligence

Mission of 2026-12-03 (owner prompt "STEAM DUAL CONNECT + FACEIT MATCH INTELLIGENCE +
DESKTOP/MOBILE/PWA EXPERIENCE"). This file describes what the code does **today**. The
evidence for each part is in `CHECKPOINT.md`.

## A. Steam Dual Connect

### Before

`/steam-import` showed three steps in a row:

1. verified Steam;
2. Game Authentication Code + last Match Sharing Code;
3. extension.

The extension's "import now" button and the automatic import on visit were **disabled until the
codes were saved**. The backend never needed the codes for the extension path
(`reportSteamGcpdMatches` checks only the flag, the verified SteamID64 and that the extension's
Steam session belongs to the same account). Only the UI required them.

### Now

The page shows the verified Steam identity first, then two independent methods side by side.
`src/lib/steam/autoimport/methods.ts` derives the state of each method.

|                 | Method 1 — Steam codes                                                                                                            | Method 2 — CS2 PRO Match Importer                                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Needs           | Game Authentication Code + last Match Sharing Code                                                                                | the extension in a desktop Chrome or Edge, signed in to Steam                                                       |
| Who discovers   | the **server**, on a schedule, through Valve's match-history API (`historyApi.server.ts`, cron `sync.server.ts`)                  | the player's **browser**, which reads the Steam pages `/my/gcpd/730` (Premier, Competitive and Wingman tabs)        |
| Downloads demos | no (it only learns that a match exists)                                                                                           | yes: Valve replay `.dem.bz2`, decompressed, then the header is checked                                              |
| Runs when       | automatically, even with the browser closed                                                                                       | when the player clicks "import", or on a visit to the page (at most every 15 min)                                   |
| Secrets         | the Game Authentication Code is stored with AES-256-GCM; the key is in `STEAM_HISTORY_ENC_KEY_V1`; there is no plaintext fallback | none: it uses the existing Steam session, never a password, cookie or Steam Guard code                              |
| States          | `not_configured` · `configured` · `needs_auth`                                                                                    | `desktop_only` · `detecting` · `not_installed` · `installed` · `running` · `done` · `session_unavailable` · `error` |

**Identity.** Both methods are tied to the **OpenID-verified SteamID64**
(`readVerifiedSteamId64`). A player cannot replace a linked account. A Steam session that belongs
to another account gives `STEAM_ACCOUNT_MISMATCH`.

**De-duplication between methods.** Both methods write the same row:
`steam_discovered_matches`, with `UNIQUE(user_id, valve_match_id)`.

- `discovered_via` keeps the first source that found the match.
- Facts the extension reads later (map, start, demo availability) update that same row.

The demo is then de-duplicated twice more:

1. by `uploads`/`demo_jobs` through the file SHA-256: the same file never gets a second job;
2. by the canonical fingerprint in `persist_canonical_observation`.

**What still requires the codes.** Only server-side automatic discovery while the browser is
closed. The codes never download a demo. A player who wants matches discovered and analysed
automatically uses both methods: the codes find the matches, and the extension downloads them on
the next visit.

## B. Import environment (desktop, mobile, PWA)

`src/lib/environment/importEnvironment.ts` is pure: `classifyImportEnvironment`.
`src/lib/environment/useImportEnvironment.ts` is the hook: one shared handshake per page load,
using the existing `detectCompanion` bridge.

How the inputs are read:

- **Device:** `navigator.userAgentData.mobile` when the browser exposes it, otherwise the user
  agent. iPadOS with a Mac user agent is recognised by its touch points.
- **Display mode:** `matchMedia('(display-mode: …)')` for `window-controls-overlay`,
  `standalone`, `minimal-ui` and `browser`, plus `navigator.standalone` on iOS.
- **Extension:** only the real `hello` answer counts. Phones and tablets do not probe at all.

| Environment                                               | `recommendedAction`   | UI                                                                                                |
| --------------------------------------------------------- | --------------------- | ------------------------------------------------------------------------------------------------- |
| Chrome/Edge desktop, extension answered                   | `use_extension`       | normal flow (normal tab, or installed app if it answers)                                          |
| Chrome/Edge desktop, no answer                            | `install_extension`   | install steps, download, "I installed it — check again"                                           |
| Other desktop browser, no answer                          | `unsupported_browser` | use Chrome or Edge                                                                                |
| Installed desktop app, no answer                          | `open_in_browser`     | "To import demos, open CS2 PRO in the browser"; open + copy + the "Open in Chrome/Edge" menu hint |
| Phone/tablet browser (Chrome Android, Safari iOS, others) | `use_computer`        | "Import your demos from a computer"; copy address; no install/import button                       |
| Installed app on a phone                                  | `use_computer_app`    | "You are on CS2 PRO mobile"; copy address                                                         |

Rules the code applies:

- The decision is the bridge, never the browser name. A Firefox that answers would still work,
  and a Chrome that does not answer is never marked "installed".
- An installed desktop app is **not** assumed to be broken: it gets the normal flow as soon as
  the handshake answers there.
- The Steam codes method (server-side) and the rest of the app are never hidden on mobile or in
  the app.
- The "Send instructions to me" action was not built. There is no secure, supported channel for
  it today, so only "copy address" is offered.

## C. FACEIT Match Intelligence

### What existed

There is one canonical match per map. Each source observation is a row in `match_sources`. The
Match Identity Resolver applies the evidence order fingerprint → same source + external id → full
graph-proven roster + map + start. `canonical_source_priority` lets the demo write canonical facts
over FACEIT.

A FACEIT match is auto-attached to a demo (and the reverse) only by a full roster of 10
graph-proven SteamIDs. FACEIT payload SteamIDs are **not** used for that, and that rule is kept.
`match_metrics` is a per-player projection: a demo writes it, and FACEIT never overwrites a match
owned by a demo (`faceitWritableMatchIds`).

### Added

1. **FACEIT snapshot** (`matchIntelligence/faceitSnapshot.ts`, wired in `faceit.sync.server.ts`).
   On every sync, FACEIT's own `match_sources.metadata` stores:
   - `player_metrics[playerId]`: FACEIT's numbers, with nulls kept;
   - `roster_game_ids`: the `game_player_id` SteamID64s that FACEIT reports, validated
     `7656119\d{10}`.

   A later demo overwriting `match_metrics` therefore never erases what FACEIT said.

2. **Field consolidation** (`matchIntelligence/consolidation.ts`).
   - The catalog was audited against the code:
     - FACEIT side: `mapFaceitMatchStatsToMetrics`;
     - demo side: the `match_metrics` columns plus `match_rounds` and `round_events`.
     - FACEIT "rating" is excluded because it uses a different formula.
   - Measurement states: `MEASURED` (0 included), `NOT_MEASURED` (never turned into 0), `INVALID`
     (out of range, non-integer count, or a failed extraction), `PENDING`.
   - Precedence is per field. A **validated** demo with a **measured** value wins for in-game
     facts (kills, deaths, assists, ADR, KAST, HS%, multi-kills, rounds, utility, events, timeline).
     FACEIT wins for competitive context (match id, competition, region).
   - Values are never summed. Both values, the winner, the reason and the divergence flag are
     returned.
3. **Coverage invite** (`evaluateDemoCoverage`). The gains are computed field by field: the
   demo-capable fields that are not measured now. A measured zero is not a gap.

   | Case                | Meaning                                                         | Invite     |
   | ------------------- | --------------------------------------------------------------- | ---------- |
   | A `incomplete`      | FACEIT-only match, the demo adds measured fields                | yes        |
   | B `complete`        | everything a demo measures is already there                     | no         |
   | C `demo_processed`  | a demo is already part of the match                             | no         |
   | D `demo_processing` | a demo for the match is in flight; real job state shown         | no         |
   | E `demo_failed`     | the last demo was refused or failed; reason shown               | yes, retry |
   | F `no_gain`         | no map (series without per-map data) or the match is unfinished | no         |

   The ELO before/after is not consolidated: the current FACEIT integration does not read it, and
   it is not invented.

4. **"Send this match's demo"** from the Match Room (`MatchDemoIntelligence.tsx`):
   1. the file's SHA-256 is computed;
   2. `requestMatchDemo` stores (user, match, sha) in `match_demo_requests` **before** upload, so
      there is no race with the worker;
   3. the **existing** `submitDemo` runs (TUS → job → Railway parser);
   4. `linkMatchDemoJob` attaches the job.
5. **Validation in the pipeline** (`matchIntelligence/requests.server.ts`, hooked into
   `jobs.server.ts` after the resolver and before canonical persistence).
   `evaluateExplicitAssociation` requires all of:
   - the same map;
   - a start within 20 min;
   - the uploader's verified SteamID64 in the demo;
   - no contradicting score (direct or swapped);
   - roster: when FACEIT reported roster accounts, at least 8 of 10 are shared and the uploader is
     in the FACEIT roster. When it did not, map, start and score must all be proven, otherwise
     `UNVERIFIABLE`.

   Only `ATTACH` makes the pipeline persist the demo into the target match. A positive automatic
   decision that points to another match always wins over the player's claim. The outcome
   (`attached` / `rejected` + decision code + signals) is recorded. A failure here never fails the
   job: the demo is then stored like any manual upload.

6. **Match Room, Player DNA and Coach** read the same single canonical match. Its metrics are the
   demo's (demo precedence), the DNA snapshot is refreshed by the job, and the Coach reads the same
   tables, so there is no double counting and no FACEIT + demo sum.

## Database

`20261203100000_match_demo_requests.sql` is applied in production (owner authorization,
2026-12-03):

- one server-only table with RLS enabled and no policies;
- no grants to `anon` or `authenticated`;
- `UNIQUE(user_id, demo_sha256)`;
- FKs to `auth.users` and `matches` with `ON DELETE CASCADE`;
- rollback: `DROP TABLE`.

No existing table, function or policy was changed. The FACEIT snapshot uses the existing
`match_sources.metadata` column.
