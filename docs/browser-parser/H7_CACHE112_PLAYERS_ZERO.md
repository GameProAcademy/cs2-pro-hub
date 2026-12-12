# Priority 7 — `players = 0` on cache112: root cause

**Status: PASS (root cause proven).** It is not a Browser Parser divergence. The official pipeline has a single source of player identity, and this demo lacks it. A fix proposal for the official parser is below; it is **not implemented** and needs the owner's authorization.

Investigation: read-only, CPython with the native demoparser2 0.42.2 wheel, official modules unchanged. Scratch scripts are in `/tmp/bp/agent_players/` (not committed). Only counts are reported here; no names or SteamIDs.

## 1. Proven facts

The demo is `de_cache`, 112,183,291 bytes, SHA-256 prefix `985f5b7884700373`. It is the same file as PM6's "GamersClub Cache 985f5b78".

| Stage (official code)                                                                    | cache112                                                | test_demo (control) |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------- |
| `demo.parse_player_info()` rows (`parser.py:1225-1231`; sole identity source)            | **0** (columns steamid/name/team_number present)        | 10                  |
| `adapter.normalize_players` (`adapter.py:739`, filter `adapter.py:153-162`) rows dropped | 0 (nothing to drop)                                     | 0                   |
| parse output `players`                                                                   | 0                                                       | 10                  |
| HOT `players` (`hot_payload.py:170, 193`, bounded copy of `parsed["players"]`)           | **0**                                                   | 10                  |
| HOT rounds / combat events                                                               | 11 / 1,975                                              | 10 / 1,802          |
| `parse_ticks(["team_num"])` at 3 ticks                                                   | 10 rows each: 10 valid Steam64 IDs, teams 5/5, 10 names | —                   |
| `player_death`: unique valid attacker / victim IDs                                       | 10 / 10                                                 | —                   |

How demoparser2 fills `parse_player_info`:

- it returns `output.player_md`;
- `player_md` is filled only from the user message `CCSUsrMsg_EndOfMatchAllPlayersData` (`parser/src/second_pass/parser.rs:269` dispatches it to `parse_player_end_msg`).

The demo has several characteristics:

- **Recording type:** a GOTV recording made on a community dedicated server (header `client_name`, `game_directory`).
- **No official match-end signal:** there is no `cs_win_panel_match`. This is consistent with `docs/pm6/PM6_MATCH_INTEGRITY.md`.
- **Event inventory:** it does not list `round_start` or `round_end`.

## 2. Root cause

The official pipeline takes player identity **only** from `parse_player_info()`. demoparser2 fills that only from the end-of-match `EndOfMatchAllPlayersData` message. This recording ends without that message, so the call returns 0 rows without raising an error.

No later filter removes players: the adapter's SteamID rule, team numbers and HOT bounding all receive an empty list.

There is a knock-on effect. `_parse_round_state_transitions` picks its players from `raw["players"]` (`parser.py:507-517, 548-550`), so it stops early. The run then carries the warnings `round_state_transitions_unavailable`, `round_end_unavailable` and `round_boundaries_derived_from_game_state`, and loses round end ticks and winners.

## 3. Classification

| Hypothesis                                     | Verdict                                                                                                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The demo lacks the end-of-match player message | **Yes (trigger)**                                                                                                                                                                                                                                             |
| demoparser2 fails to extract players           | No: its tick and event rows carry all 10 identities                                                                                                                                                                                                           |
| The adapter/HOT step loses them                | No                                                                                                                                                                                                                                                            |
| An identity filter excludes them               | No                                                                                                                                                                                                                                                            |
| Official design gap                            | **Yes**: a single identity source with no fallback, although valid identities exist in data the pipeline already parses                                                                                                                                       |
| Browser-specific                               | **No**: the browser runs the same official code and reproduces `players = 0` (the browser and CPython HOT outputs are equal). With 0 rows, the player-info dtypes (nullable `UInt64`/`Int32`/`string` in the shim versus pyarrow in production) cannot matter |

## 4. Impact

Every demo recorded without the end-of-match message gets:

- an empty `players` section;
- PLAYER-COVERAGE and RAW-EVIDENCE-01 FAIL;
- RAW-V2-11 BLOCKED;
- round ends and winners derived from game state only.

The Browser Parser must reproduce this behaviour, and it does.

## 5. Proposal for the official parser (NOT implemented; needs the owner's authorization)

In `parser.extract_raw_material`, after `parser.py:1226`, when `parse_player_info()` returns 0 rows:

1. Build a fallback roster from `parse_ticks(["team_num"], ticks=<ticks already sampled>)`. Keep only valid Steam64 IDs with team_num 2 or 3, de-duplicated by SteamID, with team_num kept as the **side** (same rule as `parser.py:1040-1048`).
2. Tag the rows `"tick_roster_fallback"` and add the warning `player_info_empty_end_of_match_absent`.
3. Feed this roster to `_round_state_players` as well, so round ends and winners can be recovered.
4. Keep `raw_player_info` truthful: leave it empty, or put the fallback in a separate labelled field. Decide explicitly whether RAW-V2-11 and PLAYER-COVERAGE may accept the fallback.

This changes the governed mapping digest, the field matrix and the parity fixtures. Regression is required on cache112, test_demo and faceit-mirage.

It keeps the Steam identity-only rule: the SteamIDs are real values read from the demo, and nothing is inferred.

## 6. Hypotheses and missing evidence

- **Not proven:** whether the recording was stopped early or the server never sent the message. The file passes `validate_demo_structure`, so it is not a byte-level truncation.
- **Unverified:** the patched demoparser2 core contains a `roster` field built from `CCSPlayerController` entities (`second_pass/parser.rs:62-68`), described as a fallback for exactly this case. No binding exposes it, and it was not checked against the released wheel.
- **Unexplained, not needed for this root cause:** `parse_event("round_end")` returns 12 rows although the event inventory does not list `round_end`.
