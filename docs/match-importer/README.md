# CS2 PRO — Match Importer

One browser extension (`extensions/match-importer`, MV3, Chrome/Edge ≥ 116) + app-side adapters, one
canonical pipeline.

```
 player's browser                                             CS2 PRO (existing, unchanged)
 ┌──────────────── extension ────────────────┐   ┌───────── CS2 PRO page ─────────┐
 │ adapters/steam.js  adapters/gamersclub.js  │◄─►│ companion.ts (bridge)          │
 │ core/allowlist.js  core/download.js        │   │ steam/autoimport/acquire.ts    │
 │ (own sessions, allow-listed URLs only)     │   │ importer/gamersclub.ts         │
 └────────────────────────────────────────────┘   │ importer/demoFile.ts (dem/bz2/gz│
                                                  │   → PBDEMS2 check)              │
                                                  │ pipeline/client.ts submitDemo() │──► createDemoUpload → bucket (TUS)
                                                  └─────────────────────────────────┘    → enqueueDemoJob → Railway parser
 server: steamAutoImport.functions.ts / gcImport.functions.ts: identity, tracking, job link, origin label
```

| Platform    | Discovery                                                   | File                 | Identity rule (server)                         | Flag (default OFF → admin only) |
| ----------- | ----------------------------------------------------------- | -------------------- | ---------------------------------------------- | ------------------------------- |
| Steam       | History API (server, encrypted code) + GCPD pages (browser) | `.dem.bz2`           | browser Steam session SteamID = OpenID SteamID | `STEAM_AUTOIMPORT_ENABLED`      |
| Gamers Club | `/api/box/init/{me}` + month lists (browser)                | plain `.dem`         | GC session SteamID = OpenID SteamID            | `GC_IMPORT_ENABLED`             |
| FACEIT      | existing OAuth connection (unchanged)                       | — (no demo download) | existing                                       | —                               |

Shared guarantees: no credential/cookie leaves the browser; uploads use the player's own CS2 PRO login and
the existing upload flow (SHA-256 de-duplication → an already uploaded demo is linked to its job, never
reprocessed); processing state shown = `demo_jobs` state; nothing marked processed before the parser.

Docs: `GAMERSCLUB_INVESTIGATION.md` (evidence), `../steam-auto-import/ACQUISITION.md` (Steam ADR),
`CHECKPOINT.md` (state). Harness: `scripts/match-importer-e2e/`.
