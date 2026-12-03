# VGL 7.0 — Final production validation

Date: 2026-12-03. Session `session_012aG79D5h8yCsYxNjWpDaHG`. Validation account: a common user (no Administration link in the menu), in the owner's Chrome, on `https://gamepro.network`. No uploads were made, and no real match was reprocessed.

## Commits, deploys, bundles

| PR   | Merge commit | Gates before merge | Lovable deploy | Client bundle    |
| ---- | ------------ | ------------------ | -------------- | ---------------- |
| #507 | `7d874831`   | 7/7 success        | `9b226b11`     | `index-BOtVVgQT` |
| #508 | `0570cdb1`   | 7/7 success        | `9c5b27aa`     | `index-D65zHSit` |

- Migration `20261203140000_vgl7_tactical_annotations` was applied with the owner's authorization.
  - RLS is on, with 4 policies.
  - `anon` has no grants.
  - IDOR probe: an insert by another authenticated user was refused, and 0 rows were visible to that user.
- Railway after the deploys:
  - `/health` → `{"status":"ok"}`;
  - `/version` → demoparser2 `0.42.2`, commit `4f7466ec448e…`, `declared_revision_matches: true`. This is unchanged.

## Integrity (before vs after the deploys)

The md5 fingerprints are identical before and after:

| Table                    | Rows | Fingerprint                                                                          |
| ------------------------ | ---- | ------------------------------------------------------------------------------------ |
| `player_dna_snapshots`   | 35   | `1be4a89f…` (ids)                                                                    |
| `matches`                | 21   | `4f7e3337…` (ids plus scores)                                                        |
| `match_metrics`          | 20   | `8c854d64…` (kills / ADR)                                                            |
| `player_score_snapshots` | 0    | — (the table is empty in production; `pro-score-v1` is computed and was not touched) |

`tactical_annotations` ended with 0 rows: the test drawing was deleted through the UI.

## Routes and results

| Area                 | Check            | Result                                                                                                                                                                                                                                        |
| -------------------- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/replay` (Nuke)     | Event markers    | Smoke, HE, opening kill, trade death, plant and defuse markers all present.                                                                                                                                                                   |
| `/replay` (Nuke)     | Jumps            | First kill, first death, plant, defuse and last event are present; plant → 47.3 s.                                                                                                                                                            |
| `/replay` (Nuke)     | Layout and text  | Trail drawn. Map 815 px plus a 340 px panel. No horizontal overflow; no text under 12 px.                                                                                                                                                     |
| Match Room → Map     | Movement panel   | 34 route polylines; 127 presence cells; Upper/Lower level selector.                                                                                                                                                                           |
| Match Room → Utility | Detonation map   | 65 points on the default level. Label: "68 de 99 granadas com ponto de detonação no radar · 31 sem posição registrada".                                                                                                                       |
| Match Room → Duels   | Mini replay      | Opens (window 52–93); "open full" goes to `tab=replay&round=1&tick=5795`.                                                                                                                                                                     |
| Match Room → Deaths  | Mini replay      | Death sheet, round 1: the mini replay opens (window 94–135).                                                                                                                                                                                  |
| Moments              | Mini replay      | "Ver no mini replay" renders an SVG mini replay; "open full" goes to the Match Room replay.                                                                                                                                                   |
| Replay from a moment | Tactical drawing | Toggle present. Arrow drawn (1 shape), title set, saved ("Desenho salvo"). After a reload: listed, opened (1 shape loaded), deleted (list empty).                                                                                             |
| Match Room → Rounds  | Economy flow     | 23 round bars, own team vs enemy. Unmeasured buys are labelled "compra não medida", and a missing equipment value is a dashed gap. Clicking round 5 opens `#round-5`. No overflow; no text under 12 px.                                       |
| Player DNA           | Evidence links   | `decision_making` → `/rounds`, `/moments`.                                                                                                                                                                                                    |
| i18n                 | Languages        | pt-BR, en ("Player focus · You", "JUMP TO First kill…") and fr ("Joueur suivi · Vous", "ALLER À Première élimination…") checked in production; no raw keys. es and pt-PT are covered by `vgl7I18n.test.ts`. The locale was restored to pt-BR. |
| Console              | Errors           | None on the replay, duels or deaths routes.                                                                                                                                                                                                   |

## Not validated / not done

- Mobile and tablet on real devices, and an installed mobile PWA: not tested. The owner's Chrome window was minimized and was not resized.
- Edge: not tested.
- Lineup library: not implemented. It needs curated content, and the demos do not contain throw positions with an intent.
- Coach integration of the VGL 7.0 views: not done. It needs a prompt change, which was not authorized.
- Grenade arcs, HP and armour: these are not in any contract, and they are not drawn.
- Raio-X, Performance, Evolution and Arsenal deep links: only the DNA evidence links were added.
