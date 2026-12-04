# VGL 7.0.1 — Tactical Map Experience & AI Coach Intelligence

Session `session_012i4uaf82YyjhPZuSt2ZHhn`, 2026-12-03. Starting point: `main` `9f55075d` (PRs #507,
#508 and #509 merged). There were no concurrent open PRs on these areas. The open PRs were old
docs/ops branches. Production state at the start is described in `VGL7_FINAL_VALIDATION.md`.

## 1. Problems found (with evidence) and causes

All measurements were taken on production `/maps` with Claude in Chrome, as a common account:

| Width | Map column | Zones column | Radar  |
| ----- | ---------- | ------------ | ------ |
| 1024  | 329 px     | 352 px       | 287 px |
| 1440  | 745 px     | 352 px       | 640 px |
| 1920  | 976 px     | 352 px       | 640 px |

| #   | Problem                                            | Cause                                                                                                                                                                                                                       |
| --- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Match Room → Map showed two separate maps          | `RealMatchRoom` rendered `RealHeatmapPage` and then `MatchMovementPanel`.                                                                                                                                                   |
| 2   | Radar small and centred in a large card            | The SVG had `max-w-[640px]` (and the movement SVG `max-w-[720px]`).                                                                                                                                                         |
| 3   | Zones column pressing the map on narrower desktops | The side column was fixed at 22 rem. See the measurements above. In the current production build the column stayed beside the map at every desktop width tested; the real defect is the crushed radar at narrower desktops. |
| 4   | "Selected map" card always showed the best map     | `BestMapIdentity` always rendered `ranking.best` and ignored `h.map`. With no `?map=` in the URL the server used `defaultMap` (supported maps first, then most played), not the best map.                                   |
| 5   | Back and forward did not move between maps         | The `/maps` route always navigated with `replace: true`.                                                                                                                                                                    |
| 6   | Gallery wrapped (7 maps on 5 columns, 2 rows)      | `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5`.                                                                                                                                                                                |
| 7   | Sector names repeated (VGLX regression)            | `sectorName` used `col % 26` on a 32-column grid, so columns 26–31 reused A–F.                                                                                                                                              |
| 8   | Replay names overlapped                            | Each label was drawn at `(x, y − r − 6)` with no collision handling.                                                                                                                                                        |
| 9   | The Coach could not use VGL 7 evidence             | No map ranking, sectors, movement, round or moment in `coach-context-v1`. `NOT_AVAILABLE` still said "player positions / heatmaps (not extracted)".                                                                         |

## 2. What changed

### Map experience

- **Tactical Map Explorer** (`TacticalMapExplorer.tsx`): one radar with four modes.
  - Modes:
    - Eliminações / Mortes come from `spatial-heatmap-v1`, layer KILLS / DEATHS. Each point is the player's own position.
    - Rotas observadas / Presença amostrada come from `cs2.match-movement.v1`.
  - URL: `layer` (unchanged) and a new `mode=routes|presence`. Deep links and the replay links still work.
  - Each mode shows only its own controls and side panel. `MatchMovement.tsx` was rebuilt as `MovementView`, using the same column layout. Gaps are never bridged, and the "Presença amostrada" wording is kept.
- **Layout:** `MAP_MAIN_COLUMNS = lg:grid-cols-[minmax(0,1fr)_clamp(16rem,28%,22rem)]` is shared by every map view, and the radar is `w-full min-w-0 max-w-none aspect-square`.
- **Selected map:** `SelectedMapIdentity` follows the viewed map (`tierOf(ranking, h.map)`, keyed by map so data is never mixed). On arrival `initialMapFor` opens the best ranked map. Picking a map pushes a history entry and keeps compatible filters; filters on the same map replace the entry.
- **Gallery:** one row, using `grid-flow-col auto-cols-[minmax(8.5rem,1fr)]` with internal horizontal scroll and snap. Cards have equal heights.
- **Sectors:** `src/lib/spatial/sectors.ts` uses spreadsheet-style columns (A…Z, AA…AF). It is shared by the UI and the Coach.

### Replay

`src/lib/replay/labels.ts` (`layoutLabels`, pure and tested) places the name labels without overlap:

- priority goes to the focused player, then to the player himself, then to everyone else;
- labels stay inside the radar, and a leader line is drawn when a label had to move away;
- labels are never hidden, and markers and coordinates are never touched;
- markers are focusable buttons with a tooltip.

### AI Coach (`ai-coach-v4`, `coach-context-v2`, `coach-tactical-v1`)

- **Architecture before:** one Coach.
  - The server function `sendCoachMessage` builds `PLAYER_FACTS` (`buildCoachFacts`) from the same reads the screens use.
  - It sends one system message (34 rules plus persona) through OpenRouter (`coachProvider.server.ts`).
  - The reply passes through `guardCoachReply`.
  - History is stored in `coach_messages`.
  - The screen context was the area, an own match and a tab.
- **Architecture now:** the same Coach, with these additions.
  - **Screen v2:** adds `page`, `map` (on /maps), `round` and `momentId`.
    - Allow-listed on the client (`coachScreen.ts`).
    - Re-validated on the server (`parseCoachScreen`).
    - Ownership is checked again in `tacticalContext.server.ts`: the map must be one the player has played, the match must be in his overview, and the moment must be his row (RLS plus `user_id` filter).
  - **Focus plan** (`coachFocusPlan`): it loads only what the open page or the question needs.
  - **Shared reads** (no second read path): `readSpatialHeatmap` and `readMatchMovement` were lifted out of the server functions, and `replaySegment` is reused.
  - **New facts:** `mapRanking` (`map-rank-v1`, same `rankMaps`) and `tactical`:
    - `mapFocus`: sectors of one map;
    - `matchFocus`: sectors plus movement counts;
    - `roundFocus`: one round's events from the player's perspective;
    - `momentFocus`: the moment and drawing counts, with player text marked untrusted and truncated.
      All of it is bounded (≤ 6 sectors per layer, ≤ 30 events, ≤ 500-character note).
  - **Prompt:** rules 35–40 were added and rules 1–34 are unchanged.
    - The new rules are the Tactical, Replay, Moments and Map analysts plus Focus routing.
    - `COACH_PROMPT_MODULES` maps every rule to its module: Core, Match, Player DNA, Weapon, Training, Tactical, Replay, Moments, Map, Focus.
    - The modules are instructions of one Coach, not separate models.
  - **Entry points:** `AskCoachButton` opens the same drawer with a suggested question (never sent automatically) and a focus hint. It is on /maps, the Match Room, the Replay, the death sheet, Moments, Player DNA, Arsenal and Training.
  - **Provider:** unchanged. OpenRouter is primary; the OpenAI fallback stays opt-in through `AI_FALLBACK_PROVIDER`, which is not enabled. No secret, model or endpoint was changed.

### L02 amendment (L02-A)

The mission explicitly authorises the Coach to receive observed routes, sampled presence and replay evidence. That conflicts with the L02 decision ("no Coach fact from trajectories"). It is resolved by a narrow, documented amendment, `docs/ux1/L02_DECISAO.md` §8:

- the Coach may receive only descriptive movement counts and one round's events (from `round_events`);
- it never receives samples, alive flags, interpolation, positions between events, a clutch start or alive counts;
- `l02Policy.test.ts` pins the exception to `tacticalContext.ts`, and nothing analytical imports that module.

Metrics, diagnosis, training, Score and DNA are unchanged under L02.

## 3. Files

- **New:**
  - `TacticalMapExplorer.tsx`, `AskCoachButton.tsx`;
  - `src/lib/spatial/sectors.ts`, `src/lib/replay/labels.ts`;
  - `src/lib/coach/tacticalContext.ts` (pure) and `tacticalContext.server.ts`;
  - `src/i18n/locales/vgl71/*` (5 locales);
  - tests: `vgl71.test.tsx`, `tacticalContext.test.ts`, `labels.test.ts`.
- **Changed:**
  - UI: `RealHeatmap.tsx`, `MatchMovement.tsx`, `RealMatchRoom.tsx`, `RealReplay.tsx`, `RealDeathReview.tsx`, `RealMoments.tsx`, `RealDna.tsx`, `ArsenalPage.tsx`, `RealTrainingPlan.tsx`, `CoachFab.tsx`, `RealCoachChat.tsx`;
  - routes: `maps.tsx`, `matches_.$matchId.tsx` (`mode`);
  - Coach: `coachContext.ts`, `coachScreen.ts`, `coach.functions.ts`, `coachWordBridge.ts`;
  - reads: `spatial.functions.ts`, `replay.functions.ts` (bodies lifted into shared functions, same behaviour);
  - `l02Policy.test.ts` and `L02_DECISAO.md`;
  - updated tests: `coachScreenUx18`, `aiCoach`, `spatialHeatmapUi`.
- **Untouched:** parser (Python, Rust/WASM), worker, pipeline, canonical engine, queues, attestation, Railway, migrations, the canonical contracts and every versioned output: `pro-score-v1`, DNA, snapshots, `arsenal-v1`, `map-rank-v1`, `spatial-heatmap-v1`, `radar-transform-v1`, `cs2.*.v1`.

## 4. Tests

- tsc: 0 errors.
- eslint: 0 errors.
- prettier: clean.
- build: OK.
- vitest: 3940 passed and 2 skipped, 0 failed.
  - This includes `uploadLifecycleConcurrency.integration`, run against a real disposable PostgreSQL 16, as CI provisions it: 25 of 25 iterations, 0 deadlocks, teardown OK.
  - That test fails locally only when the PostgreSQL server binaries are not on `PATH`: the harness then cannot start a database. This is now confirmed, not assumed.
- Coach tests cover:
  - contract and allow-lists;
  - focus plan;
  - builders (meaning, sector names, gaps, own perspective, trade only with a proven rate, untrusted text, bounds);
  - ownership (another user's moment, a map never played, a match outside the overview);
  - prompt versions and rules;
  - provider unchanged;
  - context budget.

## 5. Release

| PR   | Content                                                                     | Gates (before merge) | Merge      | Production                     |
| ---- | --------------------------------------------------------------------------- | -------------------- | ---------- | ------------------------------ |
| #510 | Explorer, /maps, gallery, replay labels, Coach context v2, prompt v4, L02-A | 5/5 success          | `ddaef6af` | bundle `index-Rn5wdVvL`        |
| #511 | Label height (production measurement) + Coach facts/rules hardening         | 5/5 success          | `410597c1` | bundle `index-ohKD9Zpi`        |
| #512 | Deterministic sector guard in Coach replies                                 | 5/5 success          | `c86c6298` | server-side only (same bundle) |

Every merge was followed by a Lovable deploy (`deploy_project`). Lovable's `latest_commit_sha` matched `main` before each deploy, and no prompt was sent to the Lovable agent. Railway, secrets and the provider configuration were not touched.

## 6. Production validation (Claude in Chrome, common account "Teste Cron", https://gamepro.network)

- **/maps (1536 px):**
  - Arrival opens on the best map (Nuke), the same map that is selected in the gallery.
  - The gallery is 7 maps in 1 row, all 163 px tall.
  - The radar is 811 px inside an 852 px card, and the zones column is beside it at the same top.
  - Picking Mirage shows "Seu segundo melhor mapa" with 3 matches; picking Ancient shows "Amostra insuficiente" with 1 match.
  - The URL updates (`?map=…&layer=KILLS`), back and forward step between maps, and refreshing a direct link (`?map=de_mirage`) shows that map.
- **Match Room → Mapa (Nuke, two levels):** exactly one radar at 811 px in every mode, with the side panel beside it.

  | Mode               | What it shows                                                                                          | Controls                             |
  | ------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
  | Eliminações        | 23 points, 18 cells                                                                                    | side / level / weapon / view / round |
  | Mortes             | 15 points, 12 cells                                                                                    | side / level / weapon / view / round |
  | Rotas observadas   | 34 polylines (same count as the VGL 7.0 record); focusing a route shows its coverage and a replay link | round / side / level                 |
  | Presença amostrada | 127 cells (same count as the VGL 7.0 record)                                                           | side / level                         |

- **Replay labels (Nuke, round 1):** before the #511 fix, 1 overlap in 6 frames (2 px, caused by the glyph box height). After the fix: 21 frames across the round, 0 overlaps and 10 of 10 labels in every frame. Markers are focusable (`tabindex=0`).
- **Responsive audit:** 13 routes × 9 widths (375, 390, 768, 1024, 1280, 1366, 1440, 1536 and 1920) = 117 combinations. All have `main`, with 0 horizontal overflow, 0 functional text under 12 px and 0 raw i18n keys. Routes: /maps, /matches, Match Room map (kills), map (routes), replay, rounds, utility, /moments, /player-dna, /arsenal, /dashboard, /training, /coach.
- **Integrity:** the md5 fingerprints are identical before and after the three deploys: `player_dna_snapshots` 35 (`1be4a89f…`), `matches` 21 (`c8a82afb…`), `match_metrics` 20 (`3df3b06f…`), and 0 `tactical_annotations` rows.
- **Provider (`coach_messages.context_type`):** every reply after the deploy carries `ai-coach-v4|provider=openrouter|model=openai/gpt-oss-20b|fallback=none`. Input is about 17–19k tokens per reply, at about US$0.003 each.

## 7. AI Coach in production — real questions and answers

Each question was opened from its screen's own entry point, and every answer used that screen's context:

| Screen / question                                                           | Context the answer used                                                                              | Quality finding → action                                                                                                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Match Room "Analisar esta partida"                                          | that match (30 kills, ADR 104.2, 8 opening kills)                                                    | OK                                                                                                                                                                                                             |
| Replay round 1 "Por que morri nesse round? onde estavam meus companheiros?" | round 1 events: opening kill at 19.2 s, death at 23.3 s (Glock, headshot), teammate kills afterwards | Before: invented "companheiros ao seu redor" and confused the trade flags → #511. After: it states that the round summary has no positions; one hypothesis about the enemy's area remains (model limitation).  |
| /maps Nuke                                                                  | `map-rank-v1` row plus the kill/death sectors over 3 matches                                         | Before: "domina esses ângulos" and translated sectors into callouts (mid / A-site) → #511 rules and the #512 guard. After: it explains sectors as grid cells, and the guard removed 4 sentences (`guard=…p4`). |
| Dashboard "melhor e pior mapa"                                              | `mapRanking`                                                                                         | Before: called Dust II (1 match) the worst → #511. After: best = Nuke, worst = Mirage (`worstRanked`), and the provisional maps are named as such.                                                             |
| Player DNA "qual dimensão priorizar"                                        | playerDna: Trabalho em equipe 34/100, with its signals                                               | OK                                                                                                                                                                                                             |
| Arsenal "comparar armas"                                                    | arsenal-v1 rows, with small samples flagged                                                          | OK                                                                                                                                                                                                             |
| Training "foco desta semana"                                                | trainingPlan priorities and sessions                                                                 | OK                                                                                                                                                                                                             |
| Moments "Analisar este momento"                                             | the moment's round, as a timed event sequence                                                        | Same pattern as the replay row (positions guessed from events) → fixed by #511                                                                                                                                 |
| Not measured: "granadas HE acertadas, precisão AWP"                         | —                                                                                                    | OK: says both are not measured and invents no number                                                                                                                                                           |

**Residual limitation (honest):** `openai/gpt-oss-20b` sometimes still writes a hypothesis about cover or position without naming a sector ("nessas áreas sem cobertura"). The prompt forbids it, and the deterministic guard deliberately removes only explicit sector-to-place or sector-to-quality sentences, to avoid deleting legitimate advice. A stronger model would follow rules 35–37 more reliably. Changing the model is the owner's decision and was not made here.

## 8. Pending

- **Lineup library:** still not implemented. It needs curated, verified content with a licence. Demos contain no throw intent, and no lineup is invented.
- **Real devices:** mobile and tablet, an installed mobile PWA and Edge are not validated on real hardware. Only emulated widths in Chrome were tested.
- **Raio-X, Performance and Evolution deep links:** not added in this phase. The Coach entry points cover the main pages.
- **Positions between events:** "where was my team" in a round is answered as not available, because of L02-A.
- **Coach model:** see the residual limitation in §7. This is an owner decision.
- **Five locales:** covered by the completeness test (`vgl71.test.tsx`: same keys and placeholders in pt-BR, en, es, fr and pt-PT). The production checks were done in pt-BR; the locale was not switched on the account.
