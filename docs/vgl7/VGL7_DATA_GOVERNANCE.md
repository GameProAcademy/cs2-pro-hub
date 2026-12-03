# VGL 7.0 — Data governance

Untouched (verified by diff of every VGL 7.0 PR): parser, worker, pipeline (`src/lib/pipeline/**`
except nothing), canonical engine, queues, attestation, retention, Railway, `pro-score-v1`, Player
DNA versions/snapshots, `arsenal-v1`, `cs2.duels.v1`, `cs2.death-*`, `cs2.utility.v1`,
`cs2.economy.v1`, `cs2.moments.v1`. No historical match was re-processed.

## New read models (authenticated GET, caller's own session, same ownership chain as the replay)

| Version                                      | Source (stored, read-only)                                                                        | Meaning                                                                                                                                     | Not                                                                                             |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `cs2.replay-segment.v1` + optional `utility` | `round_events` (`flash`, `smoke`, `he`, `incendiary`) `data.detonation_position` (parser R5.8.30) | detonation POINT of each grenade in the round                                                                                               | not a flight path, not an effect area/duration                                                  |
| `cs2.match-movement.v1`                      | own row of `round_trajectories` (`cs2.round-trajectory.v1`)                                       | ROUTES: observed alive samples joined only when consecutive; SAMPLED PRESENCE: count of alive position samples per 32 px cell, by real side | not time spent, not exposure, not occupancy probability; gaps never bridged; levels never mixed |
| `cs2.utility-detonations.v1`                 | own grenade `round_events` + `round_players.side`                                                 | own detonation points by type/side/round/tick                                                                                               | no arcs; events without a full position are counted, not drawn                                  |

This supersedes the PM1 notes in `docs/reference/SPATIAL_HEATMAP.md` (L02 "no continuous source",
"no utility positions"), written before PM2 trajectories and parser R5.8.30. `spatial-heatmap-v1`
itself is unchanged.

## Presentation-only derivations (pure, tested)

- Trade marker: TRADE_WINDOW_SECONDS (cs2.rounds.v1 definition), only when the round proves its
  tick rate; otherwise none.
- Opening: first kill of the round (excluding `planted_c4`).
- Clutch start: first sample where the focused player is the last observed living player of his
  side with ≥ 1 enemy alive, and EVERY alive flag at that sample is observed.
- Economy flow: equipment value at round start per real side + the existing buy label; UNKNOWN is
  a gap.

## Persistence

`tactical_annotations` (migration `20261203140000`, applied with owner authorization):

- the player's own drawings in radar pixels;
- RLS policies: own rows only; a drawing may only point at a match the player owns
  (`owns_canonical_match`) and at the player's own moments;
- ≤ 200 shapes and ≤ 64 KiB;
- no anon grants and no public sharing;
- persistence runs with the user's client, never the service role.

IDOR check on production: an insert as a different authenticated user was refused, and 0 rows
were visible to that user.
